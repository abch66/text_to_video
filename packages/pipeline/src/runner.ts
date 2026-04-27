// PipelineRunner — orchestrates the full text-to-video pipeline for one
// chapter. Each downstream stage is injected as an async function so the
// runner stays free of direct dependencies on Electron / Drizzle / Playwright
// and can be unit-tested with stubs.
//
// Stage order per scene: keyframes (start + end) → video → audio → lipsync.
// After every scene reaches at least 'video' + 'audio', composeFinal merges
// them all into a single MP4.
//
// The runner is best-effort: a scene that fails one stage is skipped from
// the final compose but does not abort the run.

import { composeFinal, type CompositorScene } from '@textvideo/compositor';
import type {
  PipelineProgressEvent,
  PipelineResult,
  PipelineSceneState,
  PipelineStage,
} from './types.js';

export interface PipelineSceneInput {
  sceneId: string;
  orderIndex: number;
  title: string;
  durationHintSec: number;
  visualMode: '2d' | '3d' | 'live_action';
  keyframeStartPath: string | null;
  keyframeEndPath: string | null;
  videoPath: string | null;
  audioPath: string | null;
  finalScenePath: string | null;
}

export interface KeyframeStageFn {
  (scene: PipelineSceneInput, kind: 'start' | 'end'): Promise<{ path: string }>;
}

export interface VideoStageFn {
  (scene: PipelineSceneInput): Promise<{ path: string }>;
}

export interface AudioStageFn {
  (scene: PipelineSceneInput): Promise<{ path: string; durationSec: number }>;
}

export interface LipsyncStageFn {
  (scene: PipelineSceneInput, ctx: { videoPath: string; audioPath: string }): Promise<{
    path: string;
    bypassed: boolean;
  }>;
}

export interface ComposeStageFn {
  (
    scenes: CompositorScene[],
    outputPath: string,
    onProgress: (info: { outTimeSec: number | null; raw: string }) => void,
  ): Promise<{ outputPath: string }>;
}

export interface PipelineHooks {
  onEvent?: (e: PipelineProgressEvent) => void;
  onSceneState?: (state: PipelineSceneState) => void;
}

export interface PipelineConfig {
  /** Output MP4 path (the final compose target). */
  outputPath: string;
  /** Scenes to render (already loaded from SceneRepository or similar). */
  scenes: PipelineSceneInput[];
  /** Force regenerate every stage even if path already populated. */
  forceRegenerate?: boolean;
  /** Concurrency cap for keyframes/video/audio stages. Default 2. */
  perSceneConcurrency?: number;
  keyframe: KeyframeStageFn;
  video: VideoStageFn;
  audio: AudioStageFn;
  lipsync: LipsyncStageFn;
  compose: ComposeStageFn;
  hooks?: PipelineHooks;
}

const ALL_STAGES: PipelineStage[] = ['keyframes', 'video', 'audio', 'lipsync', 'compose'];

function newState(sc: PipelineSceneInput): PipelineSceneState {
  const stages: Record<PipelineStage, PipelineSceneState['stages'][PipelineStage]> = {
    keyframes: 'pending',
    video: 'pending',
    audio: 'pending',
    lipsync: 'pending',
    compose: 'pending',
  };
  return {
    sceneId: sc.sceneId,
    orderIndex: sc.orderIndex,
    title: sc.title,
    durationHintSec: sc.durationHintSec,
    visualMode: sc.visualMode,
    keyframeStartPath: sc.keyframeStartPath,
    keyframeEndPath: sc.keyframeEndPath,
    videoPath: sc.videoPath,
    audioPath: sc.audioPath,
    finalScenePath: sc.finalScenePath,
    stages,
    errors: [],
  };
}

export class PipelineRunner {
  constructor(private readonly cfg: PipelineConfig) {}

  async run(): Promise<PipelineResult> {
    const { scenes, hooks, outputPath } = this.cfg;
    const states = scenes
      .map(newState)
      .sort((a, b) => a.orderIndex - b.orderIndex);

    this._emit({ type: 'pipeline_start' });

    // Run scenes serially per stage, but in parallel across scenes is left
    // to the consumer of the IPC layer (each scene calls the injected fns
    // which already use account pool; we keep one-at-a-time here for
    // deterministic logs and to avoid hammering scrapers).
    for (const s of states) {
      await this._runScene(s);
      hooks?.onSceneState?.(s);
    }

    // Compose every scene that survived to a final video path. Lipsync may
    // have failed but we recover by falling back to videoPath; that fallback
    // is still safe to include in the compose. We DO drop scenes whose
    // earlier stages (keyframes/video/audio) failed because no usable artefact
    // exists.
    const composeInputs: CompositorScene[] = states
      .filter(
        (s) =>
          s.stages.video !== 'failed' &&
          s.stages.audio !== 'failed' &&
          s.finalScenePath &&
          s.audioPath,
      )
      .map((s) => ({
        id: s.sceneId,
        videoPath: s.finalScenePath!,
        audioPath: s.audioPath!,
        durationSec: s.durationHintSec,
      }));

    if (composeInputs.length === 0) {
      this._emit({
        type: 'pipeline_failed',
        message: 'no scenes survived stages — nothing to compose',
      });
      return {
        outputPath,
        scenesRendered: 0,
        scenesFailed: states.filter((s) => s.errors.length > 0).length,
        totalDurationSecHint: 0,
      };
    }

    try {
      this._emit({ type: 'scene_stage_start', stage: 'compose' });
      await this.cfg.compose(composeInputs, outputPath, (info) =>
        this._emit({
          type: 'compose_progress',
          stage: 'compose',
          progress: null as unknown as number, // filled by IPC layer if it knows total
          message: info.raw,
        }),
      );
      for (const s of states) {
        if (s.finalScenePath) s.stages.compose = 'done';
      }
      this._emit({ type: 'scene_stage_done', stage: 'compose', outputPath });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      for (const s of states) s.stages.compose = 'failed';
      this._emit({ type: 'pipeline_failed', stage: 'compose', message: msg });
      throw err;
    }

    const result: PipelineResult = {
      outputPath,
      scenesRendered: composeInputs.length,
      scenesFailed: states.filter((s) => s.errors.length > 0).length,
      totalDurationSecHint: composeInputs.reduce((sum, c) => sum + (c.durationSec ?? 0), 0),
    };

    this._emit({ type: 'pipeline_done', outputPath });
    return result;
  }

