import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import type { StoryBible } from '@textvideo/core';
import * as schema from '@textvideo/storage';
import type { DB } from '@textvideo/storage';
import { CharacterRepository } from './character-repo.js';
import { SettingRepository } from './setting-repo.js';
import { ChapterRepository } from './chapter-repo.js';
import { SceneRepository } from './scene-repo.js';
import { AnalyzerOrchestrator, type OrchestratorSceneInput } from './orchestrator.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function makeBible(
  characters: Array<{
    name: string;
    role?: 'protagonist' | 'antagonist' | 'supporting' | 'minor' | 'background';
    aliases?: string[];
    appearance?: Record<string, unknown>;
  }>,
  settings: Array<{ name: string; description?: string }>
): StoryBible {
  return {
    title: 'Test',
    logline: '',
    themes: [],
    motifs: [],
    characters: characters.map((c, i) => ({
      id: `c${i}`,
      name: c.name,
      aliases: c.aliases ?? [],
      role: c.role ?? 'supporting',
      appearance: { distinctive: [], ...(c.appearance ?? {}) },
      voiceTraits: {},
      seed: i,
    })),
    settings: settings.map((s, i) => ({
      id: `s${i}`,
      name: s.name,
      description: s.description ?? '',
    })),
  } as StoryBible;
}

