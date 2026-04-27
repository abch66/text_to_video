// SceneTtsService — assembles the per-scene audio track from a Scene's
// dialogues + narration by calling the underlying TtsAdapter for each line
// and concatenating the results into a single WAV.
//
// The orchestrator persists the resulting audioPath through SceneTtsSink.
// AccountPool integration mirrors VideoService.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AudioStorage } from './audio-storage.js';
import type {
  TtsAdapter,
  TtsProvider,
  TtsRequest,
  VoiceTraits,
} from './types.js';
import { buildWav, estimateSpeechDurationSec } from './wav.js';

export type AudioStatus =
  | 'pending'
  | 'queued'
  | 'generating'
  | 'ready'
  | 'failed';

export interface SceneTtsDialogueInput {
  /** Stable identifier inside the scene, e.g. 'd0', 'd1'. */
  index: number;
  characterName: string;
  text: string;
  voiceTraits?: VoiceTraits;
  voiceId?: string;
}

export interface SceneTtsContext {
  scene: {
    id: string;
    durationHintSec: number;
    narration: string | null;
    narrationVoiceTraits?: VoiceTraits;
  };
  dialogues: SceneTtsDialogueInput[];
}

export interface SceneTtsSink {
  setStatus(sceneId: string, status: AudioStatus, errorMessage?: string | null): void;
  setAudio(sceneId: string, audioPath: string): void;
}

export interface TtsAccountPoolPick {
  ok: true;
  account: { id: string; creditBalance: number };
}

export interface TtsAccountPoolReject {
  ok: false;
  reason: string;
}

export interface TtsAccountPoolLike {
  pickAndRecord(
    provider: TtsProvider,
    opts: { operation: string; itemId: string; cost: number; minCredits: number },
  ): TtsAccountPoolPick | TtsAccountPoolReject;
}

export interface AdapterFactoryArgs {
  provider: TtsProvider;
  accountId: string | null;
  ownerId: string;
  seriesId: string;
  /** Sub-id for storing per-line audio (e.g. 'd0', 'narration'). */
  partId: string;
}

export interface SceneTtsServiceConfig {
  adapterFactory: (args: AdapterFactoryArgs) => TtsAdapter;
  storage: AudioStorage;
  sink: SceneTtsSink;
  pool?: TtsAccountPoolLike;
  seriesId: string;
  defaultProvider: TtsProvider;
  estimatedCostPerCall?: number;
  /** Hint passed to the stub adapter when no real provider runs. */
  stubSignal?: 'silence' | 'sine';
}

export interface RenderSceneAudioResult {
  sceneId: string;
  audioPath: string;
  durationSec: number;
  provider: TtsProvider;
  partsUsed: number;
}

export interface RenderSceneAudioError {
  sceneId: string;
  error: string;
  poolReason?: string;
}

export class SceneTtsService {
  constructor(private readonly cfg: SceneTtsServiceConfig) {}

