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

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('CharacterRepository', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let repo: CharacterRepository;
  const seriesId = 'series_test';

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'memory-test-'));
    const dbPath = join(tmpDir, 'test.db');
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, {
      migrationsFolder: join(__dirname, '..', '..', 'storage', 'drizzle'),
    });
    // seed: a series row so FK is satisfied
    const now = new Date().toISOString();
    db.insert(schema.series)
      .values({
        id: seriesId,
        name: 'Test Series',
        createdAt: now,
        updatedAt: now,
      })
      .run();
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    // wipe character data between tests
    db.delete(schema.characterRelationships).run();
    db.delete(schema.characterMemories).run();
    db.delete(schema.characterVersions).run();
    db.delete(schema.charactersV2).run();
    repo = new CharacterRepository(db);
  });

  // ─── Characters ───

  it('creates and reads a character with defaults', () => {
    const c = repo.createCharacter({
      seriesId,
      name: 'Lạc Nam',
      aliases: ['Nam', 'Lạc thiếu gia'],
      role: 'protagonist',
      firstSeenChapter: 1,
    });
    expect(c.id).toMatch(/^char_/);
    expect(c.name).toBe('Lạc Nam');
    expect(c.aliases).toEqual(['Nam', 'Lạc thiếu gia']);
    expect(c.role).toBe('protagonist');
    expect(c.activeVersion).toBe(1);
    expect(c.autoVersionDetect).toBe(true);
    expect(c.isLocked).toBe(false);
  });

  it('lists characters in alphabetical order', () => {
    repo.createCharacter({ seriesId, name: 'Lạc Vũ' });
    repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.createCharacter({ seriesId, name: 'Lạc Phá Lôi' });
    const all = repo.listCharacters(seriesId);
    expect(all.map((c) => c.name)).toEqual(['Lạc Nam', 'Lạc Phá Lôi', 'Lạc Vũ']);
  });

  it('updates a character', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    const updated = repo.updateCharacter(c.id, { aliases: ['Nam', 'Bá Chủ'], notes: 'rebirth from Earth' });
    expect(updated?.aliases).toEqual(['Nam', 'Bá Chủ']);
    expect(updated?.notes).toBe('rebirth from Earth');
    // updatedAt may be same-ms on fast hardware; just ensure it's a valid ISO string
    expect(updated?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('addAlias deduplicates', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam', aliases: ['Nam'] });
    repo.addAlias(c.id, 'Nam'); // dup
    repo.addAlias(c.id, 'Lạc thiếu gia');
    const after = repo.getCharacter(c.id)!;
    expect(after.aliases).toEqual(['Nam', 'Lạc thiếu gia']);
  });

  it('locks/unlocks a character', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.setLocked(c.id, true);
    expect(repo.getCharacter(c.id)!.isLocked).toBe(true);
    repo.setLocked(c.id, false);
    expect(repo.getCharacter(c.id)!.isLocked).toBe(false);
  });

  it('touchLastSeen only advances forward', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam', firstSeenChapter: 1 });
    repo.touchLastSeen(c.id, 50);
    expect(repo.getCharacter(c.id)!.lastSeenChapter).toBe(50);
    repo.touchLastSeen(c.id, 30); // should not regress
    expect(repo.getCharacter(c.id)!.lastSeenChapter).toBe(50);
    repo.touchLastSeen(c.id, 100);
    expect(repo.getCharacter(c.id)!.lastSeenChapter).toBe(100);
  });

  // ─── Fuzzy resolve ───

  it('resolves mention via name', () => {
    repo.createCharacter({ seriesId, name: 'Lạc Nam', aliases: ['Nam', 'thiếu gia'] });
    repo.createCharacter({ seriesId, name: 'Lạc Phá Lôi', aliases: ['Lão Lạc'] });
    const m = repo.resolveMention(seriesId, 'Lạc Nam');
    expect(m?.matchedOn).toBe('name');
  });

  it('resolves via alias', () => {
    repo.createCharacter({ seriesId, name: 'Lạc Nam', aliases: ['Nam', 'thiếu gia'] });
    const m = repo.resolveMention(seriesId, 'thiếu gia');
    expect(m?.matchedOn).toBe('alias');
  });

  it('returns null below threshold', () => {
    repo.createCharacter({ seriesId, name: 'Lạc Nam', aliases: ['Nam'] });
    const m = repo.resolveMention(seriesId, 'hoàn toàn khác');
    expect(m).toBeNull();
  });

  it('bulk resolve mentions', () => {
    repo.createCharacter({ seriesId, name: 'Lạc Nam', aliases: ['Nam'] });
    const c2 = repo.createCharacter({ seriesId, name: 'Lạc Phá Lôi' });
    const map = repo.resolveMentionsBatch(seriesId, ['Nam', 'Phá Lôi', 'Vô danh']);
    expect(map.get('Nam')).not.toBeNull();
    expect(map.get('Phá Lôi')).toBe(c2.id);
    expect(map.get('Vô danh')).toBeNull();
  });

  // ─── Versions ───

  it('createVersion auto-increments versionNumber and updates active', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    const v1 = repo.createVersion({
      characterId: c.id,
      chapterStart: 1,
      chapterEnd: 50,
      appearance: { age: 16, distinctive: ['mù'] },
    });
    expect(v1.versionNumber).toBe(1);
    const v2 = repo.createVersion({
      characterId: c.id,
      chapterStart: 51,
      appearance: { age: 16, distinctive: ['mắt cơ khí'] },
      cultivationLevel: 'Luyện Khí kỳ',
    });
    expect(v2.versionNumber).toBe(2);
    const ch = repo.getCharacter(c.id)!;
    expect(ch.activeVersion).toBe(2);
  });

  it('createVersion closes previous open version', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.createVersion({
      characterId: c.id,
      chapterStart: 1,
      // no chapterEnd → open
      appearance: { age: 16 },
    });
    repo.createVersion({
      characterId: c.id,
      chapterStart: 51,
      appearance: { age: 16 },
    });
    const versions = repo.listVersions(c.id);
    expect(versions[0]?.chapterEnd).toBe(50); // closed by next chapterStart-1
    expect(versions[1]?.chapterEnd).toBeNull(); // current open
  });

  it('getActiveVersion picks correct version for given chapter', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.createVersion({ characterId: c.id, chapterStart: 1, chapterEnd: 50, appearance: { age: 16 } });
    repo.createVersion({ characterId: c.id, chapterStart: 51, chapterEnd: 200, appearance: { age: 18 } });
    repo.createVersion({ characterId: c.id, chapterStart: 201, appearance: { age: 25 } });

    expect(repo.getActiveVersion(c.id, 25)?.versionNumber).toBe(1);
    expect(repo.getActiveVersion(c.id, 75)?.versionNumber).toBe(2);
    expect(repo.getActiveVersion(c.id, 250)?.versionNumber).toBe(3);
    expect(repo.getActiveVersion(c.id, 0)).toBeNull();
  });

  it('setVersionReferenceImage updates path + status', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    const v = repo.createVersion({ characterId: c.id, chapterStart: 1, appearance: { age: 16 } });
    repo.setVersionReferenceImage(v.id, '/p/main.png', { wide: '/p/wide.png', face: '/p/face.png' }, 12345);
    const after = repo.getVersion(v.id)!;
    expect(after.referenceImagePath).toBe('/p/main.png');
    expect(after.referenceImages).toEqual({ wide: '/p/wide.png', face: '/p/face.png' });
    expect(after.referenceSeed).toBe(12345);
    expect(after.status).toBe('ready');
  });

  // ─── Memories ───

  it('addMemory clamps importance to 1-5', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    const m1 = repo.addMemory({ characterId: c.id, fact: 'a', chapterSeen: 1, importance: 10 });
    expect(m1.importance).toBe(5);
    const m2 = repo.addMemory({ characterId: c.id, fact: 'b', chapterSeen: 1, importance: 0 });
    expect(m2.importance).toBe(1);
    const m3 = repo.addMemory({ characterId: c.id, fact: 'c', chapterSeen: 1 });
    expect(m3.importance).toBe(3);
  });

  it('listMemories filters by chapter ceiling and importance', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.addMemory({ characterId: c.id, fact: 'a', chapterSeen: 5, importance: 5 });
    repo.addMemory({ characterId: c.id, fact: 'b', chapterSeen: 50, importance: 3 });
    repo.addMemory({ characterId: c.id, fact: 'c', chapterSeen: 200, importance: 4 });

    expect(repo.listMemories(c.id)).toHaveLength(3);
    expect(repo.listMemories(c.id, { upToChapter: 100 })).toHaveLength(2);
    expect(repo.listMemories(c.id, { minImportance: 4 })).toHaveLength(2);
  });

  it('getTopMemories ranks by importance then recency, never future leak', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.addMemory({ characterId: c.id, fact: 'old major', chapterSeen: 1, importance: 5 });
    repo.addMemory({ characterId: c.id, fact: 'recent major', chapterSeen: 50, importance: 5 });
    repo.addMemory({ characterId: c.id, fact: 'future spoiler', chapterSeen: 999, importance: 5 });
    repo.addMemory({ characterId: c.id, fact: 'minor', chapterSeen: 25, importance: 2 });

    const top = repo.getTopMemories(c.id, 100, 10);
    expect(top.map((m) => m.fact)).toEqual(['recent major', 'old major', 'minor']);
  });

  // ─── Relationships ───

  it('addRelationship + listRelationshipsInvolving', () => {
    const a = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    const b = repo.createCharacter({ seriesId, name: 'Lạc Phá Lôi', role: 'antagonist' });
    repo.addRelationship(b.id, a.id, 'father', { notes: 'phản bội + móc mắt' });
    repo.addRelationship(a.id, b.id, 'enemy');

    const involvingA = repo.listRelationshipsInvolving(a.id);
    expect(involvingA).toHaveLength(2);

    const fromA = repo.listRelationshipsFrom(a.id);
    expect(fromA).toHaveLength(1);
    expect(fromA[0]?.relationship).toBe('enemy');
  });

  // ─── Aggregate context ───

  it('getContext returns full character snapshot at a chapter', () => {
    const a = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    const b = repo.createCharacter({ seriesId, name: 'Lạc Phá Lôi' });
    repo.createVersion({ characterId: a.id, chapterStart: 1, chapterEnd: 50, appearance: { age: 16 } });
    repo.createVersion({ characterId: a.id, chapterStart: 51, appearance: { age: 18 } });
    repo.addMemory({ characterId: a.id, fact: 'mất mắt', chapterSeen: 1, importance: 5 });
    repo.addMemory({ characterId: a.id, fact: 'đột phá', chapterSeen: 25, importance: 4 });
    repo.addMemory({ characterId: a.id, fact: 'spoiler', chapterSeen: 999, importance: 5 });
    repo.addRelationship(b.id, a.id, 'father');

    const ctx = repo.getContext(a.id, 30);
    expect(ctx).not.toBeNull();
    expect(ctx!.character.name).toBe('Lạc Nam');
    expect(ctx!.activeVersion?.chapterStart).toBe(1);
    expect(ctx!.activeVersion?.chapterEnd).toBe(50);
    expect(ctx!.topMemories.map((m) => m.fact)).toEqual(['mất mắt', 'đột phá']);
    expect(ctx!.relationships).toHaveLength(1);
  });

  it('memoryCountByChapter aggregates correctly', () => {
    const c = repo.createCharacter({ seriesId, name: 'Lạc Nam' });
    repo.addMemory({ characterId: c.id, fact: 'a', chapterSeen: 1, importance: 5 });
    repo.addMemory({ characterId: c.id, fact: 'b', chapterSeen: 1, importance: 4 });
    repo.addMemory({ characterId: c.id, fact: 'c', chapterSeen: 5, importance: 3 });
    const counts = repo.memoryCountByChapter(c.id);
    expect(counts.get(1)).toBe(2);
    expect(counts.get(5)).toBe(1);
  });
});
