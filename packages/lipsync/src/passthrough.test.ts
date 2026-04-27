import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PassthroughAdapter, deriveLipsyncOutputPath } from './passthrough.js';

describe('PassthroughAdapter', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'lipsync-pt-'));
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns the same video path when no outputPath given', async () => {
    const src = join(tmp, 'src.mp4');
    writeFileSync(src, Buffer.from([0, 0, 0, 1]));
    const adapter = new PassthroughAdapter();
    const result = await adapter.process({
      videoPath: src,
      audioPath: 'unused',
    });
    expect(result.videoPath).toBe(src);
    expect(result.bypassed).toBe(true);
    expect(result.provider).toBe('passthrough');
  });

  it('copies the file when outputPath is provided', async () => {
    const src = join(tmp, 'src.mp4');
    const dst = join(tmp, 'sub', 'dst.mp4');
    const data = Buffer.from('mp4 bytes here');
    writeFileSync(src, data);
    const adapter = new PassthroughAdapter();
    const result = await adapter.process({ videoPath: src, audioPath: 'x', outputPath: dst });
    expect(result.videoPath).toBe(dst);
    expect(existsSync(dst)).toBe(true);
    expect(readFileSync(dst)).toEqual(data);
  });
});

describe('deriveLipsyncOutputPath', () => {
  it('inserts __lipsync before the extension', () => {
    expect(deriveLipsyncOutputPath('/a/b/scene.mp4')).toMatch(/scene__lipsync\.mp4$/);
  });
});
