// LatentSyncAdapter — wraps a Python subprocess running the LatentSync model.
//
// SKELETON ONLY: The actual subprocess invocation requires the user to have
// run scripts/postinstall.ts (which sets up python/.venv with torch and
// LatentSync weights). Until that's done, the adapter detects the missing
// venv at runtime and falls back to PassthroughAdapter via the orchestrator.
//
// CLI contract assumed (must match `python/lipsync_runner.py` once added):
//
//   $venv/bin/python -m latentsync.runner \
//       --video <input.mp4> \
//       --audio <input.wav> \
//       --output <out.mp4> \
//       [--checkpoint <path>]

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { ProviderError } from '@textvideo/core';
import { deriveLipsyncOutputPath, PassthroughAdapter } from './passthrough.js';
import type { LipsyncAdapter, LipsyncRequest, LipsyncResult, LipsyncProvider } from './types.js';

export interface LatentSyncAdapterOptions {
  /** Path to the project's python/ directory (contains .venv after setup). */
  pythonRoot: string;
  /** Optional model weight override. */
  defaultCheckpoint?: string;
  /** Hard timeout for the Python subprocess (ms). Default 10 minutes. */
  timeoutMs?: number;
}

export class LatentSyncAdapter implements LipsyncAdapter {
  readonly provider: LipsyncProvider = 'latentsync';

  constructor(private readonly opts: LatentSyncAdapterOptions) {}

  /** Returns true when python venv + module are likely available. */
  isAvailable(): boolean {
    const venv = join(this.opts.pythonRoot, '.venv');
    if (!existsSync(venv)) return false;
    const py = join(venv, 'bin', 'python');
    const pyWin = join(venv, 'Scripts', 'python.exe');
    return existsSync(py) || existsSync(pyWin);
  }

  async process(req: LipsyncRequest): Promise<LipsyncResult> {
    if (!this.isAvailable()) {
      throw new ProviderError(
        'lipsync',
        `LatentSync venv not found under ${this.opts.pythonRoot}. ` +
          `Run "pnpm setup:python" or fall back to PassthroughAdapter.`,
      );
    }

    const venv = join(this.opts.pythonRoot, '.venv');
    const py = existsSync(join(venv, 'bin', 'python'))
      ? join(venv, 'bin', 'python')
      : join(venv, 'Scripts', 'python.exe');

    const out = req.outputPath ?? deriveLipsyncOutputPath(req.videoPath);
    if (!existsSync(dirname(out))) mkdirSync(dirname(out), { recursive: true });

    const args: string[] = [
      '-m',
      'latentsync.runner',
      '--video',
      req.videoPath,
      '--audio',
      req.audioPath,
      '--output',
      out,
    ];
    const checkpoint = req.checkpointPath ?? this.opts.defaultCheckpoint;
    if (checkpoint) args.push('--checkpoint', checkpoint);

    await runWithTimeout(py, args, this.opts.timeoutMs ?? 10 * 60 * 1000);

    return {
      videoPath: out,
      provider: this.provider,
      bypassed: false,
    };
  }
}

/**
 * Runner that picks LatentSync if its venv is available and the visualMode
 * permits, otherwise falls back to passthrough. Used by the pipeline so the
 * stage never throws when running in stub mode.
 */
export class LipsyncRunner {
  private readonly passthrough = new PassthroughAdapter();

  constructor(private readonly latentSync?: LatentSyncAdapter) {}

  async process(req: LipsyncRequest, visualMode: '2d' | '3d' | 'live_action'): Promise<LipsyncResult> {
    if (visualMode !== 'live_action') {
      return this.passthrough.process(req);
    }
    if (!this.latentSync || !this.latentSync.isAvailable()) {
      return this.passthrough.process(req);
    }
    try {
      return await this.latentSync.process(req);
    } catch (err) {
      // Last-resort: never block the pipeline because lipsync misbehaves —
      // fall through to passthrough and surface a reason on the result.
      const result = await this.passthrough.process(req);
      result.reason = `latentsync failed: ${err instanceof Error ? err.message : String(err)}`;
      return result;
    }
  }
}

function runWithTimeout(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`lipsync subprocess timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`lipsync exited code ${code}: ${stderr.slice(-500)}`));
    });
  });
}
