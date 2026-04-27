import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  VideoService,
  buildSceneVideoPrompt,
  type SceneVideoContext,
  type SceneVideoSink,
  type VideoAccountPoolLike,
  type VideoStatus,
} from './video-service.js';
import { KlingStubAdapter, Veo3StubAdapter } from './kling-stub.js';
import { VideoStorage } from './video-storage.js';
import type { VideoGenAdapter } from './types.js';

class MemSink implements SceneVideoSink {
  statuses: { sceneId: string; status: VideoStatus; err?: string | null }[] = [];
  videos: { sceneId: string; videoPath: string; seed?: number; provider?: string }[] = [];
  setStatus(sceneId: string, status: VideoStatus, err?: string | null) {
    this.statuses.push({ sceneId, status, err });
  }
  setVideo(sceneId: string, videoPath: string, meta?: { seed?: number; provider?: string }) {
    this.videos.push({ sceneId, videoPath, ...meta });
  }
}

function ctx(overrides: Partial<SceneVideoContext> = {}, frame?: string): SceneVideoContext {
  return {
    scene: {
      id: 'scn_001',
      title: 'Đối đầu giữa đại sảnh',
      summary: 'Lạc Nam rút kiếm chỉ mặt Lạc Vô Cực.',
      cameraHint: 'low-angle hero shot',
      motionHint: 'dolly-in toward Lạc Nam',
      shotType: 'medium',
      durationHintSec: 6,
      settingName: 'Đại sảnh Lạc gia',
      settingAtmosphere: 'oppressive',
    },
    startFramePath: frame ?? '/tmp/missing-frame.png',
    endFramePath: null,
    characters: [
      { name: 'Lạc Nam', sceneRole: 'speaker' },
      { name: 'Lạc Vô Cực', sceneRole: 'present' },
    ],
    ...overrides,
  };
}

describe('buildSceneVideoPrompt', () => {
  it('includes title, action, setting, characters, camera/motion/shot, and duration', () => {
    const p = buildSceneVideoPrompt(ctx({}, '/tmp/x'), 5);
    expect(p).toContain('~5s');
    expect(p).toContain('Đối đầu');
    expect(p).toContain('Lạc Nam (speaker)');
    expect(p).toContain('Lạc Vô Cực');
    expect(p).toContain('Đại sảnh Lạc gia');
    expect(p).toContain('oppressive');
    expect(p).toContain('low-angle hero shot');
    expect(p).toContain('dolly-in');
    expect(p).toContain('medium framing');
    expect(p).toContain('Photorealistic');
  });

  it('handles empty characters and unknown shot type', () => {
    const c = ctx({ characters: [], scene: { ...ctx().scene, shotType: 'overhead' } }, '/tmp/x');
    const p = buildSceneVideoPrompt(c, 3);
    expect(p).toContain('no characters in focus');
    expect(p).toContain('Shot: overhead');
  });
});

