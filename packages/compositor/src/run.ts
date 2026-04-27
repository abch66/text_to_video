// Thin async wrapper around `ffmpeg ...args`. Captures stderr and surfaces
// non-zero exit codes as Errors. No streaming output.

import { spawn } from 'node:child_process';
import { resolveFfmpegPath } from './ffmpeg-bin.js';

export interface RunFfmpegOptions {
  /** Hard timeout in ms. Default 10 minutes. */
  timeoutMs?: number;
  /** Optional progress callback parsed from stderr "out_time" lines. */
  onProgress?: (info: { outTimeSec: number | null; raw: string }) => void;
  /** Override binary path (test seam). */
  binPath?: string;
}

export function runFfmpeg(args: string[], opts: RunFfmpegOptions = {}): Promise<void> {
  const bin = opts.binPath ?? resolveFfmpegPath();
  return new Promise((resolve, reject) => {
    const finalArgs = ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:2', ...args];
    const proc = spawn(bin, finalArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
    const timeout = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`ffmpeg timed out after ${opts.timeoutMs ?? 600_000}ms`));
    }, opts.timeoutMs ?? 600_000);

    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      const txt = chunk.toString('utf8');
      stderr += txt;
      if (opts.onProgress) {
        for (const line of txt.split(/\r?\n/)) {
          if (line.startsWith('out_time_us=')) {
            const us = Number(line.slice('out_time_us='.length));
            opts.onProgress({ outTimeSec: Number.isFinite(us) ? us / 1e6 : null, raw: line });
          }
        }
      }
    });
    proc.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited code ${code}: ${stderr.slice(-1000)}`));
    });
  });
}
