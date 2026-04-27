// IPC handlers for image-generation (M6).
//
// renderSettingAngle / renderSettingAllAngles wire memory layer (SettingRepository)
// to imagegen layer (KeyframeService). Default adapter là BananaStubAdapter để demo
// flow offline; sau này swap sang BananaWebAdapter khi wire vào account pool (M7).

import { app, ipcMain } from 'electron';
import log from 'electron-log/main.js';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import {
  BananaStubAdapter,
  ImageStorage,
  KeyframeService,
  type ImageGenAdapter,
  type SceneKeyframeSink,
  type SceneRenderContext,
  type SettingContextLike,
  type SettingRefSink,
} from '@textvideo/imagegen';
import { CharacterRepository, SceneRepository, SettingRepository, ChapterRepository } from '@textvideo/memory';
import { getDb } from '../db.js';

function repo() {
  return new SettingRepository(getDb());
}

function charRepo() {
  return new CharacterRepository(getDb());
}

function sceneRepo() {
  return new SceneRepository(getDb());
}

function chapterRepo() {
  return new ChapterRepository(getDb());
}

function imagesRoot(): string {
  const dir = join(app.getPath('userData'), 'data', 'images');
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

class RepoSink implements SettingRefSink {
  setStatus(refId: string, status: 'pending' | 'generating' | 'ready' | 'failed') {
    repo().setReferenceStatus(refId, status);
  }
  setImage(refId: string, imagePath: string, seed?: number) {
    repo().setReferenceImage(refId, imagePath, seed);
  }
}

class SceneRepoSink implements SceneKeyframeSink {
  setStatus(
    sceneId: string,
    status: 'pending' | 'queued' | 'generating' | 'rendering' | 'ready' | 'failed',
    errorMessage?: string | null,
  ) {
    sceneRepo().setStatus(sceneId, status, errorMessage ?? null);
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

interface RenderOptions {
  /** Mode: 'stub' = BananaStubAdapter (offline, deterministic). Mặc định trong M6.2. */
  mode?: 'stub' | 'web';
}

function buildAdapter(
  _mode: RenderOptions['mode'],
  seriesId: string,
  ownerId: string,
  imageKind:
    | 'setting_reference'
    | 'character_sheet'
    | 'scene_keyframe_start'
    | 'scene_keyframe_end' = 'setting_reference',
): ImageGenAdapter {
  // M6.2/M6.3: stub adapter only — Web adapter cần BrowserContext của Playwright,
  // sẽ wire ở M7 cùng account pool. Stub vẫn ghi PNG hợp lệ → demo UI flow.
  return new BananaStubAdapter(new ImageStorage({ rootDir: imagesRoot() }), {
    seriesId,
    kind: imageKind,
    ownerId,
  });
}

function buildContext(refId: string): SettingContextLike | null {
  const r = repo();
  const ref = r.getReference(refId);
  if (!ref) return null;
  const ctx = r.getContext(ref.settingId);
  if (!ctx) return null;
  return {
    setting: {
      id: ctx.setting.id,
      name: ctx.setting.name,
      description: ctx.setting.description,
      atmosphere: ctx.setting.atmosphere as string | null,
      category: ctx.setting.category as string | null,
    },
    ancestors: ctx.ancestors.map((a) => ({ name: a.name })),
    reference: {
      id: ref.id,
      settingId: ref.settingId,
      angle: ref.angle,
      variant: ref.variant,
      prompt: ref.prompt,
    },
  };
}

export function registerKeyframesIpc() {
  ipcMain.handle(
    'keyframes:renderSettingAngle',
    async (_evt, refId: string, opts: RenderOptions = {}) => {
      const ctx = buildContext(refId);
      if (!ctx) return { ok: false, error: 'reference not found' };

      const seriesId = repo().getSetting(ctx.setting.id)?.seriesId;
      if (!seriesId) return { ok: false, error: 'setting not found' };

      const adapter = buildAdapter(opts.mode, seriesId, refId);
      const storage = new ImageStorage({ rootDir: imagesRoot() });
      const sink = new RepoSink();
      const svc = new KeyframeService({ adapter, storage, sink, seriesId });

      log.info(`[keyframes] render refId=${refId} mode=${opts.mode ?? 'stub'}`);
      const result = await svc.renderSettingAngle(ctx);
      const fresh = repo().getReference(refId);
      return { ok: !('error' in result), result, ref: fresh };
    },
  );

  ipcMain.handle(
    'keyframes:renderSettingAllAngles',
    async (_evt, settingId: string, opts: RenderOptions = {}) => {
      const r = repo();
      const refs = r.listReferences(settingId);
      const seriesId = r.getSetting(settingId)?.seriesId;
      if (!seriesId) return { ok: false, error: 'setting not found' };

      const storage = new ImageStorage({ rootDir: imagesRoot() });
      const sink = new RepoSink();
      const results: unknown[] = [];

      for (const ref of refs) {
        const ctx = buildContext(ref.id);
        if (!ctx) continue;
        const adapter = buildAdapter(opts.mode, seriesId, ref.id);
        const svc = new KeyframeService({ adapter, storage, sink, seriesId });
        const out = await svc.renderSettingAngle(ctx);
        results.push(out);
      }

      log.info(`[keyframes] rendered ${results.length} refs for setting=${settingId}`);
      return { ok: true, results, refs: r.listReferences(settingId) };
    },
  );

  ipcMain.handle('keyframes:readImageDataUrl', (_evt, imagePath: string) => {
    const storage = new ImageStorage({ rootDir: imagesRoot() });
    return storage.readAsDataUrl(imagePath, 'image/png');
  });

  ipcMain.handle(
    'keyframes:renderScene',
    async (_evt, sceneId: string, kind: 'start' | 'end' = 'start', opts: RenderOptions = {}) => {
      const ctx = buildSceneContext(sceneId, kind);
      if (!ctx) return { ok: false, error: 'scene context unresolved' };

      const seriesId = sceneRepoSeries(sceneId);
      if (!seriesId) return { ok: false, error: 'series for scene not found' };

      const adapter = buildAdapter(
        opts.mode,
        seriesId,
        sceneId,
        kind === 'start' ? 'scene_keyframe_start' : 'scene_keyframe_end',
      );
      const storage = new ImageStorage({ rootDir: imagesRoot() });
      const sink = new RepoSink();
      const sceneSink = new SceneRepoSink();
      const svc = new KeyframeService({ adapter, storage, sink, sceneSink, seriesId });

      log.info(`[keyframes] render scene=${sceneId} kind=${kind} mode=${opts.mode ?? 'stub'}`);
      const out = await svc.renderScene(ctx);
      const fresh = sceneRepo().get(sceneId);
      return { ok: !('error' in out), result: out, scene: fresh };
    },
  );

  ipcMain.handle(
    'keyframes:renderChapterScenes',
    async (_evt, chapterId: string, kind: 'start' | 'end' = 'start', opts: RenderOptions = {}) => {
      const ch = chapterRepo().get(chapterId);
      if (!ch) return { ok: false, error: 'chapter not found' };
      const scenes = sceneRepo().listByChapter(chapterId);

      const storage = new ImageStorage({ rootDir: imagesRoot() });
      const sink = new RepoSink();
      const sceneSink = new SceneRepoSink();
      const results: unknown[] = [];

      for (const sc of scenes) {
        const ctx = buildSceneContext(sc.id, kind);
        if (!ctx) {
          results.push({ sceneId: sc.id, kind, error: 'context unresolved' });
          continue;
        }
        const adapter = buildAdapter(
          opts.mode,
          ch.seriesId,
          sc.id,
          kind === 'start' ? 'scene_keyframe_start' : 'scene_keyframe_end',
        );
        const svc = new KeyframeService({
          adapter,
          storage,
          sink,
          sceneSink,
          seriesId: ch.seriesId,
        });
        const out = await svc.renderScene(ctx);
        results.push(out);
      }

      log.info(`[keyframes] rendered ${results.length} scenes for chapter=${chapterId}`);
      return { ok: true, results, scenes: sceneRepo().listByChapter(chapterId) };
    },
  );
}

function sceneRepoSeries(sceneId: string): string | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  const ch = chapterRepo().get(sc.chapterId);
  return ch?.seriesId ?? null;
}

function buildSceneContext(sceneId: string, kind: 'start' | 'end'): SceneRenderContext | null {
  const sc = sceneRepo().get(sceneId);
  if (!sc) return null;
  const ch = chapterRepo().get(sc.chapterId);
  if (!ch) return null;

  // Setting + best-pick reference
  let setting: SceneRenderContext['setting'] = null;
  if (sc.settingId) {
    const sCtx = repo().getContext(sc.settingId);
    if (sCtx) {
      const ref = repo().pickBestReference(sc.settingId, sc.settingAngle ?? 'wide', sc.settingVariant);
      setting = {
        name: sCtx.setting.name,
        atmosphere: (sCtx.setting.atmosphere as string | null) ?? null,
        referenceImagePath: ref?.imagePath ?? null,
        angle: sc.settingAngle,
        variant: sc.settingVariant,
      };
    }
  }

  // Resolve characters with active version per chapter
  const cr = charRepo();
  const characters: SceneRenderContext['characters'] = [];
  for (const cref of sc.characters) {
    const c = cr.getCharacter(cref.characterId);
    if (!c) continue;
    const versionRow = cref.versionId
      ? cr.getVersion(cref.versionId)
      : cr.getActiveVersion(c.id, ch.chapterNumber);
    const appearance = versionRow
      ? formatAppearance(versionRow.appearance as unknown as Record<string, unknown>)
      : null;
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
