// IPC handlers for the M11 end-to-end pipeline.
//
//   pipeline:render(chapterId, opts) → orchestrates per-scene
//     keyframes → video → audio → lipsync → final compose.
//
// Progress is streamed back to the renderer via the `pipeline:progress:<id>`
// channel so the UI can render a live timeline. The handler returns the final
// PipelineResult once compose finishes (or an error object on failure).
//
// Each stage uses the same services that already power the per-stage IPC
// handlers (keyframes.ts, videos.ts) so behaviour matches what the user sees
// when running stages individually — the pipeline just chains them.

import { app, ipcMain, BrowserWindow } from 'electron';
import log from 'electron-log/main.js';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

import {
  ChapterRepository,
  CharacterRepository,
  SceneRepository,
  SettingRepository,
  AccountRepository,
  AccountPool,
} from '@textvideo/memory';
import {
  BananaStubAdapter,
  ImageStorage,
  KeyframeService,
  type SceneRenderContext,
  type SceneKeyframeSink,
  type SettingContextLike,
  type SettingRefSink,
} from '@textvideo/imagegen';
import {
  KlingStubAdapter,
  Veo3StubAdapter,
  VideoService,
  VideoStorage,
  type VideoStatus,
  type SceneVideoContext,
  type SceneVideoSink,
  type VideoProvider,
  type VideoAccountPoolLike,
} from '@textvideo/videogen';
import {
  AudioStorage,
  SceneTtsService,
  StubTtsAdapter,
  type AudioStatus,
  type SceneTtsContext,
  type SceneTtsSink,
  type TtsAccountPoolLike,
  type TtsProvider,
} from '@textvideo/tts';
import { LipsyncRunner, LatentSyncAdapter } from '@textvideo/lipsync';
import { isFfmpegAvailable } from '@textvideo/compositor';
import {
  PipelineRunner,
  type PipelineProgressEvent,
  type PipelineSceneInput,
  type PipelineResult,
} from '@textvideo/pipeline';

import { getDb } from '../db.js';

// ----- repos -------------------------------------------------------------

function sceneRepo() {
  return new SceneRepository(getDb());
}
function chapterRepo() {
  return new ChapterRepository(getDb());
}
function settingRepo() {
  return new SettingRepository(getDb());
}
function charRepo() {
  return new CharacterRepository(getDb());
}
function accountRepo() {
  return new AccountRepository(getDb());
}

