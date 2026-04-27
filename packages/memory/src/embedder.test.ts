import { describe, it, expect } from 'vitest';
import {
  cosineSimilarity,
  l2Normalize,
  vectorToBuffer,
  bufferToVector,
  StubEmbedder,
} from './embedder.js';

describe('cosineSimilarity', () => {
  it('returns 1 for identical vectors', () => {
    const v = new Float32Array([1, 2, 3]);
    expect(cosineSimilarity(v, v)).toBeCloseTo(1);
  });

  it('returns -1 for opposite vectors', () => {
    const a = new Float32Array([1, 0]);
    const b = new Float32Array([-1, 0]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(-1);
  });

  it('returns 0 for orthogonal vectors', () => {
    const a = new Float32Array([1, 0]);
    const b = new Float32Array([0, 1]);
    expect(cosineSimilarity(a, b)).toBeCloseTo(0);
  });

  it('returns 0 when one vector is zero', () => {
    const a = new Float32Array([0, 0, 0]);
    const b = new Float32Array([1, 2, 3]);
    expect(cosineSimilarity(a, b)).toBe(0);
  });

  it('throws on dim mismatch', () => {
    const a = new Float32Array(3);
    const b = new Float32Array(4);
    expect(() => cosineSimilarity(a, b)).toThrow(/dim mismatch/);
  });
});

describe('l2Normalize', () => {
  it('produces unit-norm vector', () => {
    const v = new Float32Array([3, 4]);
    l2Normalize(v);
    const norm = Math.sqrt(v[0]! * v[0]! + v[1]! * v[1]!);
    expect(norm).toBeCloseTo(1);
  });

  it('handles zero vector', () => {
    const v = new Float32Array([0, 0, 0]);
    l2Normalize(v);
    expect(v[0]).toBe(0);
  });
});

describe('vectorToBuffer / bufferToVector roundtrip', () => {
  it('preserves values exactly', () => {
    const v = new Float32Array([1.5, -2.25, 3.125, 0, 1e-5]);
    const buf = vectorToBuffer(v);
    const restored = bufferToVector(buf);
    expect(restored.length).toBe(v.length);
    for (let i = 0; i < v.length; i++) {
      expect(restored[i]).toBeCloseTo(v[i]!, 6);
    }
  });

  it('handles 384-dim vector', () => {
    const v = new Float32Array(384);
    for (let i = 0; i < 384; i++) v[i] = Math.sin(i);
    const buf = vectorToBuffer(v);
    expect(buf.byteLength).toBe(384 * 4);
    const restored = bufferToVector(buf);
    expect(restored.length).toBe(384);
    for (let i = 0; i < 384; i++) expect(restored[i]).toBeCloseTo(Math.sin(i), 6);
  });
});

describe('StubEmbedder', () => {
  it('produces consistent vectors for same input', async () => {
    const emb = new StubEmbedder(64);
    const v1 = await emb.embed('Lạc Nam protagonist');
    const v2 = await emb.embed('Lạc Nam protagonist');
    expect(v1).toEqual(v2);
  });

  it('produces unit-norm vectors', async () => {
    const emb = new StubEmbedder(32);
    const v = await emb.embed('test text');
    let n = 0;
    for (let i = 0; i < v.length; i++) n += v[i]! * v[i]!;
    expect(Math.sqrt(n)).toBeCloseTo(1);
  });

  it('similar texts yield higher cosine than distinct texts', async () => {
    const emb = new StubEmbedder(128);
    const a = await emb.embed('Lạc Nam protagonist mù lòa');
    const b = await emb.embed('Lạc Nam protagonist mù');
    const c = await emb.embed('Hoàn toàn không liên quan, đây là chuột');
    const simAB = cosineSimilarity(a, b);
    const simAC = cosineSimilarity(a, c);
    expect(simAB).toBeGreaterThan(simAC);
  });

  it('handles empty string', async () => {
    const emb = new StubEmbedder(16);
    const v = await emb.embed('');
    expect(v.length).toBe(16);
    // all zeros for empty text
    let sum = 0;
    for (let i = 0; i < v.length; i++) sum += Math.abs(v[i]!);
    expect(sum).toBe(0);
  });

  it('embedBatch returns same as sequential embed', async () => {
    const emb = new StubEmbedder(32);
    const texts = ['a', 'b c', 'three words here'];
    const seq = await Promise.all(texts.map((t) => emb.embed(t)));
    const batch = await emb.embedBatch!(texts);
    for (let i = 0; i < texts.length; i++) {
      expect(batch[i]).toEqual(seq[i]);
    }
  });

  it('exposes model identifier with dim', () => {
    const emb = new StubEmbedder(384);
    expect(emb.model).toBe('stub-d384');
    expect(emb.dim).toBe(384);
  });
});
