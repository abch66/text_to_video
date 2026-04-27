import { describe, it, expect } from 'vitest';
import { buildStubMp4, seedFromString } from './stub-mp4.js';

describe('buildStubMp4', () => {
  it('produces an ISOBMFF-shaped buffer starting with ftyp box', () => {
    const buf = buildStubMp4(123, 64);
    // First 4 bytes = box size, next 4 = type 'ftyp'
    expect(buf.length).toBeGreaterThan(8);
    expect(buf.slice(4, 8).toString('ascii')).toBe('ftyp');
  });

  it('includes a moov, free, and mdat box in the stream', () => {
    const buf = buildStubMp4(1, 32);
    const types = readTopLevelBoxTypes(buf);
    expect(types).toContain('ftyp');
    expect(types).toContain('moov');
    expect(types).toContain('free');
    expect(types).toContain('mdat');
  });

  it('is deterministic per seed (same seed → identical bytes)', () => {
    const a = buildStubMp4(42, 64);
    const b = buildStubMp4(42, 64);
    expect(a.equals(b)).toBe(true);
  });

  it('differs when seed differs', () => {
    const a = buildStubMp4(1, 64);
    const b = buildStubMp4(2, 64);
    expect(a.equals(b)).toBe(false);
  });

  it('payload size scales with payloadSize parameter', () => {
    const small = buildStubMp4(1, 32);
    const large = buildStubMp4(1, 1024);
    expect(large.length).toBeGreaterThan(small.length);
    expect(large.length - small.length).toBeGreaterThanOrEqual(1024 - 32);
  });
});

describe('seedFromString', () => {
  it('is deterministic and 32-bit', () => {
    const a = seedFromString('hello');
    const b = seedFromString('hello');
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(2 ** 32);
  });

  it('produces different values for different strings', () => {
    expect(seedFromString('a')).not.toBe(seedFromString('b'));
  });
});

function readTopLevelBoxTypes(buf: Buffer): string[] {
  const types: string[] = [];
  let pos = 0;
  while (pos + 8 <= buf.length) {
    const size = buf.readUInt32BE(pos);
    const type = buf.slice(pos + 4, pos + 8).toString('ascii');
    types.push(type);
    if (size === 0) break;
    pos += size;
  }
  return types;
}
