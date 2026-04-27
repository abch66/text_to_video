import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { eq, and } from 'drizzle-orm';

import * as schema from './schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('V2 schema CRUD', () => {
  let tmpDir: string;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let sqlite: Database.Database;

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'textvideo-schema-test-'));
    const dbPath = join(tmpDir, 'test.db');
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: join(__dirname, '..', 'drizzle') });
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates a series with default values', () => {
    const now = new Date().toISOString();
    db.insert(schema.series)
      .values({
        id: 'series_1',
        name: 'Đường Bá Chủ',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const rows = db.select().from(schema.series).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Đường Bá Chủ');
    expect(rows[0].visualMode).toBe('2d');
    expect(rows[0].episodeMode).toBe('one_chapter');
    expect(rows[0].episodeChapterCount).toBe(1);
    expect(rows[0].defaultVideoProvider).toBe('kling-1.5-std');
  });

  it('creates an arc linked to series', () => {
    const now = new Date().toISOString();
    db.insert(schema.arcs)
      .values({
        id: 'arc_1',
        seriesId: 'series_1',
        arcNumber: 1,
        name: 'Khởi đầu Lạc gia',
        chapterStart: 1,
        chapterEnd: 50,
        createdAt: now,
      })
      .run();

    const rows = db
      .select()
      .from(schema.arcs)
      .where(eq(schema.arcs.seriesId, 'series_1'))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0].chapterStart).toBe(1);
    expect(rows[0].chapterEnd).toBe(50);
  });

  it('creates chapter linked to series + arc', () => {
    const now = new Date().toISOString();
    db.insert(schema.chapters)
      .values({
        id: 'chap_1',
        seriesId: 'series_1',
        arcId: 'arc_1',
        chapterNumber: 1,
        title: 'Chương 1: Hai số phận',
        rawText: 'Một thanh niên Trái Đất xuyên không...',
        importedAt: now,
      })
      .run();

    const rows = db
      .select()
      .from(schema.chapters)
      .where(eq(schema.chapters.id, 'chap_1'))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('imported');
    expect(rows[0].chapterNumber).toBe(1);
  });

  it('creates character with versioning', () => {
    const now = new Date().toISOString();
    // entity
    db.insert(schema.charactersV2)
      .values({
        id: 'char_lac_nam',
        seriesId: 'series_1',
        name: 'Lạc Nam',
        aliases: JSON.stringify(['Nam', 'Lạc thiếu gia']),
        role: 'protagonist',
        firstSeenChapter: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // version 1: chương 1-50
    db.insert(schema.characterVersions)
      .values({
        id: 'ver_lac_nam_1',
        characterId: 'char_lac_nam',
        versionNumber: 1,
        chapterStart: 1,
        chapterEnd: 50,
        appearanceJson: JSON.stringify({
          age: 16,
          gender: 'male',
          build: 'gầy gò',
          hair: 'xám tro',
          distinctive: ['mù', 'sẹo mắt', 'băng gạc trắng'],
          outfit: 'áo nâu rách',
        }),
        appearanceDiff: 'initial appearance after rebirth',
        cultivationLevel: 'phàm nhân',
        createdAt: now,
      })
      .run();

    // version 2: chương 51-200 (after eye recovery)
    db.insert(schema.characterVersions)
      .values({
        id: 'ver_lac_nam_2',
        characterId: 'char_lac_nam',
        versionNumber: 2,
        chapterStart: 51,
        chapterEnd: 200,
        appearanceJson: JSON.stringify({
          age: 16,
          gender: 'male',
          build: 'gầy gò',
          hair: 'đen ngắn',
          distinctive: ['đôi mắt cơ khí đỏ', 'linh khí mỏng'],
          outfit: 'áo đen viền bạc',
        }),
        appearanceDiff: 'phục hồi mắt với cơ khí đỏ; cảm nhận được linh khí (Luyện Khí kỳ)',
        cultivationLevel: 'Luyện Khí kỳ',
        createdAt: now,
      })
      .run();

    // pick active version for chapter 75
    const versions = db
      .select()
      .from(schema.characterVersions)
      .where(eq(schema.characterVersions.characterId, 'char_lac_nam'))
      .all();
    expect(versions).toHaveLength(2);

    // chapter 75 should match version 2 (51-200)
    const targetChapter = 75;
    const activeVersion = versions.find(
      (v) =>
        v.chapterStart <= targetChapter &&
        (v.chapterEnd === null || v.chapterEnd >= targetChapter)
    );
    expect(activeVersion?.versionNumber).toBe(2);
  });

  it('creates character_memories with importance', () => {
    const now = new Date().toISOString();
    const facts = [
      { fact: 'Mất mắt năm 13 tuổi do cha ruột móc', importance: 5, chapter: 1 },
      { fact: 'Có Bá Chủ Hệ Thống thức tỉnh chương 1', importance: 5, chapter: 1 },
      { fact: 'Đột phá Luyện Khí kỳ chương 25', importance: 4, chapter: 25 },
      { fact: 'Mua kiếm Hắc Long ở Đông Thành', importance: 3, chapter: 42 },
    ];

    for (let i = 0; i < facts.length; i++) {
      db.insert(schema.characterMemories)
        .values({
          id: `mem_${i + 1}`,
          characterId: 'char_lac_nam',
          fact: facts[i].fact,
          chapterSeen: facts[i].chapter,
          importance: facts[i].importance,
          category: 'event',
          createdAt: now,
        })
        .run();
    }

    const rows = db
      .select()
      .from(schema.characterMemories)
      .where(eq(schema.characterMemories.characterId, 'char_lac_nam'))
      .all();
    expect(rows).toHaveLength(4);

    // top important facts
    const topFacts = rows.filter((m) => m.importance >= 4);
    expect(topFacts).toHaveLength(3);
  });

  it('creates settings with hierarchy and references', () => {
    const now = new Date().toISOString();
    // parent setting
    db.insert(schema.settingsV2)
      .values({
        id: 'set_lac_gia_phu',
        seriesId: 'series_1',
        name: 'Lạc Gia Phủ',
        description: 'Đại trang phủ của Lạc gia',
        category: 'residence',
        atmosphere: 'luxurious',
        firstSeenChapter: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // child setting
    db.insert(schema.settingsV2)
      .values({
        id: 'set_dai_sanh',
        seriesId: 'series_1',
        parentSettingId: 'set_lac_gia_phu',
        name: 'Đại sảnh Lạc gia',
        description: 'Phòng họp chính',
        category: 'residence',
        firstSeenChapter: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    // 5 angle references for parent
    const angles = ['wide', 'gate', 'main_hall', 'courtyard', 'night'];
    for (const angle of angles) {
      db.insert(schema.settingReferences)
        .values({
          id: `ref_${angle}`,
          settingId: 'set_lac_gia_phu',
          angle,
          createdAt: now,
        })
        .run();
    }

    const refs = db
      .select()
      .from(schema.settingReferences)
      .where(eq(schema.settingReferences.settingId, 'set_lac_gia_phu'))
      .all();
    expect(refs).toHaveLength(5);
  });

  it('creates account with credit tracking', () => {
    const now = new Date().toISOString();
    db.insert(schema.accounts)
      .values({
        id: 'acc_kling_1',
        provider: 'kling',
        email: 'kling.user1@gmail.com',
        label: 'Kling primary',
        profilePath: '/home/.../profiles/kling/acc_kling_1',
        creditBalance: 1000,
        topupCredits: 1000,
        fingerprintSeed: 12345,
        tags: JSON.stringify(['primary', 'pro_plan']),
        createdAt: now,
        updatedAt: now,
      })
      .run();

    const rows = db
      .select()
      .from(schema.accounts)
      .where(
        and(
          eq(schema.accounts.provider, 'kling'),
          eq(schema.accounts.status, 'active')
        )
      )
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0].creditBalance).toBe(1000);
  });

  it('creates embedding with binary vector', () => {
    const now = new Date().toISOString();
    // mock 384-dim embedding
    const dim = 384;
    const vec = new Float32Array(dim);
    for (let i = 0; i < dim; i++) vec[i] = Math.random() - 0.5;
    const buf = Buffer.from(vec.buffer);

    db.insert(schema.embeddings)
      .values({
        id: 'emb_lac_nam',
        ownerType: 'character',
        ownerId: 'char_lac_nam',
        seriesId: 'series_1',
        text: 'Lạc Nam, protagonist, mù lòa, có Bá Chủ Hệ Thống',
        vector: buf,
        dim,
        model: 'multilingual-e5-small',
        createdAt: now,
      })
      .run();

    const rows = db
      .select()
      .from(schema.embeddings)
      .where(eq(schema.embeddings.ownerId, 'char_lac_nam'))
      .all();
    expect(rows).toHaveLength(1);
    expect(rows[0].dim).toBe(384);
    // verify roundtrip
    const restored = new Float32Array(
      rows[0].vector.buffer,
      rows[0].vector.byteOffset,
      rows[0].vector.byteLength / 4
    );
    expect(restored.length).toBe(384);
  });

  it('creates relationships between characters', () => {
    const now = new Date().toISOString();
    db.insert(schema.charactersV2)
      .values({
        id: 'char_pha_loi',
        seriesId: 'series_1',
        name: 'Lạc Phá Lôi',
        role: 'antagonist',
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(schema.characterRelationships)
      .values({
        id: 'rel_1',
        fromCharacterId: 'char_pha_loi',
        toCharacterId: 'char_lac_nam',
        relationship: 'father',
        notes: 'Cha ruột phản bội, móc mắt con trai',
        createdAt: now,
      })
      .run();

    const rels = db
      .select()
      .from(schema.characterRelationships)
      .where(eq(schema.characterRelationships.toCharacterId, 'char_lac_nam'))
      .all();
    expect(rels).toHaveLength(1);
    expect(rels[0].relationship).toBe('father');
  });

  it('creates episode aggregating chapters', () => {
    const now = new Date().toISOString();
    db.insert(schema.episodes)
      .values({
        id: 'ep_1',
        seriesId: 'series_1',
        arcId: 'arc_1',
        episodeNumber: 1,
        title: 'Episode 1: Hai số phận',
        chapterIdsJson: JSON.stringify(['chap_1']),
        videoProvider: 'kling-1.5-std',
        createdAt: now,
      })
      .run();

    const rows = db
      .select()
      .from(schema.episodes)
      .where(eq(schema.episodes.id, 'ep_1'))
      .all();
    expect(rows).toHaveLength(1);
    const chapterIds = JSON.parse(rows[0].chapterIdsJson) as string[];
    expect(chapterIds).toEqual(['chap_1']);
  });

  it('foreign key cascade deletes children when series removed', () => {
    // count before
    const charsBefore = db
      .select()
      .from(schema.charactersV2)
      .where(eq(schema.charactersV2.seriesId, 'series_1'))
      .all();
    expect(charsBefore.length).toBeGreaterThan(0);

    // delete series
    db.delete(schema.series).where(eq(schema.series.id, 'series_1')).run();

    // children should be cascade-deleted
    const charsAfter = db
      .select()
      .from(schema.charactersV2)
      .where(eq(schema.charactersV2.seriesId, 'series_1'))
      .all();
    expect(charsAfter).toHaveLength(0);

    const arcsAfter = db
      .select()
      .from(schema.arcs)
      .where(eq(schema.arcs.seriesId, 'series_1'))
      .all();
    expect(arcsAfter).toHaveLength(0);

    const chapsAfter = db
      .select()
      .from(schema.chapters)
      .where(eq(schema.chapters.seriesId, 'series_1'))
      .all();
    expect(chapsAfter).toHaveLength(0);
  });
});
