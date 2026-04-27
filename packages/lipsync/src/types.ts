// Public types for the lipsync stage.
//
// Lipsync is gated by visualMode (only 'live_action' is enabled by default,
// see @textvideo/core/visual-mode). For 2d / 3d the runner returns a
// pass-through result so the orchestrator can treat the stage uniformly.

export type LipsyncProvider = 'latentsync' | 'wav2lip' | 'passthrough';

export interface LipsyncRequest {
  /** Source video path (no lipsync yet). */
  videoPath: string;
  /** Audio track (WAV/MP3) to align mouth movement to. */
  audioPath: string;
  /** Where to write the result. If omitted, a sibling path is used. */
  outputPath?: string;
  /** Optional Python venv root (overrides auto-detect). */
  venvDir?: string;
  /** Optional model checkpoint override. */
  checkpointPath?: string;
}

export interface LipsyncResult {
  videoPath: string;
  provider: LipsyncProvider;
  /** True when source video was returned unchanged (e.g. visualMode=2d). */
  bypassed: boolean;
  reason?: string;
}

export interface LipsyncAdapter {
  readonly provider: LipsyncProvider;
  process(req: LipsyncRequest): Promise<LipsyncResult>;
}
