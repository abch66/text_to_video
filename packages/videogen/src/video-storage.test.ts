import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, statSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VideoStorage } from './video-storage.js';

describe('VideoStorage', () => {
  let storage: VideoStorage;
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'vg-'));
    storage = new VideoStorage({ rootDir: root });
  });

  it('writes mp4 to <root>/<seriesId>/<kind>/<ownerId>.mp4', () => {
    const path = storage.write({
      seriesId: 'sr_a',
      kind: 'scene_video',
      ownerId: 'sc_001',
      data: Buffer.from('AAAA'),
    });
    expect(path).toBe(join(root, 'sr_a', 'scene_video', 'sc_001.mp4'));
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path).toString()).toBe('AAAA');
  });

  it('honors suffix and ext overrides', () => {
    const path = storage.write({
      seriesId: 'sr_a',
      kind: 'scene_preview',
      ownerId: 'sc_001',
      suffix: 'thumb',
      ext: 'webm',
      data: Buffer.from('B'),
    });
    expect(path).toBe(join(root, 'sr_a', 'scene_preview', 'sc_001__thumb.webm'));
  });

  it('decodes base64 data URLs', () => {
    const b64 = Buffer.from('hello').toString('base64');
    const path = storage.write({
      seriesId: 'sr_a',
      kind: 'scene_video',
      ownerId: 'sc_x',
      data: `data:video/mp4;base64,${b64}`,
    });
    expect(readFileSync(path).toString()).toBe('hello');
  });

  it('readAsDataUrl roundtrips the bytes', () => {
    const path = storage.write({
      seriesId: 'sr_a',
      kind: 'scene_video',
      ownerId: 'sc_y',
      data: Buffer.from('hi'),
    });
    const url = storage.readAsDataUrl(path, 'video/mp4');
    expect(url.startsWith('data:video/mp4;base64,')).toBe(true);
    expect(url.split(',')[1]).toBe(Buffer.from('hi').toString('base64'));
  });

  it('pathFor matches write result', () => {
    const req = {
      seriesId: 'sr_a',
      kind: 'scene_video' as const,
      ownerId: 'sc_001',
    };
    const expected = storage.pathFor(req);
    const got = storage.write({ ...req, data: Buffer.from('x') });
    expect(got).toBe(expected);
    expect(statSync(got).size).toBe(1);
  });
});
