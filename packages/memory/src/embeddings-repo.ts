// EmbeddingsRepository — store + search vector embeddings for entities.
//
// Implementation is pure JS cosine over all embeddings filtered by series + ownerType.
// For ~50K-500K vectors this is fast enough on modern hardware (<100ms search).
// For larger corpora, swap to sqlite-vec native extension; the storage format
// (BLOB of Float32Array little-endian) is identical, so migration is in-place.

import { eq, and, inArray } from 'drizzle-orm';
import { type DB, embeddings } from '@textvideo/storage';
import { randomUUID } from 'node:crypto';
import {
  cosineSimilarity,
  vectorToBuffer,
  bufferToVector,
  type Embedder,
} from './embedder.js';

export type OwnerType = 'character' | 'setting' | 'chapter' | 'memory';

export interface EmbeddingRecord {
  id: string;
  ownerType: OwnerType;
  ownerId: string;
  seriesId: string;
  text: string;
  vector: Float32Array;
  dim: number;
  model: string;
  createdAt: string;
}

export interface SearchHit {
  id: string;
  ownerType: OwnerType;
  ownerId: string;
  text: string;
  score: number;
}

export interface UpsertInput {
  ownerType: OwnerType;
  ownerId: string;
  seriesId: string;
  text: string;
  vector: Float32Array;
  model: string;
}

export interface SearchOptions {
  ownerTypes?: OwnerType[]; // restrict to subset
  topK?: number;
  minScore?: number; // discard hits below this cosine
}

function nowIso() {
  return new Date().toISOString();
}

export class EmbeddingsRepository {
  constructor(private db: DB) {}

  upsert(input: UpsertInput): EmbeddingRecord {
    // delete any existing row for this owner first (1 embedding per owner currently)
    this.db
      .delete(embeddings)
      .where(
        and(
          eq(embeddings.ownerType, input.ownerType),
          eq(embeddings.ownerId, input.ownerId)
        )
      )
      .run();

    const id = `emb_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(embeddings)
      .values({
        id,
        ownerType: input.ownerType,
        ownerId: input.ownerId,
        seriesId: input.seriesId,
        text: input.text,
        vector: vectorToBuffer(input.vector),
        dim: input.vector.length,
        model: input.model,
        createdAt: now,
      })
      .run();
    return {
      id,
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      seriesId: input.seriesId,
      text: input.text,
      vector: input.vector,
      dim: input.vector.length,
      model: input.model,
      createdAt: now,
    };
  }

  /**
   * Bulk upsert. Replaces any existing embeddings for matching (ownerType, ownerId).
   */
  upsertBatch(inputs: UpsertInput[]): EmbeddingRecord[] {
    const out: EmbeddingRecord[] = [];
    for (const i of inputs) out.push(this.upsert(i));
    return out;
  }

  getByOwner(ownerType: OwnerType, ownerId: string): EmbeddingRecord | null {
    const rows = this.db
      .select()
      .from(embeddings)
      .where(and(eq(embeddings.ownerType, ownerType), eq(embeddings.ownerId, ownerId)))
      .all();
    if (!rows[0]) return null;
    return rowToRecord(rows[0]);
  }

  deleteByOwner(ownerType: OwnerType, ownerId: string): void {
    this.db
      .delete(embeddings)
      .where(and(eq(embeddings.ownerType, ownerType), eq(embeddings.ownerId, ownerId)))
      .run();
  }

  deleteForSeries(seriesId: string): void {
    this.db.delete(embeddings).where(eq(embeddings.seriesId, seriesId)).run();
  }

  /**
   * Brute-force cosine similarity search across embeddings filtered by series.
   * Returns top-K hits sorted by score desc.
   *
   * For the personal-tool scale (~50K-500K vectors), this is fast enough.
   * Profile: ~1-3ms per 1000 384-dim vectors on a modern CPU.
   */
  search(
    seriesId: string,
    queryVector: Float32Array,
    opts: SearchOptions = {}
  ): SearchHit[] {
    const conditions = [eq(embeddings.seriesId, seriesId)];
    if (opts.ownerTypes && opts.ownerTypes.length > 0) {
      conditions.push(inArray(embeddings.ownerType, opts.ownerTypes));
    }
    const rows = this.db
      .select()
      .from(embeddings)
      .where(and(...conditions))
      .all();

    const topK = opts.topK ?? 10;
    const minScore = opts.minScore ?? -1;
    const scored: SearchHit[] = [];
    for (const row of rows) {
      const v = bufferToVector(row.vector as Buffer);
      if (v.length !== queryVector.length) continue; // dim mismatch (e.g. model swap)
      const score = cosineSimilarity(v, queryVector);
      if (score >= minScore) {
        scored.push({
          id: row.id,
          ownerType: row.ownerType as OwnerType,
          ownerId: row.ownerId,
          text: row.text,
          score,
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  /**
   * Same as search() but takes raw text and an embedder instead of a vector.
   */
  async searchByText(
    seriesId: string,
    queryText: string,
    embedder: Embedder,
    opts: SearchOptions = {}
  ): Promise<SearchHit[]> {
    const v = await embedder.embed(queryText);
    return this.search(seriesId, v, opts);
  }

  /**
   * Count embeddings for a series (useful for UI status).
   */
  countForSeries(seriesId: string): number {
    const rows = this.db
      .select({ id: embeddings.id })
      .from(embeddings)
      .where(eq(embeddings.seriesId, seriesId))
      .all();
    return rows.length;
  }
}

function rowToRecord(row: typeof embeddings.$inferSelect): EmbeddingRecord {
  return {
    id: row.id,
    ownerType: row.ownerType as OwnerType,
    ownerId: row.ownerId,
    seriesId: row.seriesId,
    text: row.text,
    vector: bufferToVector(row.vector as Buffer),
    dim: row.dim,
    model: row.model,
    createdAt: row.createdAt,
  };
}
