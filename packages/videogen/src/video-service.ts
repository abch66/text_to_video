// VideoService: orchestrates per-scene video rendering.
//
// Responsibilities:
// - Build motion-aware prompts from a scene context (start frame + end frame
//   + camera/motion hints + duration).
// - Pick an account from the pool for the chosen provider.
// - Persist status transitions (queued → rendering → ready/failed) and
//   videoPath through SceneVideoSink.
// - Record usage (cost, duration) on success/failure.
//
// Adapter pattern (Sink + AdapterFactory) keeps this unit-testable without
// SQLite or Electron.

import type {
  VideoGenAdapter,
  VideoGenRequest,
  VideoGenResult,
  VideoProvider,
} from './types.js';

export interface SceneVideoContext {
  scene: {
    id: string;
    title: string;
    summary: string;
    cameraHint: string | null;
    motionHint: string | null;
    shotType: string | null;
    durationHintSec: number;
    settingName: string | null;
    settingAtmosphere: string | null;
  };
  /** Absolute path to the start keyframe (already rendered by KeyframeService). */
  startFramePath: string;
  /** Absolute path to the end keyframe, if available. */
  endFramePath?: string | null;
  /** Names of characters in the scene (used for prompt context). */
  characters: { name: string; sceneRole: string | null }[];
}

export type VideoStatus = 'pending' | 'queued' | 'rendering' | 'ready' | 'failed';

export interface SceneVideoSink {
  setStatus(sceneId: string, status: VideoStatus, errorMessage?: string | null): void;
  setVideo(sceneId: string, videoPath: string, meta?: { seed?: number; provider?: VideoProvider }): void;
}

export interface VideoAccountPoolLike {
  pickAndRecord(
    provider: VideoProvider,
    opts: {
      operation: 'video_gen';
      itemId?: string;
      cost?: number;
      durationMs?: number;
      minCredits?: number;
    },
  ): { ok: true; account: { id: string; creditBalance: number } } | { ok: false; reason: string };
}

export interface AdapterFactoryArgs {
  provider: VideoProvider;
  accountId: string | null;
  ownerId: string;
  seriesId: string;
}

export interface VideoServiceConfig {
  /** Build/return a VideoGenAdapter ready to write into VideoStorage. */
  adapterFactory: (args: AdapterFactoryArgs) => VideoGenAdapter;
  sink: SceneVideoSink;
  /** AccountPool wrapper. Optional — when absent, service skips pool lookup
   *  and treats accountId=null. Useful for tests + stub mode. */
  pool?: VideoAccountPoolLike;
  seriesId: string;
  /** Default provider when caller doesn't override (e.g. 'kling'). */
  defaultProvider: VideoProvider;
  /** Per-call estimated cost (used as `minCredits` floor + recorded cost). */
  estimatedCostPerCall?: number;
}

export interface RenderSceneVideoOptions {
  /** Override provider — useful for per-scene override (scenes_v2.video_provider_override). */
  provider?: VideoProvider;
  /** Override duration. Falls back to scene.durationHintSec. */
  durationSec?: number;
  /** Pin to a specific account. */
  preferAccountId?: string;
}

export interface RenderSceneVideoResult {
  sceneId: string;
  videoPath: string;
  prompt: string;
  provider: VideoProvider;
  durationSec: number;
  seed?: number;
  creditsUsed?: number;
  accountId: string | null;
}

export interface RenderSceneVideoError {
  sceneId: string;
  error: string;
  /** Surfaced when AccountPool refused the pick. */
  poolReason?: string;
}

export class VideoService {
  constructor(private readonly cfg: VideoServiceConfig) {}

  async renderSceneVideo(
    ctx: SceneVideoContext,
    opts: RenderSceneVideoOptions = {},
  ): Promise<RenderSceneVideoResult | RenderSceneVideoError> {
    const { adapterFactory, sink, pool, seriesId, defaultProvider, estimatedCostPerCall = 5 } =
      this.cfg;

    const provider: VideoProvider = opts.provider ?? defaultProvider;
    const durationSec = Math.max(1, Math.round(opts.durationSec ?? ctx.scene.durationHintSec ?? 5));

    sink.setStatus(ctx.scene.id, 'queued');

    // Pick an account if a pool is provided.
    let accountId: string | null = null;
    if (pool) {
      const picked = pool.pickAndRecord(provider, {
        operation: 'video_gen',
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

    sink.setStatus(ctx.scene.id, 'rendering');
    const adapter = adapterFactory({ provider, accountId, ownerId: ctx.scene.id, seriesId });
    const prompt = buildSceneVideoPrompt(ctx, durationSec);
    const req: VideoGenRequest = {
      prompt,
      startFramePath: ctx.startFramePath,
      endFramePath: ctx.endFramePath ?? undefined,
      durationSec,
      aspectRatio: '16:9',
      accountId: accountId ?? undefined,
    };

    let result: VideoGenResult;
    try {
      result = await adapter.generateVideo(req);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sink.setStatus(ctx.scene.id, 'failed', msg);
      return { sceneId: ctx.scene.id, error: msg };
    }

    sink.setVideo(ctx.scene.id, result.videoPath, { seed: result.seed, provider });
    sink.setStatus(ctx.scene.id, 'ready');
    return {
      sceneId: ctx.scene.id,
      videoPath: result.videoPath,
      prompt: result.prompt,
      provider,
      durationSec,
      seed: result.seed,
      creditsUsed: result.creditsUsed,
      accountId,
    };
  }
}

const SHOT_HINT: Record<string, string> = {
  wide: 'wide framing, environment dominant',
  medium: 'medium framing, waist-up',
  close_up: 'close-up framing, head and shoulders',
  extreme_close_up: 'extreme close-up, face/eyes detail',
};

export function buildSceneVideoPrompt(ctx: SceneVideoContext, durationSec: number): string {
  const { scene, characters } = ctx;
  const charList = characters.length
    ? characters
        .map((c) => `${c.name}${c.sceneRole ? ` (${c.sceneRole})` : ''}`)
        .join(', ')
    : 'no characters in focus';
  const settingLine = scene.settingName
    ? `Setting: ${scene.settingName}${
        scene.settingAtmosphere ? `, atmosphere: ${scene.settingAtmosphere}` : ''
      }.`
    : '';
  const shot = scene.shotType ? SHOT_HINT[scene.shotType] ?? scene.shotType : null;

  const lines = [
    `Cinematic video clip, ~${durationSec}s, smooth motion between provided keyframes.`,
    `Scene: ${scene.title}.`,
    scene.summary ? `Action: ${scene.summary}` : '',
    settingLine,
    `Characters: ${charList}.`,
    scene.cameraHint ? `Camera: ${scene.cameraHint}.` : '',
    scene.motionHint ? `Motion: ${scene.motionHint}.` : '',
    shot ? `Shot: ${shot}.` : '',
    'Photorealistic, no text overlays, no watermarks, consistent character versions.',
  ];
  return lines.filter((l) => l).join('\n');
}
