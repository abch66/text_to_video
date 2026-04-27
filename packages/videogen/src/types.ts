// Public types for video generation. Mirrors the shape of @textvideo/imagegen
// so that pipeline orchestration can treat both the same way (provider + adapter).

export type VideoProvider = 'kling' | 'veo3' | 'stub';

export interface VideoGenRequest {
  /** Free-form prompt describing motion and intent. */
  prompt: string;
  /** Path to first-frame keyframe PNG (start of motion). Required. */
  startFramePath: string;
  /** Path to last-frame keyframe PNG (end of motion). Optional — providers
   *  that support only single-frame conditioning can ignore. */
  endFramePath?: string;
  /** Aspect ratio. Default 16:9. Mappable to provider preset. */
  aspectRatio?: '16:9' | '9:16' | '1:1';
  /** Duration in seconds. Most providers cap at 5–10s. */
  durationSec: number;
  /** Optional motion strength hint (0..1). */
  motionStrength?: number;
  /** Optional explicit seed for deterministic stub testing. */
  seed?: number;
  /** Optional account hint — VideoService passes the AccountPool pick here. */
  accountId?: string;
}

export interface VideoGenResult {
  /** Absolute path to the generated MP4 on disk. */
  videoPath: string;
  prompt: string;
  provider: VideoProvider;
  durationSec: number;
  /** Optional cost in credits (provider-specific). */
  creditsUsed?: number;
  /** Optional seed echoed back from the provider. */
  seed?: number;
  /** Optional thumbnail path (provider may return one). */
  thumbnailPath?: string;
}

export interface VideoGenAdapter {
  readonly provider: VideoProvider;
  generateVideo(req: VideoGenRequest): Promise<VideoGenResult>;
}
