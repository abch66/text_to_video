// Public types for text-to-speech generation.
//
// Mirrors the shape of @textvideo/videogen so the pipeline orchestrator can
// treat both stages uniformly (provider + adapter + storage).

export type TtsProvider = 'elevenlabs' | 'stub';

export interface VoiceTraits {
  /** Free-form descriptor: 'narrator', 'male_young', 'female_old', etc. */
  archetype?: string;
  /** ISO language code: 'vi', 'en', 'ja', ... */
  language?: string;
  /** Pitch hint in semitones (-12..+12, 0 = neutral). */
  pitchOffset?: number;
  /** Speed hint (0.5..2.0, 1.0 = neutral). */
  speed?: number;
  /** Style: 'calm' | 'angry' | 'whisper' | ... */
  style?: string;
}

export interface TtsRequest {
  /** Plain text to synthesise. */
  text: string;
  /** Optional explicit voiceId from the provider. Takes precedence over traits. */
  voiceId?: string;
  /** Used to derive a voice from a character — adapters may map to library voices. */
  voiceTraits?: VoiceTraits;
  /** Hint at expected duration so stub can pad/trim silence. */
  expectedDurationSec?: number;
  /** Optional explicit seed for deterministic stub testing. */
  seed?: number;
  /** Optional account hint — passed through from the pool. */
  accountId?: string;
}

export interface TtsResult {
  /** Absolute path to the generated WAV/MP3 on disk. */
  audioPath: string;
  /** Encoded duration in seconds, measured from the file (NOT the request hint). */
  durationSec: number;
  provider: TtsProvider;
  /** Optional cost in credits/characters. */
  charactersUsed?: number;
  /** Optional voiceId echoed back. */
  voiceId?: string;
}

export interface TtsAdapter {
  readonly provider: TtsProvider;
  generate(req: TtsRequest): Promise<TtsResult>;
}
