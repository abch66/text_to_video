// IPC handlers for per-scene video generation (M7).
//
// Wires VideoService (videogen) + AccountPool (memory) + SceneRepository.
// Default mode = 'stub' (KlingStubAdapter / Veo3StubAdapter); the real
// Kling/Veo3 web-drive adapter will be plugged in M7.4+ and pick the
// account from the pool to drive Playwright.

import { app, ipcMain } from 'electron';
import log from 'electron-log/main.js';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import {
  VideoService,
  VideoStorage,
  KlingStubAdapter,
  Veo3StubAdapter,
  type SceneVideoContext,
  type SceneVideoSink,
  type VideoGenAdapter,
  type VideoAccountPoolLike,
  type VideoProvider,
  type VideoStatus,
} from '@textvideo/videogen';
import {
  AccountPool,
  AccountRepository,
  ChapterRepository,
  CharacterRepository,
  SceneRepository,
  SettingRepository,
} from '@textvideo/memory';
import { getDb } from '../db.js';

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

function videosRoot(): string {
  const dir = join(app.getPath('userData'), 'data', 'videos');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

class SceneVideoRepoSink implements SceneVideoSink {
  setStatus(sceneId: string, status: VideoStatus, errorMessage?: string | null) {
    sceneRepo().setStatus(sceneId, status, errorMessage ?? null);
  }
  setVideo(sceneId: string, videoPath: string) {
    sceneRepo().setVideo(sceneId, videoPath);
  }
}

interface RenderOptions {
  /** Mode: 'stub' = local stub, 'web' = real provider (M7.4+). */
  mode?: 'stub' | 'web';
  /** Override provider (e.g. force veo3 for one scene). */
  provider?: VideoProvider;
  /** Pin to a specific account in the pool. */
  preferAccountId?: string;
  /** Override per-call duration in seconds. */
  durationSec?: number;
}

function buildAdapter(
  _mode: RenderOptions['mode'],
  provider: VideoProvider,
  storage: VideoStorage,
  ownerId: string,
  seriesId: string,
): VideoGenAdapter {
  // M7.2: stub only — web-drive adapter wires in M7.4+.
  if (provider === 'veo3') return new Veo3StubAdapter(storage, { ownerId, seriesId });
  return new KlingStubAdapter(storage, { ownerId, seriesId });
}

function buildPoolWrapper(): VideoAccountPoolLike {
  const pool = new AccountPool(accountRepo());
  return {
    pickAndRecord(provider, opts) {
      // VideoProvider includes 'stub' which has no real account in the pool;
      // skip pool entirely for stub renders.
      if (provider === 'stub') {
        return { ok: true, account: { id: 'stub', creditBalance: 999_999 } };
      }
      const r = pool.pickAndRecord(provider, opts);
      if (!r.ok) return { ok: false, reason: r.reason };
      return { ok: true, account: { id: r.account.id, creditBalance: r.account.creditBalance } };
    },
  };
}

function buildSceneVideoContext(sceneId: string): SceneVideoContext | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  if (!sc.keyframeStartPath) return null;

  const ch = chapterRepo().get(sc.chapterId);
  if (!ch) return null;

  // Setting metadata for prompt context.
  let settingName: string | null = null;
  let settingAtmosphere: string | null = null;
  if (sc.settingId) {
    const s = settingRepo().getContext(sc.settingId);
    if (s) {
      settingName = s.setting.name;
      settingAtmosphere = (s.setting.atmosphere as string | null) ?? null;
    }
  }

  // Resolve characters (no need for sheet paths — those are baked into the keyframe).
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

function chapterSeriesId(chapterId: string): string | null {
  const ch = chapterRepo().get(chapterId);
  return ch?.seriesId ?? null;
}

function sceneSeriesId(sceneId: string): string | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  return chapterSeriesId(sc.chapterId);
}

export function registerVideosIpc() {
  ipcMain.handle(
    'videos:renderScene',
    async (_evt, sceneId: string, opts: RenderOptions = {}) => {
      const ctx = buildSceneVideoContext(sceneId);
      if (!ctx) return { ok: false, error: 'scene context unresolved (missing scene or start keyframe)' };

      const seriesId = sceneSeriesId(sceneId);
      if (!seriesId) return { ok: false, error: 'series for scene not found' };

      const sc = sceneRepo().get(sceneId)!;
      const provider: VideoProvider =
        opts.provider ?? (sc.videoProviderOverride as VideoProvider | null) ?? 'kling';

      const storage = new VideoStorage({ rootDir: videosRoot() });
      const sink = new SceneVideoRepoSink();
      const pool = buildPoolWrapper();

      const svc = new VideoService({
        adapterFactory: (a) => buildAdapter(opts.mode, a.provider, storage, a.ownerId, a.seriesId),
        sink,
        pool,
        seriesId,
        defaultProvider: provider,
        estimatedCostPerCall: provider === 'veo3' ? 10 : 5,
      });

      log.info(
        `[videos] render scene=${sceneId} provider=${provider} mode=${opts.mode ?? 'stub'}`,
      );
      const out = await svc.renderSceneVideo(ctx, {
        provider,
        durationSec: opts.durationSec,
        preferAccountId: opts.preferAccountId,
      });
      const fresh = sceneRepo().get(sceneId);
      return { ok: !('error' in out), result: out, scene: fresh };
    },
  );

  ipcMain.handle(
    'videos:renderChapter',
    async (_evt, chapterId: string, opts: RenderOptions = {}) => {
      const ch = chapterRepo().get(chapterId);
      if (!ch) return { ok: false, error: 'chapter not found' };
      const scenes = sceneRepo().listByChapter(chapterId);

      const storage = new VideoStorage({ rootDir: videosRoot() });
      const sink = new SceneVideoRepoSink();
      const results: unknown[] = [];

      for (const sc of scenes) {
        const ctx = buildSceneVideoContext(sc.id);
        if (!ctx) {
          results.push({ sceneId: sc.id, error: 'context unresolved (no start keyframe?)' });
          continue;
        }
        const provider: VideoProvider =
          opts.provider ?? (sc.videoProviderOverride as VideoProvider | null) ?? 'kling';
        const pool = buildPoolWrapper();
        const svc = new VideoService({
          adapterFactory: (a) =>
            buildAdapter(opts.mode, a.provider, storage, a.ownerId, a.seriesId),
          sink,
          pool,
          seriesId: ch.seriesId,
          defaultProvider: provider,
          estimatedCostPerCall: provider === 'veo3' ? 10 : 5,
        });
        const out = await svc.renderSceneVideo(ctx, {
          provider,
          durationSec: opts.durationSec,
          preferAccountId: opts.preferAccountId,
        });
        results.push(out);
      }

      log.info(`[videos] rendered ${results.length} scenes for chapter=${chapterId}`);
      return { ok: true, results, scenes: sceneRepo().listByChapter(chapterId) };
    },
  );

  ipcMain.handle('videos:readDataUrl', (_evt, path: string): string | null => {
    try {
      const storage = new VideoStorage({ rootDir: videosRoot() });
      return storage.readAsDataUrl(path, 'video/mp4');
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'videos:setProviderOverride',
    (_evt, sceneId: string, provider: VideoProvider | null) => {
      sceneRepo().setVideoProviderOverride(sceneId, provider);
      return { ok: true, scene: sceneRepo().get(sceneId) };
    },
  );
}
