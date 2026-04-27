import type {
  CriticAgent,
  CriticVerdict,
  ImageGenAdapter,
  ImageGenRequest,
  ImageGenResult,
  ImageKind,
} from './types.js';
import type { ImageStorage } from './image-storage.js';

/**
 * Minimal data the service needs from the memory layer to build prompts.
 * Adapter pattern thay vì import SettingRepository → tránh cycle dep và làm
 * service unit-testable mà không cần SQLite.
 */
export interface SettingContextLike {
  setting: { id: string; name: string; description: string; atmosphere: string | null; category: string | null };
  ancestors: { name: string }[];
  reference: {
    id: string;
    settingId: string;
    angle: string;
    variant: string | null;
    prompt: string | null;
  };
}

/**
 * Lightweight scene context used by renderScene. Caller resolves character
 * versions + chosen setting reference from the memory layer before invoking.
 */
export interface SceneRenderContext {
  scene: {
    id: string;
    title: string;
    summary: string;
    cameraHint: string | null;
    motionHint: string | null;
    shotType: string | null;
    narration: string | null;
  };
  setting: {
    name: string;
    atmosphere: string | null;
    /** absolute path to a chosen reference angle PNG (best-pick by caller). */
    referenceImagePath: string | null;
    angle: string | null;
    variant: string | null;
  } | null;
  characters: {
    name: string;
    role: string | null;
    appearance: string | null;
    /** absolute path to character sheet image, if any. */
    sheetImagePath: string | null;
    /** scene-level role: 'speaker' | 'present' | etc. */
    sceneRole: string | null;
  }[];
  /** 'start' = first keyframe, 'end' = last keyframe (used for motion hint). */
  kind: 'start' | 'end';
}

/** Side-effects for scene keyframe rendering. */
export interface SceneKeyframeSink {
  setStatus(sceneId: string, status: 'pending' | 'queued' | 'generating' | 'rendering' | 'ready' | 'failed', errorMessage?: string | null): void;
  setKeyframe(sceneId: string, kind: 'start' | 'end', imagePath: string): void;
  setCritic?(sceneId: string, verdict: { score: number; passed: boolean; issues: string[] }): void;
  incrementRegenAttempts?(sceneId: string): void;
}

/**
 * Side-effects the service writes back: status transitions + final imagePath.
 * Caller (apps/desktop) wires this to SettingRepository.
 */
export interface SettingRefSink {
  setStatus(refId: string, status: 'pending' | 'generating' | 'ready' | 'failed'): void;
  setImage(refId: string, imagePath: string, seed?: number): void;
}

export interface KeyframeServiceConfig {
  adapter: ImageGenAdapter;
  storage: ImageStorage;
  sink: SettingRefSink;
  /** Optional sink for scene keyframes. Required by renderScene. */
  sceneSink?: SceneKeyframeSink;
  /** Optional critic. Nếu set, sẽ chấm sau render và retry tối đa N lần. */
  critic?: CriticAgent;
  /** Số lần retry khi critic fail. Mặc định 1. Min 0. */
  maxRetries?: number;
  /** Series id, dùng cho ImageStorage layout. */
  seriesId: string;
}

export interface RenderSettingAngleResult {
  refId: string;
  imagePath: string;
  prompt: string;
  seed?: number;
  attempts: number;
  critic?: CriticVerdict;
}

export interface RenderSettingAngleError {
  refId: string;
  error: string;
}

/**
 * Render 1 reference angle (1 row trong setting_references) bằng adapter,
 * cập nhật trạng thái qua sink. Cũng chấm bằng critic nếu được cấu hình.
 *
 * Tách hẳn khỏi storage layer (SQL) để dễ test và swap adapter.
 */
export class KeyframeService {
  constructor(private readonly cfg: KeyframeServiceConfig) {}