  async renderSceneAudio(
    ctx: SceneTtsContext,
  ): Promise<RenderSceneAudioResult | RenderSceneAudioError> {
    const { sink, pool, defaultProvider, estimatedCostPerCall = 1, seriesId } = this.cfg;
    const provider: TtsProvider = defaultProvider;

    sink.setStatus(ctx.scene.id, 'queued');

    let accountId: string | null = null;
    if (pool) {
      const picked = pool.pickAndRecord(provider, {
        operation: 'tts',
        itemId: ctx.scene.id,
        cost: estimatedCostPerCall,
        minCredits: estimatedCostPerCall,
      });
      if (!picked.ok) {
        sink.setStatus(ctx.scene.id, 'failed', `pool: ${picked.reason}`);
        return { sceneId: ctx.scene.id, error: 'no available account', poolReason: picked.reason };
      }
      accountId = picked.account.id;
    }

    sink.setStatus(ctx.scene.id, 'generating');

    const parts: Array<{ path: string; durationSec: number }> = [];

    try {
      // Narration first, then dialogues in order.
      if (ctx.scene.narration && ctx.scene.narration.trim()) {
        const part = await this._renderLine({
          accountId,
          sceneId: ctx.scene.id,
          partId: 'narration',
          provider,
          req: {
            text: ctx.scene.narration,
            voiceTraits: ctx.scene.narrationVoiceTraits ?? { archetype: 'narrator' },
            expectedDurationSec: estimateSpeechDurationSec(ctx.scene.narration),
            accountId: accountId ?? undefined,
          },
        });
        parts.push(part);
      }

      for (const d of ctx.dialogues) {
        const part = await this._renderLine({
          accountId,
          sceneId: ctx.scene.id,
          partId: `d${d.index}`,
          provider,
          req: {
            text: d.text,
            voiceId: d.voiceId,
            voiceTraits: d.voiceTraits,
            expectedDurationSec: estimateSpeechDurationSec(d.text),
            accountId: accountId ?? undefined,
          },
        });
        parts.push(part);
      }

      // If the scene has no spoken content at all, synthesise pure silence
      // matching durationHintSec so the compositor still has an audio track.
      if (parts.length === 0) {
        const wav = buildWav({
          durationSec: Math.max(0.5, ctx.scene.durationHintSec ?? 3),
          signal: 'silence',
        });
        const audioPath = this.cfg.storage.write({
          seriesId,
          kind: 'scene_audio',
          ownerId: ctx.scene.id,
          suffix: 'silent',
          data: wav,
          ext: 'wav',
        });
        sink.setAudio(ctx.scene.id, audioPath);
        sink.setStatus(ctx.scene.id, 'ready');
        return {
          sceneId: ctx.scene.id,
          audioPath,
          durationSec: Math.max(0.5, ctx.scene.durationHintSec ?? 3),
          provider,
          partsUsed: 0,
        };
      }

      // Concatenate parts. With our stub WAV files all the same sample-rate
      // we can use a header-aware concatenation. Otherwise we fall back to
      // ffmpeg if available; this works for both stub WAVs and real provider
      // outputs (which may be mp3/wav at different rates).
      const concatPath = await this._concat(parts.map((p) => p.path), ctx.scene.id);
      const totalDuration = parts.reduce((s, p) => s + p.durationSec, 0);

      sink.setAudio(ctx.scene.id, concatPath);
      sink.setStatus(ctx.scene.id, 'ready');
      return {
        sceneId: ctx.scene.id,
        audioPath: concatPath,
        durationSec: totalDuration,
        provider,
        partsUsed: parts.length,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sink.setStatus(ctx.scene.id, 'failed', msg);
      return { sceneId: ctx.scene.id, error: msg };
    }
  }

  private async _renderLine(args: {
    accountId: string | null;
    sceneId: string;
    partId: string;
    provider: TtsProvider;
    req: TtsRequest;
  }): Promise<{ path: string; durationSec: number }> {
    const adapter = this.cfg.adapterFactory({
      provider: args.provider,
      accountId: args.accountId,
      ownerId: args.sceneId,
      seriesId: this.cfg.seriesId,
      partId: args.partId,
    });
    const result = await adapter.generate(args.req);
    return { path: result.audioPath, durationSec: result.durationSec };
  }

  private async _concat(paths: string[], sceneId: string): Promise<string> {
    if (paths.length === 1) return paths[0]!;

    // Strategy 1 — if every input is a 16-bit mono PCM WAV with the same
    // sample-rate (typical of StubTtsAdapter), splice them by concatenating
    // raw PCM data and rewriting headers. This keeps stub mode dependency-
    // free.
    const headers = paths.map((p) => readWavHeader(p));
    const sameFormat =
      headers.every((h) => h !== null) &&
      headers.every(
        (h) =>
          h!.sampleRate === headers[0]!.sampleRate &&
          h!.numChannels === headers[0]!.numChannels &&
          h!.bitsPerSample === headers[0]!.bitsPerSample,
      );

    if (sameFormat) {
      const merged = mergeWavs(paths);
      const out = this.cfg.storage.write({
        seriesId: this.cfg.seriesId,
        kind: 'scene_audio',
        ownerId: sceneId,
        suffix: 'merged',
        data: merged,
        ext: 'wav',
      });
      return out;
    }

    // Strategy 2 — fall back to ffmpeg if installed.
    return this._ffmpegConcat(paths, sceneId);
  }

  private async _ffmpegConcat(paths: string[], sceneId: string): Promise<string> {
    const tmp = mkdtempSync(join(tmpdir(), 'tts-concat-'));
    const listFile = join(tmp, 'list.txt');
    writeFileSync(
      listFile,
      paths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'),
    );
    const out = this.cfg.storage.pathFor({
      seriesId: this.cfg.seriesId,
      kind: 'scene_audio',
      ownerId: sceneId,
      suffix: 'merged',
      ext: 'wav',
    });
    await runFfmpeg([
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listFile,
      '-c:a',
      'pcm_s16le',
      '-ac',
      '1',
      '-ar',
      '24000',
      out,
    ]);
    rmSync(tmp, { recursive: true, force: true });
    return out;
  }
}

// ---------- WAV concat helpers (no native deps) ----------------------------

interface WavHeader {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataSize: number;
}

function readWavHeader(path: string): WavHeader | null {
  if (!existsSync(path)) return null;
  const buf = readFileSync(path);
  if (buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (buf.toString('ascii', 8, 12) !== 'WAVE') return null;

  // Find 'fmt ' and 'data' chunks (chunks may not appear in fixed positions
  // with extended fmt headers).
  let offset = 12;
  let fmt: { numChannels: number; sampleRate: number; bitsPerSample: number } | null = null;
  let data: { offset: number; size: number } | null = null;

  while (offset + 8 <= buf.length) {
    const tag = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (tag === 'fmt ') {
      fmt = {
        numChannels: buf.readUInt16LE(bodyStart + 2),
        sampleRate: buf.readUInt32LE(bodyStart + 4),
        bitsPerSample: buf.readUInt16LE(bodyStart + 14),
      };
    } else if (tag === 'data') {
      data = { offset: bodyStart, size };
      break;
    }
    offset = bodyStart + size + (size % 2); // pad to even
  }

  if (!fmt || !data) return null;
  return { ...fmt, dataOffset: data.offset, dataSize: data.size };
}

function mergeWavs(paths: string[]): Buffer {
  const buffers = paths.map((p) => readFileSync(p));
  const headers = paths.map((p, i) => {
    const h = readWavHeader(p);
    if (!h) throw new Error(`mergeWavs: not a valid WAV: ${p}`);
    return { ...h, buffer: buffers[i]! };
  });

  const totalData = headers.reduce((sum, h) => sum + h.dataSize, 0);
  const headerSize = 44;
  const out = Buffer.alloc(headerSize + totalData);

  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + totalData, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); // PCM
  out.writeUInt16LE(headers[0]!.numChannels, 22);
  out.writeUInt32LE(headers[0]!.sampleRate, 24);
  out.writeUInt32LE(
    headers[0]!.sampleRate * headers[0]!.numChannels * (headers[0]!.bitsPerSample / 8),
    28,
  );
  out.writeUInt16LE(headers[0]!.numChannels * (headers[0]!.bitsPerSample / 8), 32);
  out.writeUInt16LE(headers[0]!.bitsPerSample, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(totalData, 40);

  let pos = headerSize;
  for (const h of headers) {
    h.buffer.copy(out, pos, h.dataOffset, h.dataOffset + h.dataSize);
    pos += h.dataSize;
  }
  return out;
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-500)}`));
    });
  });
}
