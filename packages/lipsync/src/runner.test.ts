import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LatentSyncAdapter, LipsyncRunner } from './latentsync.js';

describe('LipsyncRunner', () => {
  let tmp: string;
  let videoPath: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'lsr-'));
    videoPath = join(tmp, 'src.mp4');
    writeFileSync(videoPath, Buffer.from([0, 0, 0, 1]));
  });
  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('passes through for 2d visual mode', async () => {
    const runner = new LipsyncRunner();
    const result = await runner.process({ videoPath, audioPath: 'x' }, '2d');
    expect(result.bypassed).toBe(true);
    expect(result.videoPath).toBe(videoPath);
  });

  it('passes through for 3d visual mode', async () => {
    const runner = new LipsyncRunner();
    const result = await runner.process({ videoPath, audioPath: 'x' }, '3d');
    expect(result.bypassed).toBe(true);
  });

  it('falls back to passthrough when LatentSync venv is missing', async () => {
    const adapter = new LatentSyncAdapter({ pythonRoot: join(tmp, 'no-venv') });
    expect(adapter.isAvailable()).toBe(false);
    const runner = new LipsyncRunner(adapter);
    const result = await runner.process({ videoPath, audioPath: 'x' }, 'live_action');
    expect(result.bypassed).toBe(true);
    expect(result.provider).toBe('passthrough');
  });
});
