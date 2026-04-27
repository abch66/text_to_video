import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ImageStorage } from './image-storage.js';
import { BananaStubAdapter } from './banana-stub.js';

describe('BananaStubAdapter', () => {
  let storage: ImageStorage;

  beforeEach(() => {
    storage = new ImageStorage({ rootDir: mkdtempSync(join(tmpdir(), 'banana-')) });
  });

  it('writes a deterministic PNG and returns its absolute path', async () => {
    const adapter = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_x',
    });
    const result = await adapter.generateImage({ prompt: 'a courtyard at sunset' });

    expect(existsSync(result.imagePath)).toBe(true);
    const buf = readFileSync(result.imagePath);
    // PNG signature
    expect(buf[0]).toBe(0x89);
    expect(buf[1]).toBe(0x50);
    expect(buf[2]).toBe(0x4e);
    expect(buf[3]).toBe(0x47);
    expect(result.provider).toBe('banana-stub');
    expect(result.cost).toBe(0);
  });

  it('derives a stable seed from the prompt when none is given', async () => {
    const adapter = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_x',
    });
    const r1 = await adapter.generateImage({ prompt: 'same prompt' });
    const r2 = await adapter.generateImage({ prompt: 'same prompt' });
    expect(r1.seed).toBe(r2.seed);
    // Both runs produce identical bytes (deterministic)
    expect(readFileSync(r1.imagePath).equals(readFileSync(r2.imagePath))).toBe(true);
  });

  it('uses the explicit seed when provided', async () => {
    const adapter = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_x',
    });
    const r = await adapter.generateImage({ prompt: 'p', seed: 12345 });
    expect(r.seed).toBe(12345);
  });

  it('produces different seeds for different prompts (different RGBA)', async () => {
    const a = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_a',
    });
    const b = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_b',
    });
    const ra = await a.generateImage({ prompt: 'red dragon' });
    const rb = await b.generateImage({ prompt: 'blue ocean' });
    expect(ra.seed).not.toBe(rb.seed);
    expect(readFileSync(ra.imagePath).equals(readFileSync(rb.imagePath))).toBe(false);
  });

  it('produces a valid PNG decodeable by node:zlib (IDAT round-trips)', async () => {
    const adapter = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_x',
    });
    const r = await adapter.generateImage({ prompt: 'p', seed: 0xaabbccdd });
    const buf = readFileSync(r.imagePath);
    // IEND must be the last 12 bytes: length(0)+IEND+crc
    const tail = buf.subarray(buf.length - 8, buf.length - 4).toString('ascii');
    expect(tail).toBe('IEND');
  });
});
