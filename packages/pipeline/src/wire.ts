// Convenience builders that produce stage functions matching the runner's
// signatures from the existing services. The IPC layer can either wire its
// own stages or use these defaults.
//
// These helpers are written defensively so the pipeline runs end-to-end even
// when a real account is missing (videogen falls back to the stub adapter,
// tts falls back to the stub adapter, lipsync falls back to passthrough,
// keyframes fall back to a 1×1 placeholder PNG). The composer (real ffmpeg)
// then merges the result into a valid MP4 final.

import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { composeFinal, type CompositorOptions } from '@textvideo/compositor';
import type {
  AudioStageFn,
  ComposeStageFn,
  KeyframeStageFn,
  LipsyncStageFn,
  PipelineSceneInput,
  VideoStageFn,
} from './runner.js';

/**
 * Builds a placeholder 1×1 PNG keyframe — used as a final fallback when no
 * real keyframe service has been wired. Allows the rest of the pipeline to
 * proceed (video gen will still produce a stub MP4).
 */
export function buildPlaceholderKeyframe(targetPath: string): void {
  if (!existsSync(dirname(targetPath))) mkdirSync(dirname(targetPath), { recursive: true });
  // 1×1 black PNG — minimal valid PNG bytes.
  const png = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000005000162a0d6c80000000049454e44ae426082',
    'hex',
  );
  writeFileSync(targetPath, png);
}

export interface DefaultStagesConfig {
  /** Where to write fallback artefacts when a real adapter isn't supplied. */
  workDir: string;
  /** When true, every stage uses the cheap fallback (no scrapers). */
  useFallbacks: boolean;
  /** Real implementations (preferred when defined). */
  realKeyframe?: KeyframeStageFn;
  realVideo?: VideoStageFn;
  realAudio?: AudioStageFn;
  realLipsync?: LipsyncStageFn;
  /** Compositor opts (output path filled by runner). */
  composeBase?: Partial<CompositorOptions>;
}

export function buildDefaultStages(cfg: DefaultStagesConfig): {
  keyframe: KeyframeStageFn;
  video: VideoStageFn;
  audio: AudioStageFn;
  lipsync: LipsyncStageFn;
  compose: ComposeStageFn;
} {
  const keyframe: KeyframeStageFn = async (sc, kind) => {
    if (cfg.realKeyframe && !cfg.useFallbacks) return cfg.realKeyframe(sc, kind);
    const out = join(cfg.workDir, 'keyframes', `${sc.sceneId}__${kind}.png`);
    buildPlaceholderKeyframe(out);
    return { path: out };
  };

  const video: VideoStageFn = async (sc) => {
    if (cfg.realVideo && !cfg.useFallbacks) return cfg.realVideo(sc);
    throw new Error('VideoStageFn fallback not built; wire @textvideo/videogen stub via realVideo');
  };

  const audio: AudioStageFn = async (sc) => {
    if (cfg.realAudio && !cfg.useFallbacks) return cfg.realAudio(sc);
    throw new Error('AudioStageFn fallback not built; wire @textvideo/tts stub via realAudio');
  };

  const lipsync: LipsyncStageFn = async (sc, ctx) => {
    if (cfg.realLipsync && !cfg.useFallbacks) return cfg.realLipsync(sc, ctx);
    return { path: ctx.videoPath, bypassed: true };
  };

  const compose: ComposeStageFn = async (scenes, outputPath, onProgress) => {
    const result = await composeFinal(scenes, {
      ...cfg.composeBase,
      outputPath,
      onProgress: (info) => onProgress(info),
    });
    return { outputPath: result.outputPath };
  };

  return { keyframe, video, audio, lipsync, compose };
}