describe('AnalyzerOrchestrator', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let orchestrator: AnalyzerOrchestrator;
  let chapterRepo: ChapterRepository;
  let charRepo: CharacterRepository;
  let setRepo: SettingRepository;
  let sceneRepo: SceneRepository;
  const seriesId = 'series_test';

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'orchestrator-test-'));
    const dbPath = join(tmpDir, 'test.db');
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, {
      migrationsFolder: join(__dirname, '..', '..', 'storage', 'drizzle'),
    });
    const now = new Date().toISOString();
    db.insert(schema.series)
      .values({ id: seriesId, name: 'Test Series', createdAt: now, updatedAt: now })
      .run();
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    db.delete(schema.scenesV2).run();
    db.delete(schema.chapters).run();
    db.delete(schema.settingReferences).run();
    db.delete(schema.settingsV2).run();
    db.delete(schema.characterMemories).run();
    db.delete(schema.characterVersions).run();
    db.delete(schema.charactersV2).run();
    charRepo = new CharacterRepository(db);
    setRepo = new SettingRepository(db);
    chapterRepo = new ChapterRepository(db);
    sceneRepo = new SceneRepository(db);
    orchestrator = new AnalyzerOrchestrator({
      characters: charRepo,
      settings: setRepo,
      chapters: chapterRepo,
      scenes: sceneRepo,
    });
  });

  function ingestChapter(
    chapterNumber: number,
    bible: StoryBible,
    scenes: OrchestratorSceneInput[]
  ) {
    const chapter = chapterRepo.create({
      seriesId,
      chapterNumber,
      title: `Chương ${chapterNumber}`,
      rawText: 'placeholder',
    });
    return orchestrator.ingest({
      seriesId,
      chapterId: chapter.id,
      chapterNumber,
      storyBible: bible,
      scenes,
    });
  }

  it('creates a brand-new character + initial version on first chapter', () => {
    const bible = makeBible(
      [{ name: 'Lạc Nam', role: 'protagonist', appearance: { hair: 'đen', outfitDefault: 'áo trắng' } }],
      [{ name: 'Đại sảnh' }]
    );
    const result = ingestChapter(1, bible, []);

    expect(result.characterResolutions).toHaveLength(1);
    const r = result.characterResolutions[0]!;
    expect(r.kind).toBe('created');
    if (r.kind !== 'created') throw new Error('expected created');
    expect(r.character.name).toBe('Lạc Nam');
    expect(r.version.versionNumber).toBe(1);
    expect(r.version.appearance.hair).toBe('đen');
    expect(r.version.appearance.outfit).toBe('áo trắng');

    expect(result.settingResolutions).toHaveLength(1);
    expect(result.settingResolutions[0]!.kind).toBe('created');
  });

  it('matches existing character on second chapter when appearance unchanged', () => {
    const bible1 = makeBible(
      [{ name: 'Lạc Nam', appearance: { hair: 'đen', outfitDefault: 'áo trắng' } }],
      [{ name: 'Đại sảnh' }]
    );
    ingestChapter(1, bible1, []);

    const bible2 = makeBible(
      [{ name: 'Lạc Nam', appearance: { hair: 'đen', outfitDefault: 'áo trắng' } }],
      [{ name: 'Đại sảnh' }]
    );
    const result = ingestChapter(2, bible2, []);

    expect(result.characterResolutions[0]!.kind).toBe('matched');
    // Should still have only one version
    const versions = charRepo.listVersions(result.characterResolutions[0]!.character.id);
    expect(versions).toHaveLength(1);
  });

  it('creates a new version in strict mode when ANY appearance field changes', () => {
    const bible1 = makeBible(
      [{ name: 'Lạc Nam', appearance: { hair: 'đen', outfitDefault: 'áo trắng' } }],
      [{ name: 'Đại sảnh' }]
    );
    ingestChapter(1, bible1, []);

    // Only outfit changes — balanced mode would NOT trigger, but strict (default) should.
    const bible2 = makeBible(
      [{ name: 'Lạc Nam', appearance: { hair: 'đen', outfitDefault: 'giáp đỏ' } }],
      [{ name: 'Đại sảnh' }]
    );
    const result = ingestChapter(2, bible2, []);

    const r = result.characterResolutions[0]!;
    expect(r.kind).toBe('versioned');
    if (r.kind !== 'versioned') throw new Error('expected versioned');
    expect(r.previousVersion.versionNumber).toBe(1);
    expect(r.newVersion.versionNumber).toBe(2);
    expect(r.changedFields).toContain('outfit');

    // getActiveVersion(chapter=1) should still return v1; chapter=2 should return v2
    const v1 = charRepo.getActiveVersion(r.character.id, 1)!;
    const v2 = charRepo.getActiveVersion(r.character.id, 2)!;
    expect(v1.versionNumber).toBe(1);
    expect(v2.versionNumber).toBe(2);
  });

  it('resolves alias to existing character (Tiểu Lạc → Lạc Nam)', () => {
    const bible1 = makeBible(
      [{ name: 'Lạc Nam', aliases: ['Tiểu Lạc'] }],
      []
    );
    ingestChapter(1, bible1, []);

    const bible2 = makeBible([{ name: 'Tiểu Lạc' }], []);
    const result = ingestChapter(2, bible2, []);

    expect(result.characterResolutions[0]!.kind).not.toBe('created');
    const r = result.characterResolutions[0]!;
    if (r.kind === 'created') throw new Error('expected match');
    expect(r.character.name).toBe('Lạc Nam');
  });

  it('persists scenes with character_refs linked to the active version', () => {
    const bible = makeBible(
      [{ name: 'Lạc Nam' }, { name: 'Hàn Băng' }],
      [{ name: 'Đại sảnh' }]
    );
    const scenes: OrchestratorSceneInput[] = [
      {
        index: 1,
        settingName: 'Đại sảnh',
        characterNames: ['Lạc Nam', 'Hàn Băng'],
        summary: 'Hai người đối thoại',
        actionDescription: 'Lạc Nam bước vào, Hàn Băng đứng đợi.',
        dialogues: [
          { characterName: 'Lạc Nam', text: 'Đến rồi à?' },
          { characterName: 'Hàn Băng', text: 'Đợi lâu lắm.' },
        ],
        narration: null,
        estimatedDurationSec: 8,
      },
    ];
    const result = ingestChapter(1, bible, scenes);
    expect(result.scenesPersisted).toBe(1);
    expect(result.warnings).toEqual([]);

    const persistedScenes = sceneRepo.listByChapter(result.chapterId);
    expect(persistedScenes).toHaveLength(1);
    const sc = persistedScenes[0]!;
    expect(sc.characters).toHaveLength(2);
    expect(sc.characters.every((c) => c.versionId !== null)).toBe(true);
    expect(sc.dialogues).toHaveLength(2);
    expect(sc.dialogues.every((d) => d.characterId !== null)).toBe(true);
    expect(sc.settingId).not.toBeNull();
  });

  it('is idempotent: re-ingesting the same chapter wipes prior scenes', () => {
    const bible = makeBible([{ name: 'Lạc Nam' }], [{ name: 'Đại sảnh' }]);
    const scene: OrchestratorSceneInput = {
      index: 1,
      settingName: 'Đại sảnh',
      characterNames: ['Lạc Nam'],
      summary: 'a',
      actionDescription: 'b',
      dialogues: [],
      narration: null,
      estimatedDurationSec: 5,
    };
    const r1 = ingestChapter(1, bible, [scene]);
    expect(sceneRepo.listByChapter(r1.chapterId)).toHaveLength(1);

    // Re-run on the SAME chapter (use chapterRepo to find existing chapter)
    const existing = chapterRepo.getByNumber(seriesId, 1)!;
    orchestrator.ingest({
      seriesId,
      chapterId: existing.id,
      chapterNumber: 1,
      storyBible: bible,
      scenes: [scene, { ...scene, index: 2, summary: 'second' }],
    });

    const after = sceneRepo.listByChapter(existing.id);
    expect(after).toHaveLength(2);

    // Character should still be 1 record + 1 version (matched, not duplicated)
    const characters = charRepo.listCharacters(seriesId);
    expect(characters).toHaveLength(1);
    expect(charRepo.listVersions(characters[0]!.id)).toHaveLength(1);
  });

  it('marks chapter as analyzed after ingest', () => {
    const bible = makeBible([{ name: 'Lạc Nam' }], []);
    const result = ingestChapter(1, bible, []);
    const chap = chapterRepo.get(result.chapterId)!;
    expect(chap.status).toBe('analyzed');
    expect(chap.chapterBibleJson).toBeTruthy();
    expect(chap.analyzedAt).toBeTruthy();
  });

  it('respects isLocked flag: no new version even if appearance changes', () => {
    const bible1 = makeBible([{ name: 'Lạc Nam', appearance: { hair: 'đen' } }], []);
    const r1 = ingestChapter(1, bible1, []);
    if (r1.characterResolutions[0]!.kind !== 'created') throw new Error();
    const charId = r1.characterResolutions[0]!.character.id;
    charRepo.setLocked(charId, true);

    const bible2 = makeBible([{ name: 'Lạc Nam', appearance: { hair: 'bạc' } }], []);
    const r2 = ingestChapter(2, bible2, []);
    expect(r2.characterResolutions[0]!.kind).toBe('matched');
    expect(charRepo.listVersions(charId)).toHaveLength(1);
  });
});