  async renderSettingAngle(ctx: SettingContextLike): Promise<RenderSettingAngleResult | RenderSettingAngleError> {
    const { sink, adapter, critic, maxRetries = 1 } = this.cfg;
    const { reference: ref } = ctx;

    sink.setStatus(ref.id, 'generating');

    let attempts = 0;
    let lastResult: ImageGenResult | null = null;
    let lastVerdict: CriticVerdict | undefined;
    let prompt = buildSettingAnglePrompt(ctx);

    try {
      while (attempts <= maxRetries) {
        attempts += 1;
        const req: ImageGenRequest = {
          prompt,
          aspectRatio: '16:9',
          seed: ref.id ? hashSeed(`${ref.id}:${attempts}`) : undefined,
        };
        const result = await adapter.generateImage(req);
        lastResult = result;

        if (!critic) {
          break;
        }

        const verdict = await critic.evaluate({
          imagePath: result.imagePath,
          prompt: result.prompt,
          expectation: ctx.setting.atmosphere ?? undefined,
          kind: 'setting_reference',
        });
        lastVerdict = verdict;

        if (verdict.passed || attempts > maxRetries) {
          break;
        }

        prompt = refinePrompt(prompt, verdict);
      }
    } catch (err) {
      sink.setStatus(ref.id, 'failed');
      return { refId: ref.id, error: err instanceof Error ? err.message : String(err) };
    }

    if (!lastResult) {
      sink.setStatus(ref.id, 'failed');
      return { refId: ref.id, error: 'No image returned by adapter' };
    }

    sink.setImage(ref.id, lastResult.imagePath, lastResult.seed);
    return {
      refId: ref.id,
      imagePath: lastResult.imagePath,
      prompt: lastResult.prompt,
      seed: lastResult.seed,
      attempts,
      critic: lastVerdict,
    };
  }

  /**
   * Render keyframe (start hoặc end) cho 1 scene. Caller chuẩn bị `SceneRenderContext`
   * với character versions đã resolve theo chapter.activeVersionId và best-pick
   * setting reference theo cameraHint.
   */
  async renderScene(ctx: SceneRenderContext): Promise<RenderSceneResult | RenderSceneError> {
    const { adapter, critic, maxRetries = 1, sceneSink } = this.cfg;
    if (!sceneSink) {
      throw new Error('renderScene requires sceneSink in KeyframeServiceConfig');
    }
    const { scene, kind } = ctx;

    sceneSink.setStatus(scene.id, 'generating');

    let attempts = 0;
    let lastResult: ImageGenResult | null = null;
    let lastVerdict: CriticVerdict | undefined;
    let prompt = buildScenePrompt(ctx);

    try {
      while (attempts <= maxRetries) {
        attempts += 1;
        const referenceImagePaths: string[] = [];
        if (ctx.setting?.referenceImagePath) referenceImagePaths.push(ctx.setting.referenceImagePath);
        for (const c of ctx.characters) {
          if (c.sheetImagePath) referenceImagePaths.push(c.sheetImagePath);
        }

        const req: ImageGenRequest = {
          prompt,
          aspectRatio: '16:9',
          seed: hashSeed(`${scene.id}:${kind}:${attempts}`),
          referenceImagePaths: referenceImagePaths.length ? referenceImagePaths : undefined,
        };
        const result = await adapter.generateImage(req);
        lastResult = result;

        if (!critic) break;

        const verdict = await critic.evaluate({
          imagePath: result.imagePath,
          prompt: result.prompt,
          expectation: scene.cameraHint ?? scene.shotType ?? undefined,
          kind: kind === 'start' ? 'scene_keyframe_start' : 'scene_keyframe_end',
        });
        lastVerdict = verdict;
        if (verdict.passed || attempts > maxRetries) break;

        sceneSink.incrementRegenAttempts?.(scene.id);
        prompt = refinePrompt(prompt, verdict);
      }
    } catch (err) {
      sceneSink.setStatus(scene.id, 'failed', err instanceof Error ? err.message : String(err));
      return { sceneId: scene.id, kind, error: err instanceof Error ? err.message : String(err) };
    }

    if (!lastResult) {
      sceneSink.setStatus(scene.id, 'failed', 'No image returned by adapter');
      return { sceneId: scene.id, kind, error: 'No image returned by adapter' };
    }

    sceneSink.setKeyframe(scene.id, kind, lastResult.imagePath);
    if (lastVerdict && sceneSink.setCritic) {
      sceneSink.setCritic(scene.id, {
        score: lastVerdict.score,
        passed: lastVerdict.passed,
        issues: lastVerdict.issues,
      });
    }
    sceneSink.setStatus(scene.id, 'ready');
    return {
      sceneId: scene.id,
      kind,
      imagePath: lastResult.imagePath,
      prompt: lastResult.prompt,
      seed: lastResult.seed,
      attempts,
      critic: lastVerdict,
    };
  }
}

export interface RenderSceneResult {
  sceneId: string;
  kind: 'start' | 'end';
  imagePath: string;
  prompt: string;
  seed?: number;
  attempts: number;
  critic?: CriticVerdict;
}

export interface RenderSceneError {
  sceneId: string;
  kind: 'start' | 'end';
  error: string;
}

// ─── Prompt construction ─────────────────────────────────────────────────────

