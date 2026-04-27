// Stub TTS adapter — generates a valid WAV (silence or low sine) that matches
// the requested duration. Used as default until the real ElevenLabs scraper
// (M-future) is wired up. Lets the entire pipeline run end-to-end (analyze →
// keyframes → video → audio → compose) without external dependencies.

import { randomUUID } from 'node:crypto';
import { AudioStorage } from './audio-storage.js';
import type { TtsAdapter, TtsRequest, TtsResult, TtsProvider } from './types.js';
import { buildWav, estimateSpeechDurationSec } from './wav.js';

export interface StubTtsAdapterOptions {
  seriesId: string;
  ownerId: string;
  /** 'silence' (default) or 'sine' to make the audio audible during smoke tests. */
  signal?: 'silence' | 'sine';
  /** Sample rate Hz (default 24000). */
  sampleRate?: number;
  kind?: 'scene_audio' | 'dialogue' | 'narration';
  /** Optional suffix on filename (e.g. dialogue index). */
  suffix?: string;
}

export class StubTtsAdapter implements TtsAdapter {
  readonly provider: TtsProvider = 'stub';

  constructor(
    private readonly storage: AudioStorage,
    private readonly opts: StubTtsAdapterOptions,
  ) {}

  async generate(req: TtsRequest): Promise<TtsResult> {
    const duration = req.expectedDurationSec ?? estimateSpeechDurationSec(req.text);
    const wav = buildWav({
      sampleRate: this.opts.sampleRate ?? 24000,
      durationSec: duration,
      signal: this.opts.signal ?? 'silence',
    });
    const audioPath = this.storage.write({
      seriesId: this.opts.seriesId,
      kind: this.opts.kind ?? 'scene_audio',
      ownerId: this.opts.ownerId,
      suffix: this.opts.suffix ?? randomUUID().slice(0, 6),
      data: wav,
      ext: 'wav',
    });
    return {
      audioPath,
      durationSec: duration,
      provider: this.provider,
      charactersUsed: req.text.length,
      voiceId: req.voiceId ?? 'stub_default',
    };
  }
}
