// Public types for the final compositor stage.

export interface CompositorScene {
  /** Stable identifier (used in fades + log lines). */
  id: string;
  videoPath: string;
  /** Optional audio override; when omitted the videoPath's embedded track is used. */
  audioPath?: string;
  /** Optional duration hint (sec). When provided we pad/trim audio to match. */
  durationSec?: number;
}

export type AspectRatio = '16:9' | '9:16' | '1:1';

export interface CompositorOptions {
  /** Output MP4 path. */
  outputPath: string;
  /** Aspect ratio of the final render. Defaults to 16:9. */
  aspectRatio?: AspectRatio;
  /** Target width in px (height computed from aspect). Default 1280. */
  width?: number;
  /** Target frame-rate. Default 24. */
  fps?: number;
  /** Crossfade between adjacent scenes (sec). 0 disables. */
  crossfadeSec?: number;
  /** Optional intro / outro clips. Concatenated as-is, no crossfade. */
  introPath?: string;
  outroPath?: string;
  /** Optional progress callback. */
  onProgress?: (info: { outTimeSec: number | null; raw: string }) => void;
  /** Override binary (test seam). */
  ffmpegPath?: string;
  /** Timeout for the whole compose. Default 30 min. */
  timeoutMs?: number;
}

export interface CompositorResult {
  outputPath: string;
  scenesUsed: number;
  totalDurationSecHint: number;
}
