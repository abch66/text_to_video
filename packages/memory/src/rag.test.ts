import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import * as schema from '@textvideo/storage';
import type { DB } from '@textvideo/storage';
import { CharacterRepository } from './character-repo.js';
import { SettingRepository } from './setting-repo.js';
import { StubEmbedder } from './embedder.js';
import { RagService, summarizeCharacterForEmbedding, summarizeSettingForEmbedding } from './rag.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('RagService', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let charRepo: CharacterRepository;
  let setRepo: SettingRepository;
  let rag: RagService;
  const seriesId = 'series_test';

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'rag-test-'));
    sqlite = new Database(join(tmpDir, 'test.db'));
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: join(__dirname, '..', '..', 'storage', 'drizzle') });
    const now = new Date().toISOString();
    db.insert(schema.series).values({ id: seriesId, name: seriesId, createdAt: now, updatedAt: now }).run();
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    db.delete(schema.embeddings).run();
    db.delete(schema.settingReferences).run();
    db.delete(schema.settingsV2).run();
    db.delete(schema.characterRelationships).run();
    db.delete(schema.characterMemories).run();
    db.delete(schema.characterVersions).run();
    db.delete(schema.charactersV2).run();
    charRepo = new CharacterRepository(db);
    setRepo = new SettingRepository(db);
    rag = new RagService({
      db,
      embedder: new StubEmbedder(128),
      characterRepo: charRepo,
      settingRepo: setRepo,
    });
  });

  it('summarizeCharacterForEmbedding produces compact text', () => {
    const c = charRepo.createCharacter({
      seriesId,
      name: 'Lạc Nam',
      aliases: ['Nam', 'thiếu gia'],
      role: 'protagonist',
    });
    charRepo.createVersion({
      characterId: c.id,
      chapterStart: 1,
      appearance: {
        age: 16,
        gender: 'male',
        build: 'gầy gò',
        hair: 'xám tro',
        distinctive: ['mù', 'sẹo mắt'],
      },
      cultivationLevel: 'phàm nhân',
    });
    charRepo.addMemory({ characterId: c.id, fact: 'mất mắt do Lạc Phá Lôi', chapterSeen: 1, importance: 5 });
    const ctx = charRepo.getContext(c.id, 1)!;
    const summary = summarizeCharacterForEmbedding(ctx);
    expect(summary).toContain('Lạc Nam');
    expect(summary).toContain('Nam');
    expect(summary).toContain('protagonist');
    expect(summary).toContain('mù');
    expect(summary).toContain('phàm nhân');
    expect(summary).toContain('mất mắt');
  });

  it('summarizeSettingForEmbedding includes ancestor path', () => {
    const root = setRepo.createSetting({ seriesId, name: 'Lạc gia', description: 'Phủ đệ' });
    const mid = setRepo.createSetting({ seriesId, parentSettingId: root.id, name: 'Đại sảnh', description: '' });
    const leaf = setRepo.createSetting({
      seriesId,
      parentSettingId: mid.id,
      name: 'Ngai chủ',
      description: 'Ngai gỗ tía cao 3 thước',
      atmosphere: 'oppressive',
    });
    const ctx = setRepo.getContext(leaf.id)!;
    const summary = summarizeSettingForEmbedding(ctx);
    expect(summary).toContain('Lạc gia');
    expect(summary).toContain('Đại sảnh');
    expect(summary).toContain('Ngai chủ');
    expect(summary).toContain('Ngai gỗ tía');
    expect(summary).toContain('oppressive');
  });

  it('indexCharacter creates an embedding row', async () => {
    const c = charRepo.createCharacter({ seriesId, name: 'Lạc Nam', role: 'protagonist' });
    charRepo.createVersion({ characterId: c.id, chapterStart: 1, appearance: { age: 16 } });
    await rag.indexCharacter(c.id, 1);
    const row = rag.embeddings().getByOwner('character', c.id);
    expect(row).not.toBeNull();
    expect(row!.text).toContain('Lạc Nam');
  });

  it('indexSetting creates an embedding row', async () => {
    const s = setRepo.createSetting({ seriesId, name: 'Lạc gia phủ', description: 'Phủ đệ Lạc gia' });
    await rag.indexSetting(s.id);
    const row = rag.embeddings().getByOwner('setting', s.id);
    expect(row).not.toBeNull();
    expect(row!.text).toContain('Lạc gia');
  });

  it('indexSeries indexes all chars + settings', async () => {
    charRepo.createCharacter({ seriesId, name: 'Lạc Nam' });
    charRepo.createCharacter({ seriesId, name: 'Lạc Phá Lôi' });
    setRepo.createSetting({ seriesId, name: 'Lạc gia', description: 'phủ' });
    setRepo.createSetting({ seriesId, name: 'Trận pháp đường', description: 'đường tu luyện' });
    const result = await rag.indexSeries(seriesId, 1);
    expect(result.characters).toBe(2);
    expect(result.settings).toBe(2);
    expect(rag.embeddings().countForSeries(seriesId)).toBe(4);
  });

  it('retrieve returns top hits with resolved character context', async () => {
    const c1 = charRepo.createCharacter({ seriesId, name: 'Lạc Nam', role: 'protagonist' });
    charRepo.createVersion({ characterId: c1.id, chapterStart: 1, appearance: { age: 16, distinctive: ['mù'] } });
    const c2 = charRepo.createCharacter({ seriesId, name: 'Lạc Phá Lôi', role: 'antagonist' });
    charRepo.createVersion({ characterId: c2.id, chapterStart: 1, appearance: { age: 50 } });

    await rag.indexSeries(seriesId, 1);
    const hits = await rag.retrieve(seriesId, 'Lạc Nam protagonist mù', { topK: 2, currentChapter: 1, minScore: 0 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]?.hit.ownerId).toBe(c1.id);
    expect(hits[0]?.characterContext).toBeDefined();
    expect(hits[0]?.characterContext?.character.name).toBe('Lạc Nam');
    expect(hits[0]?.characterContext?.activeVersion?.appearance.distinctive).toContain('mù');
  });

  it('retrieve respects ownerTypes filter', async () => {
    charRepo.createCharacter({ seriesId, name: 'Lạc Nam' });
    setRepo.createSetting({ seriesId, name: 'Lạc gia', description: 'phủ' });
    await rag.indexSeries(seriesId, 1);

    const charsOnly = await rag.retrieve(seriesId, 'Lạc', { ownerTypes: ['character'], minScore: 0 });
    expect(charsOnly.every((h) => h.hit.ownerType === 'character')).toBe(true);

    const settingsOnly = await rag.retrieve(seriesId, 'Lạc', { ownerTypes: ['setting'], minScore: 0 });
    expect(settingsOnly.every((h) => h.hit.ownerType === 'setting')).toBe(true);
  });

  it('retrieve resolves setting context with ancestors', async () => {
    const root = setRepo.createSetting({ seriesId, name: 'Lạc gia', description: 'phủ' });
    const leaf = setRepo.createSetting({
      seriesId,
      parentSettingId: root.id,
      name: 'Đại sảnh',
      description: 'sảnh chính',
    });
    await rag.indexSetting(leaf.id);
    const hits = await rag.retrieve(seriesId, 'Đại sảnh', { ownerTypes: ['setting'], minScore: 0 });
    expect(hits.length).toBeGreaterThan(0);
    const top = hits[0]!;
    expect(top.settingContext).toBeDefined();
    expect(top.settingContext!.ancestors.map((a) => a.name)).toEqual(['Lạc gia']);
  });

  it('retrieve uses currentChapter for character active version selection', async () => {
    const c = charRepo.createCharacter({ seriesId, name: 'Lạc Nam' });
    charRepo.createVersion({ characterId: c.id, chapterStart: 1, chapterEnd: 50, appearance: { age: 16 } });
    charRepo.createVersion({ characterId: c.id, chapterStart: 51, appearance: { age: 18 } });
    await rag.indexCharacter(c.id, 100);

    const earlyHits = await rag.retrieve(seriesId, 'Lạc Nam', { currentChapter: 25, minScore: 0 });
    expect(earlyHits[0]?.characterContext?.activeVersion?.versionNumber).toBe(1);

    const lateHits = await rag.retrieve(seriesId, 'Lạc Nam', { currentChapter: 100, minScore: 0 });
    expect(lateHits[0]?.characterContext?.activeVersion?.versionNumber).toBe(2);
  });
});
