// Embedder interface + stub implementation.
//
// Production uses TransformersEmbedder (multilingual-e5-small, 384-dim, offline)
// which is implemented in a separate file (transformers-embedder.ts) to keep
// the heavy `@xenova/transformers` import tree-shakeable / lazy.
//
// Tests use StubEmbedder — deterministic hash-based vectors for repeatability
// without downloading models or hitting native code.

export interface Embedder {
  /** Vector dimension — must match across all embeddings stored for a series. */
  readonly dim: number;
  /** Model identifier used to gate compatibility. */
  readonly model: string;

  /** Embed a single text. */
  embed(text: string): Promise<Float32Array>;

  /** Optional batch — falls back to sequential embed() if not implemented. */
  embedBatch?(texts: string[]): Promise<Float32Array[]>;
}

/**
 * Compute cosine similarity between two vectors. Both must be the same length.
 * Returns a value in [-1, 1] (typically [0, 1] for normalized embeddings).
 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dim mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const ai = a[i]!;
    const bi = b[i]!;
    dot += ai * bi;
    na += ai * ai;
    nb += bi * bi;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * L2-normalize a vector in place. Used to make cosine = dot product.
 */
export function l2Normalize(v: Float32Array): Float32Array {
  let norm = 0;
  for (let i = 0; i < v.length; i++) norm += v[i]! * v[i]!;
  norm = Math.sqrt(norm);
  if (norm === 0) return v;
  for (let i = 0; i < v.length; i++) v[i] = v[i]! / norm;
  return v;
}

/**
 * Convert a Float32Array to a Buffer for storage in SQLite.
 */
export function vectorToBuffer(v: Float32Array): Buffer {
  return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
}

/**
 * Restore a Float32Array from a Buffer read from SQLite.
 * Copies into a fresh ArrayBuffer to avoid Node.js shared-buffer aliasing.
 */
export function bufferToVector(buf: Buffer | Uint8Array): Float32Array {
  // Defensive copy — better-sqlite3 may return a Buffer that aliases shared memory
  const u8 = Uint8Array.from(buf);
  return new Float32Array(u8.buffer, u8.byteOffset, u8.byteLength / 4);
}

// ─── Deterministic stub embedder for tests ───────────────────────────────────

/**
 * Hash-based deterministic embedder. Same input → same output, no model load.
 * Maps text to a fixed-dim L2-normalized vector by hashing tri-grams into
 * dim buckets (a simple bag-of-character-ngrams in vector space).
 */
export class StubEmbedder implements Embedder {
  readonly dim: number;
  readonly model: string;

  constructor(dim = 64) {
    this.dim = dim;
    this.model = `stub-d${dim}`;
  }

  async embed(text: string): Promise<Float32Array> {
    return this.embedSync(text);
  }

  async embedBatch(texts: string[]): Promise<Float32Array[]> {
    return texts.map((t) => this.embedSync(t));
  }

  embedSync(text: string): Float32Array {
    const v = new Float32Array(this.dim);
    if (!text) return v;
    const norm = text.toLowerCase().trim();
    // tri-grams plus tokens for some semantic-ish overlap
    const tokens = norm.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      const hb = simpleHash(tok) % this.dim;
      v[hb]! += 1.0;
    }
    for (let i = 0; i < norm.length - 2; i++) {
      const tri = norm.slice(i, i + 3);
      const hb = simpleHash(tri) % this.dim;
      v[hb]! += 0.3;
    }
    return l2Normalize(v);
  }
}

function simpleHash(s: string): number {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h >>> 0;
}
