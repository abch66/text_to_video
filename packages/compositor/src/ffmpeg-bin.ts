// Resolve the ffmpeg binary. Prefers the system ffmpeg when present (faster
// and more codec coverage); falls back to ffmpeg-static when not. The
// resolution happens lazily so unit tests don't need the binary present.

import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

let cached: string | null | undefined;

export function resolveFfmpegPath(): string {
  if (cached !== undefined) {
    if (cached === null) throw new Error('ffmpeg not found');
    return cached;
  }
  cached = detect();
  if (cached === null) throw new Error('ffmpeg not found — install ffmpeg or pnpm add ffmpeg-static');
  return cached;
}

function detect(): string | null {
  // 1) System ffmpeg in PATH.
  try {
    const out = execSync('which ffmpeg', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (out && existsSync(out)) return out;
  } catch {
    // ignore
  }
  try {
    const out = execSync('where ffmpeg', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split(/\r?\n/)[0];
    if (out && existsSync(out)) return out;
  } catch {
    // ignore
  }

  // 2) ffmpeg-static (optional dep). createRequire so we can require a CJS
  //    module from this ESM file without breaking when the dep is absent.
  try {
    const req = createRequire(import.meta.url);
    const mod = req('ffmpeg-static') as unknown;
    if (typeof mod === 'string' && existsSync(mod)) return mod;
    if (mod && typeof mod === 'object' && 'default' in mod) {
      const v = (mod as { default: unknown }).default;
      if (typeof v === 'string' && existsSync(v)) return v;
    }
  } catch {
    // ignore
  }

  return null;
}

export function isFfmpegAvailable(): boolean {
  try {
    resolveFfmpegPath();
    return true;
  } catch {
    return false;
  }
}

/** Test seam — let unit tests inject a path. */
export function _setFfmpegPathForTesting(path: string | null): void {
  cached = path;
}
