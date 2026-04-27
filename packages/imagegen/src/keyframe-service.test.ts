import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ImageStorage } from './image-storage.js';
import { BananaStubAdapter } from './banana-stub.js';
import {
  KeyframeService,
  type SettingContextLike,
  type SettingRefSink,
  type SceneRenderContext,
  type SceneKeyframeSink,
} from './keyframe-service.js';
import type { CriticAgent, CriticVerdict, ImageGenAdapter, ImageGenResult } from './types.js';

class MemSink implements SettingRefSink {
  statuses: { refId: string; status: string }[] = [];
  images: { refId: string; imagePath: string; seed?: number }[] = [];
  setStatus(refId: string, status: 'pending' | 'generating' | 'ready' | 'failed') {
    this.statuses.push({ refId, status });
  }
  setImage(refId: string, imagePath: string, seed?: number) {
    this.images.push({ refId, imagePath, seed });
  }
}

function ctx(overrides: Partial<SettingContextLike> = {}): SettingContextLike {
  return {
    setting: {
      id: 'st_lacgia',
      name: 'Lạc gia',
      description: 'Phủ đệ cũ kỹ của họ Lạc',
      atmosphere: 'oppressive',
      category: 'residence',
    },
    ancestors: [{ name: 'Trung Châu' }, { name: 'Tây Sơn quận' }],
    reference: {
      id: 'ref_lacgia_wide',
      settingId: 'st_lacgia',
      angle: 'wide',
      variant: null,
      prompt: null,
    },
    ...overrides,
  };
}

describe('KeyframeService.renderSettingAngle', () => {
  let storage: ImageStorage;
  let sink: MemSink;

  beforeEach(() => {
    storage = new ImageStorage({ rootDir: mkdtempSync(join(tmpdir(), 'kf-')) });
    sink = new MemSink();
  });

  it('renders one angle: writes status generating → ready, sets image, returns the path', async () => {
    const adapter = new BananaStubAdapter(storage, {
      seriesId: 'sr_1',
      kind: 'setting_reference',
      ownerId: 'ref_lacgia_wide',
    });
    const svc = new KeyframeService({ adapter, storage, sink, seriesId: 'sr_1' });

    const result = await svc.renderSettingAngle(ctx());

    expect('imagePath' in result).toBe(true);
    if (!('imagePath' in result)) return;
    expect(existsSync(result.imagePath)).toBe(true);
    expect(result.attempts).toBe(1);
    expect(sink.statuses).toEqual([{ refId: 'ref_lacgia_wide', status: 'generating' }]);
    expect(sink.images).toHaveLength(1);
    expect(sink.images[0]!.refId).toBe('ref_lacgia_wide');
  });

  it('builds a prompt that references the lineage, angle hint, and atmosphere', async () => {
    const captured: { prompt: string }[] = [];
    const recordingAdapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        captured.push({ prompt: req.prompt });
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'setting_reference',
          ownerId: 'ref_lacgia_wide',
          data: Buffer.from('x'),
        });
        return { imagePath: path, prompt: req.prompt, seed: req.seed, provider: 'rec' };
      },
    };
    const svc = new KeyframeService({ adapter: recordingAdapter, storage, sink, seriesId: 'sr_1' });
    await svc.renderSettingAngle(ctx());

    const p = captured[0]!.prompt;
    expect(p).toContain('Lạc gia');
    expect(p).toContain('Trung Châu › Tây Sơn quận › Lạc gia');
    expect(p).toMatch(/Wide-establishing|wide/i);
    expect(p).toContain('oppressive');
  });

  it('uses variant hint when reference has a variant', async () => {
    const captured: string[] = [];
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        captured.push(req.prompt);
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'setting_reference',
          ownerId: 'ref_x',
          data: Buffer.from('x'),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink, seriesId: 'sr_1' });
    await svc.renderSettingAngle(
      ctx({
        reference: {
          id: 'ref_x',
          settingId: 'st_lacgia',
          angle: 'gate',
          variant: 'rain',
          prompt: null,
        },
      }),
    );
    expect(captured[0]).toContain('Heavy rain');
    expect(captured[0]).toMatch(/main entrance|gate/i);
  });

  it('marks status=failed and returns error when adapter throws', async () => {
    const failing: ImageGenAdapter = {
      provider: 'fail',
      async generateImage() {
        throw new Error('boom');
      },
    };
    const svc = new KeyframeService({ adapter: failing, storage, sink, seriesId: 'sr_1' });
    const result = await svc.renderSettingAngle(ctx());

    expect('error' in result).toBe(true);
    if (!('error' in result)) return;
    expect(result.error).toContain('boom');
    expect(sink.statuses).toEqual([
      { refId: 'ref_lacgia_wide', status: 'generating' },
      { refId: 'ref_lacgia_wide', status: 'failed' },
    ]);
    expect(sink.images).toHaveLength(0);
  });

  it('retries with refined prompt when critic fails (default 1 retry)', async () => {
    const calls: string[] = [];
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        calls.push(req.prompt);
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'setting_reference',
          ownerId: 'ref_lacgia_wide',
          data: Buffer.from(String(calls.length)),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };
    let i = 0;
    const critic: CriticAgent = {
      defaultThreshold: 7,
      async evaluate(): Promise<CriticVerdict> {
        i += 1;
        return i === 1
          ? { score: 5, passed: false, issues: ['too dark'], suggestion: 'increase exposure' }
          : { score: 8, passed: true, issues: [] };
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink, critic, seriesId: 'sr_1' });
    const result = await svc.renderSettingAngle(ctx());

    expect('imagePath' in result).toBe(true);
    if (!('imagePath' in result)) return;
    expect(result.attempts).toBe(2);
    expect(result.critic?.passed).toBe(true);
    // Second prompt contains critic feedback
    expect(calls[1]).toContain('too dark');
    expect(calls[1]).toContain('increase exposure');
  });

  it('uses fallback for unknown shotType and angle', async () => {
    const captured: string[] = [];
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        captured.push(req.prompt);
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'setting_reference',
          ownerId: 'ref_x',
          data: Buffer.from('x'),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink, seriesId: 'sr_1' });
    await svc.renderSettingAngle(
      ctx({
        reference: {
          id: 'ref_x',
          settingId: 'st_lacgia',
          angle: 'rooftop_panoramic',
          variant: null,
          prompt: null,
        },
      }),
    );
    expect(captured[0]).toContain('Camera angle: rooftop_panoramic');
  });

  it('stops after maxRetries when critic keeps failing (still writes last image)', async () => {
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'setting_reference',
          ownerId: 'ref_lacgia_wide',
          data: Buffer.from('x'),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };
    const critic: CriticAgent = {
      defaultThreshold: 7,
      async evaluate(): Promise<CriticVerdict> {
        return { score: 4, passed: false, issues: ['nope'] };
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink, critic, maxRetries: 2, seriesId: 'sr_1' });
    const r = await svc.renderSettingAngle(ctx());
    expect('imagePath' in r).toBe(true);
    if (!('imagePath' in r)) return;
    expect(r.attempts).toBe(3);
    expect(r.critic?.passed).toBe(false);
    // sink.setImage still called — even a failing-critic image is persisted
    expect(sink.images).toHaveLength(1);
  });
});