describe('VideoService.renderSceneVideo', () => {
  let storage: VideoStorage;
  let frame: string;
  let sink: MemSink;

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'vg-svc-'));
    storage = new VideoStorage({ rootDir: root });
    frame = join(root, 'start.png');
    writeFileSync(frame, Buffer.from([0x89, 0x50]));
    sink = new MemSink();
  });

  it('writes status queued → rendering → ready and sets videoPath via stub adapter (no pool)', async () => {
    const svc = new VideoService({
      adapterFactory: (a) =>
        new KlingStubAdapter(storage, { ownerId: a.ownerId, seriesId: a.seriesId }),
      sink,
      seriesId: 'sr_a',
      defaultProvider: 'kling',
    });

    const r = await svc.renderSceneVideo(ctx({}, frame));
    expect('videoPath' in r).toBe(true);
    if (!('videoPath' in r)) return;
    expect(sink.statuses.map((s) => s.status)).toEqual(['queued', 'rendering', 'ready']);
    expect(sink.videos).toHaveLength(1);
    expect(sink.videos[0]!.provider).toBe('kling');
    expect(r.accountId).toBeNull();
  });

  it('uses pool.pickAndRecord and stores accountId on success', async () => {
    const calls: { provider: string; cost?: number; itemId?: string }[] = [];
    const pool: VideoAccountPoolLike = {
      pickAndRecord(provider, opts) {
        calls.push({ provider, cost: opts.cost, itemId: opts.itemId });
        return { ok: true, account: { id: 'acc_kling_1', creditBalance: 100 } };
      },
    };
    const svc = new VideoService({
      adapterFactory: (a) =>
        new KlingStubAdapter(storage, { ownerId: a.ownerId, seriesId: a.seriesId }),
      sink,
      pool,
      seriesId: 'sr_a',
      defaultProvider: 'kling',
      estimatedCostPerCall: 7,
    });
    const r = await svc.renderSceneVideo(ctx({}, frame));
    expect('videoPath' in r).toBe(true);
    if (!('videoPath' in r)) return;
    expect(r.accountId).toBe('acc_kling_1');
    expect(calls).toEqual([{ provider: 'kling', cost: 7, itemId: 'scn_001' }]);
  });

  it('returns poolReason and marks failed when pool refuses', async () => {
    const pool: VideoAccountPoolLike = {
      pickAndRecord() {
        return { ok: false, reason: 'insufficient_credits' };
      },
    };
    const svc = new VideoService({
      adapterFactory: (a) =>
        new KlingStubAdapter(storage, { ownerId: a.ownerId, seriesId: a.seriesId }),
      sink,
      pool,
      seriesId: 'sr_a',
      defaultProvider: 'kling',
    });
    const r = await svc.renderSceneVideo(ctx({}, frame));
    expect('error' in r).toBe(true);
    if (!('error' in r)) return;
    expect(r.poolReason).toBe('insufficient_credits');
    expect(sink.statuses.at(-1)!.status).toBe('failed');
    expect(sink.statuses.at(-1)!.err).toContain('insufficient_credits');
    expect(sink.videos).toHaveLength(0);
  });

  it('marks failed and propagates error when adapter throws', async () => {
    const failing: VideoGenAdapter = {
      provider: 'kling',
      async generateVideo() {
        throw new Error('quota_exceeded');
      },
    };
    const svc = new VideoService({
      adapterFactory: () => failing,
      sink,
      seriesId: 'sr_a',
      defaultProvider: 'kling',
    });
    const r = await svc.renderSceneVideo(ctx({}, frame));
    expect('error' in r).toBe(true);
    if (!('error' in r)) return;
    expect(r.error).toContain('quota_exceeded');
    expect(sink.statuses.at(-1)!.status).toBe('failed');
  });

  it('honors per-call provider override (e.g. veo3 for one scene)', async () => {
    const used: string[] = [];
    const svc = new VideoService({
      adapterFactory: (a) => {
        used.push(a.provider);
        return new Veo3StubAdapter(storage, { ownerId: a.ownerId, seriesId: a.seriesId });
      },
      sink,
      seriesId: 'sr_a',
      defaultProvider: 'kling',
    });
    const r = await svc.renderSceneVideo(ctx({}, frame), { provider: 'veo3' });
    expect('videoPath' in r).toBe(true);
    if (!('videoPath' in r)) return;
    expect(used).toEqual(['veo3']);
    expect(r.provider).toBe('veo3');
  });

  it('rounds and floors duration to >= 1 second', async () => {
    let received = 0;
    const adapter: VideoGenAdapter = {
      provider: 'stub',
      async generateVideo(req) {
        received = req.durationSec;
        return {
          videoPath: '/tmp/x.mp4',
          prompt: req.prompt,
          provider: 'stub',
          durationSec: req.durationSec,
        };
      },
    };
    const svc = new VideoService({
      adapterFactory: () => adapter,
      sink,
      seriesId: 'sr_a',
      defaultProvider: 'stub',
    });
    await svc.renderSceneVideo(ctx({}, frame), { durationSec: 0.4 });
    expect(received).toBe(1);
  });
});
