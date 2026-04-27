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
import { EmbeddingsRepository } from './embeddings-repo.js';
import { StubEmbedder } from './embedder.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('EmbeddingsRepository', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let repo: EmbeddingsRepository;
  const seriesId = 'series_test';
  const otherSeriesId = 'series_other';

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'emb-test-'));
    sqlite = new Database(join(tmpDir, 'test.db'));
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, { migrationsFolder: join(__dirname, '..', '..', 'storage', 'drizzle') });
    const now = new Date().toISOString();
    for (const id of [seriesId, otherSeriesId]) {
      db.insert(schema.series).values({ id, name: id, createdAt: now, updatedAt: now }).run();
    }
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    db.delete(schema.embeddings).run();
    repo = new EmbeddingsRepository(db);
  });

  it('upsert + getByOwner roundtrip preserves vector', async () => {
    const emb = new StubEmbedder(64);
    const v = await emb.embed('Lạc Nam protagonist');
    repo.upsert({
      ownerType: 'character',
      ownerId: 'char_1',
      seriesId,
      text: 'Lạc Nam protagonist',
      vector: v,
      model: emb.model,
    });
    const got = repo.getByOwner('character', 'char_1');
    expect(got).not.toBeNull();
    expect(got!.dim).toBe(64);
    expect(got!.vector.length).toBe(64);
    for (let i = 0; i < v.length; i++) expect(got!.vector[i]).toBeCloseTo(v[i]!, 6);
  });

  it('upsert replaces existing record (same owner)', async () => {
    const emb = new StubEmbedder(32);
    const v1 = await emb.embed('first');
    const v2 = await emb.embed('second different text');
    repo.upsert({ ownerType: 'character', ownerId: 'c1', seriesId, text: 'first', vector: v1, model: emb.model });
    repo.upsert({ ownerType: 'character', ownerId: 'c1', seriesId, text: 'second different text', vector: v2, model: emb.model });
    const got = repo.getByOwner('character', 'c1');
    expect(got!.text).toBe('second different text');
    // only 1 row
    expect(repo.countForSeries(seriesId)).toBe(1);
  });

  it('upsertBatch stores multiple', async () => {
    const emb = new StubEmbedder(32);
    const inputs = await Promise.all(
      ['Lạc Nam', 'Lạc Phá Lôi', 'Lạc Vũ'].map(async (name, i) => ({
        ownerType: 'character' as const,
        ownerId: `c${i}`,
        seriesId,
        text: name,
        vector: await emb.embed(name),
        model: emb.model,
      }))
    );
    repo.upsertBatch(inputs);
    expect(repo.countForSeries(seriesId)).toBe(3);
  });

  it('search returns top-K ranked by cosine similarity', async () => {
    const emb = new StubEmbedder(128);
    const seed = async (id: string, text: string, ownerType: 'character' | 'setting' = 'character') =>
      repo.upsert({ ownerType, ownerId: id, seriesId, text, vector: await emb.embed(text), model: emb.model });
    await seed('c1', 'Lạc Nam protagonist mù lòa');
    await seed('c2', 'Lạc Phá Lôi gia chủ tàn nhẫn');
    await seed('c3', 'Hoàn toàn không liên quan, một con chuột');

    const queryVec = await emb.embed('Lạc Nam protagonist mù lòa');
    const hits = repo.search(seriesId, queryVec, { topK: 2 });
    expect(hits).toHaveLength(2);
    expect(hits[0]?.ownerId).toBe('c1'); // exact match
    expect(hits[0]?.score).toBeGreaterThan(hits[1]!.score);
  });

  it('search filters by ownerType', async () => {
    const emb = new StubEmbedder(64);
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c1',
      seriesId,
      text: 'Lạc Nam',
      vector: await emb.embed('Lạc Nam'),
      model: emb.model,
    });
    await repo.upsert({
      ownerType: 'setting',
      ownerId: 's1',
      seriesId,
      text: 'Lạc gia phủ',
      vector: await emb.embed('Lạc gia phủ'),
      model: emb.model,
    });
    const queryVec = await emb.embed('Lạc');
    const charHits = repo.search(seriesId, queryVec, { ownerTypes: ['character'] });
    expect(charHits.every((h) => h.ownerType === 'character')).toBe(true);
    expect(charHits.length).toBeGreaterThan(0);

    const settingHits = repo.search(seriesId, queryVec, { ownerTypes: ['setting'] });
    expect(settingHits.every((h) => h.ownerType === 'setting')).toBe(true);
  });

  it('search isolates by series', async () => {
    const emb = new StubEmbedder(64);
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c_a',
      seriesId,
      text: 'Lạc Nam',
      vector: await emb.embed('Lạc Nam'),
      model: emb.model,
    });
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c_b',
      seriesId: otherSeriesId,
      text: 'Lạc Nam',
      vector: await emb.embed('Lạc Nam'),
      model: emb.model,
    });
    const q = await emb.embed('Lạc Nam');
    const a = repo.search(seriesId, q);
    const b = repo.search(otherSeriesId, q);
    expect(a).toHaveLength(1);
    expect(a[0]?.ownerId).toBe('c_a');
    expect(b).toHaveLength(1);
    expect(b[0]?.ownerId).toBe('c_b');
  });

  it('search applies minScore filter', async () => {
    const emb = new StubEmbedder(64);
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c1',
      seriesId,
      text: 'completely unrelated topic about cooking',
      vector: await emb.embed('completely unrelated topic about cooking'),
      model: emb.model,
    });
    const q = await emb.embed('Lạc Nam protagonist mù lòa');
    const all = repo.search(seriesId, q, { minScore: -1 });
    expect(all.length).toBe(1);
    const filtered = repo.search(seriesId, q, { minScore: 0.99 });
    expect(filtered.length).toBe(0);
  });

  it('search ignores embeddings with mismatched dim', async () => {
    const emb32 = new StubEmbedder(32);
    const emb64 = new StubEmbedder(64);
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c1',
      seriesId,
      text: 'Lạc Nam',
      vector: await emb32.embed('Lạc Nam'),
      model: emb32.model,
    });
    const q = await emb64.embed('Lạc Nam');
    const hits = repo.search(seriesId, q);
    expect(hits).toHaveLength(0); // dim mismatch silently skipped
  });

  it('searchByText embeds query and runs search', async () => {
    const emb = new StubEmbedder(64);
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c1',
      seriesId,
      text: 'Lạc Nam',
      vector: await emb.embed('Lạc Nam'),
      model: emb.model,
    });
    const hits = await repo.searchByText(seriesId, 'Lạc Nam', emb);
    expect(hits[0]?.ownerId).toBe('c1');
  });

  it('deleteByOwner + deleteForSeries work', async () => {
    const emb = new StubEmbedder(32);
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c1',
      seriesId,
      text: 'a',
      vector: await emb.embed('a'),
      model: emb.model,
    });
    await repo.upsert({
      ownerType: 'character',
      ownerId: 'c2',
      seriesId,
      text: 'b',
      vector: await emb.embed('b'),
      model: emb.model,
    });
    expect(repo.countForSeries(seriesId)).toBe(2);
    repo.deleteByOwner('character', 'c1');
    expect(repo.countForSeries(seriesId)).toBe(1);
    repo.deleteForSeries(seriesId);
    expect(repo.countForSeries(seriesId)).toBe(0);
  });
});