  private async _runScene(s: PipelineSceneState): Promise<void> {
    const force = !!this.cfg.forceRegenerate;
    const sceneInput: PipelineSceneInput = this.cfg.scenes.find((sc) => sc.sceneId === s.sceneId)!;

    // 1. Keyframes (start + end)
    if (force || !s.keyframeStartPath || !s.keyframeEndPath) {
      this._emitStage(s, 'keyframes', 'running');
      try {
        if (force || !s.keyframeStartPath) {
          const start = await this.cfg.keyframe(sceneInput, 'start');
          s.keyframeStartPath = start.path;
        }
        if (force || !s.keyframeEndPath) {
          const end = await this.cfg.keyframe(sceneInput, 'end');
          s.keyframeEndPath = end.path;
        }
        s.stages.keyframes = 'done';
        this._emit({ type: 'scene_stage_done', sceneId: s.sceneId, stage: 'keyframes' });
      } catch (err) {
        this._fail(s, 'keyframes', err);
        return;
      }
    } else {
      s.stages.keyframes = 'skipped';
      this._emit({ type: 'scene_stage_skipped', sceneId: s.sceneId, stage: 'keyframes' });
    }

    // Update sceneInput so downstream fns see fresh paths.
    sceneInput.keyframeStartPath = s.keyframeStartPath ?? null;
    sceneInput.keyframeEndPath = s.keyframeEndPath ?? null;

    // 2. Video
    if (force || !s.videoPath) {
      this._emitStage(s, 'video', 'running');
      try {
        const v = await this.cfg.video(sceneInput);
        s.videoPath = v.path;
        s.stages.video = 'done';
        this._emit({ type: 'scene_stage_done', sceneId: s.sceneId, stage: 'video' });
      } catch (err) {
        this._fail(s, 'video', err);
        return;
      }
    } else {
      s.stages.video = 'skipped';
      this._emit({ type: 'scene_stage_skipped', sceneId: s.sceneId, stage: 'video' });
    }
    sceneInput.videoPath = s.videoPath ?? null;

    // 3. Audio (parallel-safe with video in principle but we keep serial for
    //    log clarity; account pool is the real concurrency limiter)
    if (force || !s.audioPath) {
      this._emitStage(s, 'audio', 'running');
      try {
        const a = await this.cfg.audio(sceneInput);
        s.audioPath = a.path;
        s.stages.audio = 'done';
        this._emit({ type: 'scene_stage_done', sceneId: s.sceneId, stage: 'audio' });
      } catch (err) {
        this._fail(s, 'audio', err);
        return;
      }
    } else {
      s.stages.audio = 'skipped';
      this._emit({ type: 'scene_stage_skipped', sceneId: s.sceneId, stage: 'audio' });
    }
    sceneInput.audioPath = s.audioPath ?? null;

    // 4. Lipsync (only when visualMode === 'live_action')
    if (force || !s.finalScenePath) {
      this._emitStage(s, 'lipsync', 'running');
      try {
        const out = await this.cfg.lipsync(sceneInput, {
          videoPath: s.videoPath!,
          audioPath: s.audioPath!,
        });
        s.finalScenePath = out.path;
        s.stages.lipsync = out.bypassed ? 'skipped' : 'done';
        this._emit({
          type: out.bypassed ? 'scene_stage_skipped' : 'scene_stage_done',
          sceneId: s.sceneId,
          stage: 'lipsync',
        });
      } catch (err) {
        this._fail(s, 'lipsync', err);
        // For lipsync failure, fall back to the source video path so the
        // scene still appears in the final compose.
        s.finalScenePath = s.videoPath ?? null;
      }
    } else {
      s.stages.lipsync = 'skipped';
      this._emit({ type: 'scene_stage_skipped', sceneId: s.sceneId, stage: 'lipsync' });
    }
  }

  private _emitStage(s: PipelineSceneState, stage: PipelineStage, status: 'running'): void {
    s.stages[stage] = status;
    this._emit({ type: 'scene_stage_start', sceneId: s.sceneId, stage });
  }

  private _fail(s: PipelineSceneState, stage: PipelineStage, err: unknown): void {
    const msg = err instanceof Error ? err.message : String(err);
    s.stages[stage] = 'failed';
    s.errors.push({ stage, message: msg });
    this._emit({ type: 'scene_stage_failed', sceneId: s.sceneId, stage, message: msg });
  }

  private _emit(e: PipelineProgressEvent): void {
    this.cfg.hooks?.onEvent?.(e);
  }
}

export const PIPELINE_STAGES = ALL_STAGES;
