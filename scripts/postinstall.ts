// Post-install diagnostic & soft setup.
//
// This script is intentionally non-blocking: it only WARNS the user about
// missing optional dependencies (Python, ffmpeg) so the install always
// succeeds even on machines that won't run lipsync. Setup of the Python
// venv for LatentSync is opt-in via `pnpm setup:python`.

import { execSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const SECTION = (s: string) => `\n[postinstall] ${s}`;

function detectCmd(cmd: string, args: string[] = ['--version']): string | null {
  try {
    const r = spawnSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.status === 0) return (r.stdout || r.stderr || '').trim().split(/\r?\n/)[0] ?? cmd;
    return null;
  } catch {
    return null;
  }
}

function which(cmd: string): string | null {
  try {
    const r = execSync(process.platform === 'win32' ? `where ${cmd}` : `which ${cmd}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString().trim();
    return r ? r.split(/\r?\n/)[0]! : null;
  } catch {
    return null;
  }
}

const STATUSES: { name: string; ok: boolean; detail: string }[] = [];

function check(name: string, ok: boolean, detail: string) {
  STATUSES.push({ name, ok, detail });
  const tag = ok ? 'OK' : 'MISS';
  // eslint-disable-next-line no-console
  console.log(`[postinstall] ${tag.padEnd(4)}  ${name.padEnd(18)}  ${detail}`);
}

console.log(SECTION('runtime diagnostic'));

// Node version
check('node', !!process.version, process.version);

// ffmpeg — required by @textvideo/compositor (M10).
const ffmpegPath = which('ffmpeg');
const ffmpegVersion = ffmpegPath ? detectCmd('ffmpeg', ['-version']) : null;
check(
  'ffmpeg',
  !!ffmpegPath,
  ffmpegPath
    ? `${ffmpegPath} (${ffmpegVersion?.replace(/^ffmpeg version\s*/i, '').slice(0, 60) ?? 'present'})`
    : 'NOT FOUND — final compose will fall back to ffmpeg-static if installed; otherwise the pipeline composer will throw.',
);

// Python — required only if user wants LatentSync lipsync (live_action mode).
const pythonCmd = ['python3.11', 'python3', 'python'].find((c) => detectCmd(c) !== null);
const pythonVersion = pythonCmd ? detectCmd(pythonCmd) : null;
check(
  'python',
  !!pythonCmd,
  pythonCmd
    ? `${pythonCmd} (${pythonVersion ?? 'present'})`
    : 'NOT FOUND — lipsync (live_action mode) will silently fall back to passthrough.',
);

// Chrome — used by Playwright with channel='chrome' for less-suspicious fingerprint.
const chromeCmd = ['google-chrome', 'google-chrome-stable', 'chromium', 'chrome'].find(
  (c) => which(c) !== null,
);
check(
  'chrome',
  !!chromeCmd,
  chromeCmd
    ? `${chromeCmd} found in PATH`
    : 'NOT FOUND — Playwright will use bundled Chromium (more detectable). Install Google Chrome for best stealth.',
);

// Python venv presence (informational — user must run `pnpm setup:python` to create).
const venvDir = './python/.venv';
check(
  'python venv',
  existsSync(venvDir),
  existsSync(venvDir)
    ? `${venvDir} present`
    : `${venvDir} not present — run "pnpm setup:python" to create (optional, only for live_action lipsync)`,
);

console.log(SECTION('summary'));
const missing = STATUSES.filter((s) => !s.ok && s.name === 'ffmpeg');
if (missing.length > 0) {
  console.warn(
    '[postinstall] WARNING: ffmpeg not found. The final compose stage will throw at runtime.\n' +
      '             - macOS:    brew install ffmpeg\n' +
      '             - Linux:    sudo apt install ffmpeg  (or distro equivalent)\n' +
      '             - Windows:  choco install ffmpeg\n' +
      '             OR: pnpm add -w ffmpeg-static  (bundled binary fallback)',
  );
}

console.log('[postinstall] done.');
