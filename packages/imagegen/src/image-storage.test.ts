import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ImageStorage } from './image-storage.js';

describe('ImageStorage', () => {
  let rootDir: string;
  let storage: ImageStorage;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'imagegen-'));
    storage = new ImageStorage({ rootDir });
  });

  it('writes a buffer to <root>/<series>/<kind>/<ownerId>.png and returns absolute path', () => {
    const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d]); // PNG header bytes
    const path = storage.write({
      seriesId: 'sr_abc',
      kind: 'setting_reference',
      ownerId: 'ref_lacgia',
      suffix: 'wide',
      data: buf,
    });

    expect(path).toBe(join(rootDir, 'sr_abc', 'setting_reference', 'ref_lacgia__wide.png'));
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path).equals(buf)).toBe(true);
  });

  it('omits the suffix segment when no suffix is given', () => {
    const path = storage.write({
      seriesId: 'sr_abc',
      kind: 'scene_keyframe_start',
      ownerId: 'sc_001',
      data: Buffer.from('x'),
    });

    expect(path).toBe(join(rootDir, 'sr_abc', 'scene_keyframe_start', 'sc_001.png'));
  });

  it('decodes data: URLs and writes the binary correctly', () => {
    // 1x1 PNG (transparent) base64
    const dataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkAAIAAAoAAv/lxKUAAAAASUVORK5CYII=';
    const path = storage.write({
      seriesId: 'sr_abc',
      kind: 'character_sheet',
      ownerId: 'ch_lac_nam',
      data: dataUrl,
    });

    const written = readFileSync(path);
    // PNG magic header
    expect(written[0]).toBe(0x89);
    expect(written[1]).toBe(0x50);
    expect(written[2]).toBe(0x4e);
    expect(written[3]).toBe(0x47);
  });

  it('decodes raw base64 (no data: prefix)', () => {
    const raw = Buffer.from('hello').toString('base64');
    const path = storage.write({
      seriesId: 'sr_abc',
      kind: 'setting_reference',
      ownerId: 'ref_x',
      data: raw,
    });
    expect(readFileSync(path).toString()).toBe('hello');
  });

  it('readAsDataUrl produces a valid data: URL roundtrip', () => {
    const path = storage.write({
      seriesId: 'sr_abc',
      kind: 'setting_reference',
      ownerId: 'ref_x',
      data: Buffer.from('hello'),
    });

    const url = storage.readAsDataUrl(path, 'image/png');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    const b64 = url.slice('data:image/png;base64,'.length);
    expect(Buffer.from(b64, 'base64').toString()).toBe('hello');
  });

  it('pathFor is deterministic for the same inputs (no I/O)', () => {
    const p1 = storage.pathFor({
      seriesId: 'sr_abc',
      kind: 'setting_reference',
      ownerId: 'ref_x',
      suffix: 'gate',
    });
    const p2 = storage.pathFor({
      seriesId: 'sr_abc',
      kind: 'setting_reference',
      ownerId: 'ref_x',
      suffix: 'gate',
    });
    expect(p1).toBe(p2);
  });

  it('creates the rootDir if it does not exist', () => {
    const fresh = join(rootDir, 'nested', 'x', 'y');
    expect(existsSync(fresh)).toBe(false);
    new ImageStorage({ rootDir: fresh });
    expect(existsSync(fresh)).toBe(true);
  });
});
