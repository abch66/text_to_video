import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { composeFinal } from './compose.js';
import { isFfmpegAvailable } from './ffmpeg-bin.js';

// These tests require a real ffmpeg binary. Skip when missing.
const HAS_FFMPEG = isFfmpegAvailable();
const d = HAS_FFMPEG ? describe : describe.skip;

function makeColorClip(path: string, color: string, durationSec: number): void {
  const r = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=${color}:s=320x240:d=${durationSec}:r=24`,
      '-f',
      'lavfi',
      '-i',
      `anullsrc=channel_layout=stereo:sample_rate=48000:d=${durationSec}`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      path,
    ],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) {
    throw new Error(`failed to make color clip: ${r.stderr}`);
  }
}

d('composeFinal (real ffmpeg)', () => {
  it('concatenates 3 colour clips into a single MP4', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'compose-'));
    try {
      const a = join(tmp, 'a.mp4');
      const b = join(tmp, 'b.mp4');
      const c = join(tmp, 'c.mp4');
      makeColorClip(a, 'red', 1);
      makeColorClip(b, 'green', 1);
      makeColorClip(c, 'blue', 1);

      const out = join(tmp, 'final.mp4');
      const result = await composeFinal(
        [
          { id: '1', videoPath: a, durationSec: 1 },
          { id: '2', videoPath: b, durationSec: 1 },
          { id: '3', videoPath: c, durationSec: 1 },
        ],
        { outputPath: out, width: 320, fps: 24 },
      );
      expect(result.outputPath).toBe(out);
      expect(existsSync(out)).toBe(true);
      expect(statSync(out).size).toBeGreaterThan(1000);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 60_000);
});