class SceneSink implements SceneKeyframeSink {
  statuses: { sceneId: string; status: string; err?: string | null }[] = [];
  keyframes: { sceneId: string; kind: 'start' | 'end'; imagePath: string }[] = [];
  critics: { sceneId: string; score: number; passed: boolean; issues: string[] }[] = [];
  regens: string[] = [];
  setStatus(sceneId: string, status: 'pending' | 'queued' | 'generating' | 'rendering' | 'ready' | 'failed', err?: string | null) {
    this.statuses.push({ sceneId, status, err });
  }
  setKeyframe(sceneId: string, kind: 'start' | 'end', imagePath: string) {
    this.keyframes.push({ sceneId, kind, imagePath });
  }
  setCritic(sceneId: string, verdict: { score: number; passed: boolean; issues: string[] }) {
    this.critics.push({ sceneId, ...verdict });
  }
  incrementRegenAttempts(sceneId: string) {
    this.regens.push(sceneId);
  }
}

function sceneCtx(overrides: Partial<SceneRenderContext> = {}): SceneRenderContext {
  return {
    scene: {
      id: 'scn_001',
      title: 'Đối đầu giữa đại sảnh',
      summary: 'Lạc Nam rút kiếm chỉ mặt Lạc Vô Cực, không khí căng như dây đàn.',
      cameraHint: 'low-angle hero shot',
      motionHint: 'dolly-in toward Lạc Nam',
      shotType: 'medium',
      narration: null,
    },
    setting: {
      name: 'Đại sảnh Lạc gia',
      atmosphere: 'oppressive',
      referenceImagePath: '/fake/setting/ref.png',
      angle: 'main_hall',
      variant: null,
    },
    characters: [
      {
        name: 'Lạc Nam',
        role: 'protagonist',
        appearance: 'giáp đỏ, tóc bạc, mắt xanh',
        sheetImagePath: '/fake/char/lacnam_v2.png',
        sceneRole: 'speaker',
      },
      {
        name: 'Lạc Vô Cực',
        role: 'antagonist',
        appearance: 'trung niên, râu dài đen',
        sheetImagePath: null,
        sceneRole: 'present',
      },
    ],
    kind: 'start',
    ...overrides,
  };
}