function imagesRoot() {
  return mkRoot('images');
}
function videosRoot() {
  return mkRoot('videos');
}
function audioRoot() {
  return mkRoot('audio');
}
function compositesRoot() {
  return mkRoot('composites');
}
function pythonRoot() {
  return join(app.getPath('userData'), 'python');
}
function mkRoot(name: string) {
  const dir = join(app.getPath('userData'), 'data', name);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

// ----- helpers shared with keyframes/videos handlers ---------------------

class SettingRefRepoSink implements SettingRefSink {
  setStatus(refId: string, status: 'pending' | 'generating' | 'ready' | 'failed') {
    settingRepo().setReferenceStatus(refId, status);
  }
  setImage(refId: string, imagePath: string, seed?: number) {
    settingRepo().setReferenceImage(refId, imagePath, seed);
  }
}

class SceneKfSink implements SceneKeyframeSink {
  setStatus(
    sceneId: string,
    status: 'pending' | 'queued' | 'generating' | 'rendering' | 'ready' | 'failed',
    err?: string | null,
  ) {
    sceneRepo().setStatus(sceneId, status, err ?? null);
  }
  setKeyframe(sceneId: string, kind: 'start' | 'end', imagePath: string) {
    sceneRepo().setKeyframe(sceneId, kind, imagePath);
  }
  setCritic(sceneId: string, verdict: { score: number; passed: boolean; issues: string[] }) {
    sceneRepo().setCritic(sceneId, verdict);
  }
  incrementRegenAttempts(sceneId: string) {
    sceneRepo().incrementRegenAttempts(sceneId);
  }
}

class SceneVideoRepoSink implements SceneVideoSink {
  setStatus(sceneId: string, status: VideoStatus, err?: string | null) {
    sceneRepo().setStatus(sceneId, status, err ?? null);
  }
  setVideo(sceneId: string, videoPath: string) {
    sceneRepo().setVideo(sceneId, videoPath);
  }
}

class SceneAudioRepoSink implements SceneTtsSink {
  setStatus(sceneId: string, status: AudioStatus, err?: string | null) {
    // Reuse scene status — TTS share the lifecycle column.
    const map: Record<AudioStatus, 'queued' | 'generating' | 'ready' | 'failed' | 'pending'> = {
      pending: 'pending',
      queued: 'queued',
      generating: 'generating',
      ready: 'ready',
      failed: 'failed',
    };
    sceneRepo().setStatus(sceneId, map[status], err ?? null);
  }
  setAudio(sceneId: string, audioPath: string) {
    sceneRepo().setAudio(sceneId, audioPath);
  }
}

function buildVideoPoolWrapper(): VideoAccountPoolLike {
  const pool = new AccountPool(accountRepo());
  return {
    pickAndRecord(provider, opts) {
      if (provider === 'stub') {
        return { ok: true, account: { id: 'stub', creditBalance: 999_999 } };
      }
      const r = pool.pickAndRecord(provider, opts);
      if (!r.ok) return { ok: false, reason: r.reason };
      return { ok: true, account: { id: r.account.id, creditBalance: r.account.creditBalance } };
    },
  };
}

function buildTtsPoolWrapper(): TtsAccountPoolLike {
  const pool = new AccountPool(accountRepo());
  return {
    pickAndRecord(provider, opts) {
      if (provider === 'stub') {
        return { ok: true, account: { id: 'stub', creditBalance: 999_999 } };
      }
      // TTS routes through the 'elevenlabs' provider in the pool schema and
      // logs as the 'tts' AccountOperation.
      const r = pool.pickAndRecord('elevenlabs', {
        operation: 'tts',
        itemId: opts.itemId,
        cost: opts.cost,
        minCredits: opts.minCredits,
      });
      if (!r.ok) return { ok: false, reason: r.reason };
      return { ok: true, account: { id: r.account.id, creditBalance: r.account.creditBalance } };
    },
  };
}

// ----- contexts ---------------------------------------------------------

function buildKeyframeContext(sceneId: string, kind: 'start' | 'end'): SceneRenderContext | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  const ch = chapterRepo().get(sc.chapterId);
  if (!ch) return null;

  let setting: SceneRenderContext['setting'] = null;
  if (sc.settingId) {
    const sCtx = settingRepo().getContext(sc.settingId);
    if (sCtx) {
      const ref = settingRepo().pickBestReference(
        sc.settingId,
        sc.settingAngle ?? 'wide',
        sc.settingVariant,
      );
      setting = {
        name: sCtx.setting.name,
        atmosphere: (sCtx.setting.atmosphere as string | null) ?? null,
        referenceImagePath: ref?.imagePath ?? null,
        angle: sc.settingAngle,
        variant: sc.settingVariant,
      };
    }
  }

  const cr = charRepo();
  const characters: SceneRenderContext['characters'] = [];
  for (const cref of sc.characters) {
    const c = cr.getCharacter(cref.characterId);
    if (!c) continue;
    const versionRow = cref.versionId
      ? cr.getVersion(cref.versionId)
      : cr.getActiveVersion(c.id, ch.chapterNumber);
    const appearance = versionRow ? formatAppearance(versionRow.appearance as Record<string, unknown>) : null;
    characters.push({
      name: c.name,
      role: c.role ?? null,
      appearance,
      sheetImagePath: versionRow?.referenceImagePath ?? null,
      sceneRole: cref.role ?? null,
    });
  }

  return {
    scene: {
      id: sc.id,
      title: sc.title,
      summary: sc.summary,
      cameraHint: sc.cameraHint,
      motionHint: sc.motionHint,
      shotType: sc.shotType,
      narration: sc.narration,
    },
    setting,
    characters,
    kind,
  };
}

function buildVideoContext(sceneId: string): SceneVideoContext | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  if (!sc.keyframeStartPath) return null;
  const ch = chapterRepo().get(sc.chapterId);
  if (!ch) return null;

  let settingName: string | null = null;
  let settingAtmosphere: string | null = null;
  if (sc.settingId) {
    const s = settingRepo().getContext(sc.settingId);
    if (s) {
      settingName = s.setting.name;
      settingAtmosphere = (s.setting.atmosphere as string | null) ?? null;
    }
  }
  const cr = charRepo();
  const characters: SceneVideoContext['characters'] = [];
  for (const cref of sc.characters) {
    const c = cr.getCharacter(cref.characterId);
    if (!c) continue;
    characters.push({ name: c.name, sceneRole: cref.role ?? null });
  }

  return {
    scene: {
      id: sc.id,
      title: sc.title,
      summary: sc.summary,
      cameraHint: sc.cameraHint,
      motionHint: sc.motionHint,
      shotType: sc.shotType,
      durationHintSec: sc.durationHintSec,
      settingName,
      settingAtmosphere,
    },
    startFramePath: sc.keyframeStartPath,
    endFramePath: sc.keyframeEndPath ?? null,
    characters,
  };
}

