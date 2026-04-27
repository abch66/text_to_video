import { existsSync, statSync } from 'node:fs';
import type {
  VideoGenAdapter,
  VideoGenRequest,
  VideoGenResult,
  VideoProvider,
} from './types.js';
import { VideoStorage } from './video-storage.js';
import { buildStubMp4, seedFromString } from './stub-mp4.js';

export interface KlingStubAdapterOptions {
  /** Override provider tag — useful for tests pretending to be e.g. 'veo3'. */
  provider?: VideoProvider;
  /** Override file owner id (defaults to req.seed-derived). */
  ownerId: string;
  seriesId: string;
  /** Optional fixed credit cost per call. Defaults to 5. */
  creditsPerCall?: number;
}

/**
 * Deterministic stub for Kling. Writes a minimal ISOBMFF (.mp4) container
 * to disk derived from the request's seed (or hash of prompt+frames). The
 * file is **not** playable, but exists with non-zero size and is unique
 * per seed — sufficient for wiring + retry/idempotency tests.
 *
 * Real Kling integration drives the web UI via Playwright (M7.4+).
 */
export class KlingStubAdapter implements VideoGenAdapter {
  readonly provider: VideoProvider;
  constructor(
    private readonly storage: VideoStorage,
    private readonly opts: KlingStubAdapterOptions,
  ) {
    this.provider = opts.provider ?? 'kling';
  }

  async generateVideo(req: VideoGenRequest): Promise<VideoGenResult> {
    if (!existsSync(req.startFramePath)) {
      throw new Error(`startFramePath not found: ${req.startFramePath}`);
    }
    if (req.endFramePath && !existsSync(req.endFramePath)) {
      throw new Error(`endFramePath not found: ${req.endFramePath}`);
    }
    const seed =
      req.seed ??
      seedFromString(
        `${this.provider}:${req.prompt}:${req.startFramePath}:${req.endFramePath ?? ''}:${req.durationSec}`,
      );
    const data = buildStubMp4(seed, 1024);
    const videoPath = this.storage.write({
      seriesId: this.opts.seriesId,
      kind: 'scene_video',
      ownerId: this.opts.ownerId,
      data,
    });
    // Sanity: ensure file is non-empty after write.
    if (statSync(videoPath).size === 0) {
      throw new Error(`stub mp4 wrote 0 bytes: ${videoPath}`);
    }
    return {
      videoPath,
      prompt: req.prompt,
      provider: this.provider,
      durationSec: req.durationSec,
      creditsUsed: this.opts.creditsPerCall ?? 5,
      seed,
    };
  }
}

/** Veo3 stub — same algorithm, different provider tag + default cost. */
export class Veo3StubAdapter extends KlingStubAdapter {
  constructor(storage: VideoStorage, opts: Omit<KlingStubAdapterOptions, 'provider' | 'creditsPerCall'> & { creditsPerCall?: number }) {
    super(storage, { ...opts, provider: 'veo3', creditsPerCall: opts.creditsPerCall ?? 10 });
  }
}