describe('KeyframeService.renderScene', () => {
  let storage: ImageStorage;
  let sceneSink: SceneSink;
  let refSink: MemSink;

  beforeEach(() => {
    storage = new ImageStorage({ rootDir: mkdtempSync(join(tmpdir(), 'kf-scn-')) });
    sceneSink = new SceneSink();
    refSink = new MemSink();
  });

  it('renders a scene start keyframe and writes status + path through sceneSink', async () => {
    const captured: { req: { prompt: string; refs?: string[] } }[] = [];
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        captured.push({ req: { prompt: req.prompt, refs: req.referenceImagePaths } });
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'scene_keyframe_start',
          ownerId: 'scn_001',
          data: Buffer.from('x'),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };

    const svc = new KeyframeService({ adapter, storage, sink: refSink, sceneSink, seriesId: 'sr_1' });
    const r = await svc.renderScene(sceneCtx());

    expect('imagePath' in r).toBe(true);
    if (!('imagePath' in r)) return;

    expect(sceneSink.statuses.map((s) => s.status)).toEqual(['generating', 'ready']);
    expect(sceneSink.keyframes).toHaveLength(1);
    expect(sceneSink.keyframes[0]!.kind).toBe('start');

    const p = captured[0]!.req.prompt;
    expect(p).toContain('Lạc Nam');
    expect(p).toContain('Lạc Vô Cực');
    expect(p).toContain('Đại sảnh Lạc gia');
    expect(p).toContain('low-angle hero shot');
    expect(p).toContain('Medium shot');
    expect(p).toContain('opening keyframe');
    expect(captured[0]!.req.refs).toEqual(['/fake/setting/ref.png', '/fake/char/lacnam_v2.png']);
  });

  it('renders end keyframe with end-of-motion phrasing', async () => {
    const captured: string[] = [];
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        captured.push(req.prompt);
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'scene_keyframe_end',
          ownerId: 'scn_001',
          data: Buffer.from('x'),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink: refSink, sceneSink, seriesId: 'sr_1' });
    await svc.renderScene(sceneCtx({ kind: 'end' }));
    expect(captured[0]).toContain('closing keyframe');
    expect(captured[0]).toContain('end of motion');
  });

  it('marks scene failed and propagates error message', async () => {
    const adapter: ImageGenAdapter = {
      provider: 'fail',
      async generateImage() {
        throw new Error('quota_exceeded');
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink: refSink, sceneSink, seriesId: 'sr_1' });
    const r = await svc.renderScene(sceneCtx());
    expect('error' in r).toBe(true);
    if (!('error' in r)) return;
    expect(r.error).toContain('quota_exceeded');
    expect(sceneSink.statuses[1]!.status).toBe('failed');
    expect(sceneSink.statuses[1]!.err).toContain('quota_exceeded');
  });

  it('records critic verdict via setCritic and increments regen attempts on retry', async () => {
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        const path = storage.write({
          seriesId: 'sr_1',
          kind: 'scene_keyframe_start',
          ownerId: 'scn_001',
          data: Buffer.from(req.seed?.toString() ?? 'x'),
        });
        return { imagePath: path, prompt: req.prompt, provider: 'rec' };
      },
    };
    let i = 0;
    const critic: CriticAgent = {
      defaultThreshold: 7,
      async evaluate(): Promise<CriticVerdict> {
        i += 1;
        return i === 1
          ? { score: 5, passed: false, issues: ['wrong outfit'], suggestion: 'use red armor' }
          : { score: 9, passed: true, issues: [] };
      },
    };
    const svc = new KeyframeService({
      adapter,
      storage,
      sink: refSink,
      sceneSink,
      critic,
      seriesId: 'sr_1',
    });
    const r = await svc.renderScene(sceneCtx());
    expect('imagePath' in r).toBe(true);
    if (!('imagePath' in r)) return;
    expect(r.attempts).toBe(2);
    expect(sceneSink.regens).toEqual(['scn_001']);
    expect(sceneSink.critics).toHaveLength(1);
    expect(sceneSink.critics[0]!.passed).toBe(true);
  });

  it('throws when sceneSink missing', async () => {
    const adapter: ImageGenAdapter = {
      provider: 'rec',
      async generateImage(req) {
        return { imagePath: '/tmp/x', prompt: req.prompt, provider: 'rec' };
      },
    };
    const svc = new KeyframeService({ adapter, storage, sink: refSink, seriesId: 'sr_1' });
    await expect(svc.renderScene(sceneCtx())).rejects.toThrow(/requires sceneSink/);
  });
});