function buildTtsContext(sceneId: string): SceneTtsContext | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  return {
    scene: {
      id: sc.id,
      durationHintSec: sc.durationHintSec,
      narration: sc.narration,
      narrationVoiceTraits: { archetype: 'narrator' },
    },
    dialogues: sc.dialogues.map((d, i) => ({
      index: i,
      characterName: d.characterName,
      text: d.text,
      voiceTraits: { archetype: d.characterName.toLowerCase() },
    })),
  };
}

function formatAppearance(a: Record<string, unknown> | null | undefined): string | null {
  if (!a) return null;
  const parts: string[] = [];
  for (const k of ['age', 'gender', 'build', 'hair', 'eyes', 'skin', 'outfit', 'notes']) {
    const v = a[k];
    if (typeof v === 'string' && v.trim()) parts.push(`${k}: ${v.trim()}`);
    else if (typeof v === 'number') parts.push(`${k}: ${v}`);
  }
  const distinctive = a.distinctive;
  if (Array.isArray(distinctive) && distinctive.length) {
    parts.push(`distinctive: ${distinctive.filter((d) => typeof d === 'string').join(', ')}`);
  }
  return parts.length ? parts.join('; ') : null;
}

// ----- options ----------------------------------------------------------

interface PipelineRenderOptions {
  /** 'stub' uses stub adapters end-to-end (default). 'web' uses real Playwright scrapers. */
  mode?: 'stub' | 'web';
  /** Force regenerate every stage even if path already populated. */
  forceRegenerate?: boolean;
  videoProvider?: VideoProvider;
  visualMode?: '2d' | '3d' | 'live_action';
  durationSec?: number;
  /** 'silence' or 'sine' for stub TTS. */
  ttsSignal?: 'silence' | 'sine';
  /** Aspect of final output. */
  aspectRatio?: '16:9' | '9:16' | '1:1';
  width?: number;
  fps?: number;
  crossfadeSec?: number;
}

// ----- handler ----------------------------------------------------------