const ANGLE_HINTS: Record<string, string> = {
  wide: 'Wide-establishing shot, full landscape view, no people in the foreground.',
  gate: 'Looking at the main entrance / gate, frontal composition, eye-level camera.',
  main_hall: 'Inside the main hall, deep perspective toward throne / altar, medium-wide.',
  courtyard: 'Open courtyard, top-down 3/4 angle, architectural detail visible.',
  night: 'Night-time atmosphere, lantern / moonlight, cool color palette.',
  rooftop: 'Rooftop POV, looking outward, partial sky, dynamic perspective.',
};

const VARIANT_HINTS: Record<string, string> = {
  rain: 'Heavy rain, wet stone, reflective puddles, overcast.',
  snow: 'Snow-covered, breath-mist, monochrome cool palette.',
  blood_soaked: 'Aftermath of battle, scattered weapons, dark red staining ground.',
  fire: 'Fire and embers, smoke, warm orange/red glow.',
  sunset: 'Golden hour, long shadows, warm light.',
  sunrise: 'Dawn light, mist, cool-to-warm gradient sky.',
  fog: 'Dense fog, low visibility, muted colors.',
  sandstorm: 'Sandstorm, dust haze, harsh particulate light.',
  aurora: 'Aurora overhead, deep sky, surreal lighting.',
  eclipse: 'Solar eclipse, dim corona light, eerie shadow.',
};

const SHOT_TYPE_HINTS: Record<string, string> = {
  wide: 'Wide shot, full-body framing, environment context dominant.',
  medium: 'Medium shot, waist-up framing, balanced subject and environment.',
  close_up: 'Close-up, head-and-shoulders framing, emotional emphasis.',
  extreme_close_up: 'Extreme close-up, eyes / face detail, intense emotion.',
};

function buildScenePrompt(ctx: SceneRenderContext): string {
  const { scene, setting, characters, kind } = ctx;
  const shotHint = scene.shotType ? SHOT_TYPE_HINTS[scene.shotType] ?? `Shot type: ${scene.shotType}.` : '';

  const charLines = characters.length
    ? characters
        .map(
          (c) =>
            `- ${c.name}${c.sceneRole ? ` (${c.sceneRole})` : ''}${c.role ? ` [${c.role}]` : ''}${
              c.appearance ? `: ${c.appearance}` : ''
            }`,
        )
        .join('\n')
    : 'No characters in focus.';

  const settingLine = setting
    ? `Setting: ${setting.name}${setting.angle ? ` (angle: ${setting.angle})` : ''}${
        setting.variant ? ` [${setting.variant}]` : ''
      }${setting.atmosphere ? `, atmosphere: ${setting.atmosphere}` : ''}.`
    : '';

  const lines = [
    `Cinematic ${kind === 'end' ? 'closing' : 'opening'} keyframe for scene "${scene.title}".`,
    scene.summary ? `Action: ${scene.summary}` : '',
    settingLine,
    `Characters in scene:\n${charLines}`,
    scene.cameraHint ? `Camera: ${scene.cameraHint}.` : '',
    scene.motionHint
      ? `Motion (${kind === 'end' ? 'end of motion' : 'start of motion'}): ${scene.motionHint}.`
      : '',
    shotHint,
    'Photorealistic, no text overlays, no watermarks, consistent character versions and setting.',
  ];
  return lines.filter((l) => l).join('\n');
}

function buildSettingAnglePrompt(ctx: SettingContextLike): string {
  const { setting, ancestors, reference: ref } = ctx;
  const lineage = [...ancestors.map((a) => a.name), setting.name].join(' › ');
  const angleHint = ANGLE_HINTS[ref.angle] ?? `Camera angle: ${ref.angle}.`;
  const variantHint = ref.variant && VARIANT_HINTS[ref.variant] ? VARIANT_HINTS[ref.variant] : null;

  const lines = [
    `Reference background plate of "${setting.name}" (${lineage}).`,
    setting.description ? `Description: ${setting.description}` : '',
    setting.atmosphere ? `Atmosphere: ${setting.atmosphere}.` : '',
    setting.category ? `Type: ${setting.category}.` : '',
    angleHint,
    variantHint ?? '',
    'Cinematic, photorealistic, no on-screen text, no watermark, no people in focus.',
    ref.prompt ? `\nUser hint: ${ref.prompt}` : '',
  ];
  return lines.filter((l) => l).join('\n');
}

function refinePrompt(prev: string, verdict: CriticVerdict): string {
  const issues = verdict.issues.length ? `\nFix these issues: ${verdict.issues.join('; ')}.` : '';
  const sugg = verdict.suggestion ? `\nApply: ${verdict.suggestion}.` : '';
  return prev + issues + sugg;
}

function hashSeed(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h = (h ^ s.charCodeAt(i)) >>> 0;
    h = (h * 16777619) >>> 0;
  }
  return h >>> 0;
}

// Re-export image kind for callers
export type { ImageKind };