export function registerPipelineIpc() {
  ipcMain.handle('pipeline:isReady', () => {
    return {
      ok: true,
      ffmpegAvailable: isFfmpegAvailable(),
      pythonRoot: pythonRoot(),
    };
  });

  ipcMain.handle(
    'pipeline:render',
    async (evt, chapterId: string, opts: PipelineRenderOptions = {}) => {
      const ch = chapterRepo().get(chapterId);
      if (!ch) return { ok: false, error: 'chapter not found' };
      const scenes = sceneRepo().listByChapter(chapterId);
      if (scenes.length === 0) return { ok: false, error: 'chapter has no scenes' };

      const seriesId = ch.seriesId;
      const visualMode = opts.visualMode ?? '2d';
      const provider: VideoProvider = opts.videoProvider ?? 'kling';
      const runId = randomUUID();
      const channel = `pipeline:progress:${runId}`;

      const win = BrowserWindow.fromWebContents(evt.sender);
      const emit = (e: PipelineProgressEvent) => {
        if (win && !win.isDestroyed()) win.webContents.send(channel, e);
      };

      // Storages reused across the run.
      const imageStorage = new ImageStorage({ rootDir: imagesRoot() });
      const videoStorage = new VideoStorage({ rootDir: videosRoot() });
      const audioStorage = new AudioStorage({ rootDir: audioRoot() });

      const refSink = new SettingRefRepoSink();
      const kfSink = new SceneKfSink();
      const videoSink = new SceneVideoRepoSink();
      const audioSink = new SceneAudioRepoSink();

      const lipsyncRunner = new LipsyncRunner(
        new LatentSyncAdapter({ pythonRoot: pythonRoot() }),
      );

      // Stage fns ----------------------------------------------------------
      const keyframeFn = async (sc: PipelineSceneInput, kind: 'start' | 'end') => {
        const ctx = buildKeyframeContext(sc.sceneId, kind);
        if (!ctx) throw new Error(`keyframe context unresolved for ${sc.sceneId}`);
        const adapter = new BananaStubAdapter(imageStorage, {
          seriesId,
          kind: kind === 'start' ? 'scene_keyframe_start' : 'scene_keyframe_end',
          ownerId: sc.sceneId,
        });
        const svc = new KeyframeService({
          adapter,
          storage: imageStorage,
          sink: refSink,
          sceneSink: kfSink,
          seriesId,
        });
        const out = await svc.renderScene(ctx);
        if ('error' in out) throw new Error(out.error);
        const fresh = sceneRepo().get(sc.sceneId)!;
        const path = kind === 'start' ? fresh.keyframeStartPath : fresh.keyframeEndPath;
        if (!path) throw new Error(`keyframe ${kind} not persisted`);
        return { path };
      };

      const videoFn = async (sc: PipelineSceneInput) => {
        const ctx = buildVideoContext(sc.sceneId);
        if (!ctx) throw new Error(`video context unresolved for ${sc.sceneId}`);
        const svc = new VideoService({
          adapterFactory: (a) => {
            if (a.provider === 'veo3') {
              return new Veo3StubAdapter(videoStorage, {
                ownerId: a.ownerId,
                seriesId: a.seriesId,
              });
            }
            return new KlingStubAdapter(videoStorage, {
              ownerId: a.ownerId,
              seriesId: a.seriesId,
            });
          },
          sink: videoSink,
          pool: buildVideoPoolWrapper(),
          seriesId,
          defaultProvider: provider,
          estimatedCostPerCall: provider === 'veo3' ? 10 : 5,
        });
        const out = await svc.renderSceneVideo(ctx, {
          provider,
          durationSec: opts.durationSec ?? sc.durationHintSec,
        });
        if ('error' in out) throw new Error(out.error);
        const fresh = sceneRepo().get(sc.sceneId)!;
        if (!fresh.videoPath) throw new Error('video not persisted');
        return { path: fresh.videoPath };
      };

      const audioFn = async (sc: PipelineSceneInput) => {
        const ctx = buildTtsContext(sc.sceneId);
        if (!ctx) throw new Error(`tts context unresolved for ${sc.sceneId}`);
        const svc = new SceneTtsService({
          adapterFactory: (a) =>
            new StubTtsAdapter(audioStorage, {
              seriesId: a.seriesId,
              ownerId: a.ownerId,
              kind: 'scene_audio',
              suffix: a.partId,
              signal: opts.ttsSignal ?? 'silence',
            }),
          storage: audioStorage,
          sink: audioSink,
          pool: buildTtsPoolWrapper(),
          seriesId,
          defaultProvider: 'stub',
          estimatedCostPerCall: 1,
          stubSignal: opts.ttsSignal,
        });
        const out = await svc.renderSceneAudio(ctx);
        if ('error' in out) throw new Error(out.error);
        return { path: out.audioPath, durationSec: out.durationSec };
      };

      const lipsyncFn = async (
        sc: PipelineSceneInput,
        ctx: { videoPath: string; audioPath: string },
      ) => {
        const out = await lipsyncRunner.process(
          { videoPath: ctx.videoPath, audioPath: ctx.audioPath },
          visualMode,
        );
        sceneRepo().setFinal(sc.sceneId, out.videoPath);
        return { path: out.videoPath, bypassed: out.bypassed };
      };

      const composeFn = async (
        sceneClips: { id: string; videoPath: string; audioPath?: string; durationSec?: number }[],
        outputPath: string,
        onProgress: (info: { outTimeSec: number | null; raw: string }) => void,
      ) => {
        const { composeFinal } = await import('@textvideo/compositor');
        await composeFinal(sceneClips, {
          outputPath,
          aspectRatio: opts.aspectRatio ?? '16:9',
          width: opts.width ?? 1280,
          fps: opts.fps ?? 24,
          crossfadeSec: opts.crossfadeSec ?? 0,
          onProgress,
        });
        return { outputPath };
      };

      // Inputs ------------------------------------------------------------
      const sceneInputs: PipelineSceneInput[] = scenes.map((s) => ({
        sceneId: s.id,
        orderIndex: s.orderIndex,
        title: s.title,
        durationHintSec: s.durationHintSec,
        visualMode,
        keyframeStartPath: s.keyframeStartPath,
        keyframeEndPath: s.keyframeEndPath,
        videoPath: s.videoPath,
        audioPath: s.audioPath,
        finalScenePath: s.finalScenePath,
      }));

      const outputPath = join(
        compositesRoot(),
        `${seriesId}__${chapterId}__${Date.now()}.mp4`,
      );

      const runner = new PipelineRunner({
        outputPath,
        scenes: sceneInputs,
        forceRegenerate: !!opts.forceRegenerate,
        keyframe: keyframeFn,
        video: videoFn,
        audio: audioFn,
        lipsync: lipsyncFn,
        compose: composeFn,
        hooks: { onEvent: emit },
      });

      log.info(
        `[pipeline] start chapter=${chapterId} scenes=${scenes.length} mode=${
          opts.mode ?? 'stub'
        } visualMode=${visualMode}`,
      );

      try {
        const result: PipelineResult = await runner.run();
        log.info(`[pipeline] done output=${result.outputPath}`);
        return { ok: true, runId, channel, result };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        log.error(`[pipeline] failed: ${msg}`);
        return { ok: false, runId, channel, error: msg };
      }
    },
  );
}
