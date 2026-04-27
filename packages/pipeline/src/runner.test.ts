import { describe, expect, it } from 'vitest';
import { PipelineRunner, type PipelineSceneInput } from './runner.js';

function makeScene(id: string, idx: number, partial?: Partial<PipelineSceneInput>): PipelineSceneInput {
  return {
    sceneId: id,
    orderIndex: idx,
    title: `S${id}`,
    durationHintSec: 5,
    visualMode: '2d',
    keyframeStartPath: null,
    keyframeEndPath: null,
    videoPath: null,
    audioPath: null,
    finalScenePath: null,
    ...partial,
  };
}

describe('PipelineRunner', () => {
  it('runs all stages in order for a clean scene', async () => {
    const calls: string[] = [];
    const events: string[] = [];

    const runner = new PipelineRunner({
      outputPath: '/tmp/out.mp4',
      scenes: [makeScene('s1', 0)],
      keyframe: async (sc, kind) => {
        calls.push(`kf:${kind}`);
        return { path: `/tmp/${sc.sceneId}-${kind}.png` };
      },
      video: async (sc) => {
        calls.push('video');
        return { path: `/tmp/${sc.sceneId}.mp4` };
      },
      audio: async (sc) => {
        calls.push('audio');
        return { path: `/tmp/${sc.sceneId}.wav`, durationSec: 5 };
      },
      lipsync: async (sc, ctx) => {
        calls.push('lipsync');
        return { path: ctx.videoPath, bypassed: true };
      },
      compose: async (scenes, out) => {
        calls.push(`compose:${scenes.length}`);
        return { outputPath: out };
      },
      hooks: {
        onEvent: (e) => events.push(e.type),
      },
    });

    const result = await runner.run();
    expect(calls).toEqual(['kf:start', 'kf:end', 'video', 'audio', 'lipsync', 'compose:1']);
    expect(result.outputPath).toBe('/tmp/out.mp4');
    expect(result.scenesRendered).toBe(1);
    expect(events[0]).toBe('pipeline_start');
    expect(events).toContain('pipeline_done');
  });

  it('skips stages when scene already has paths', async () => {
    const calls: string[] = [];
    const runner = new PipelineRunner({
      outputPath: '/tmp/out.mp4',
      scenes: [
        makeScene('s1', 0, {
          keyframeStartPath: '/k1.png',
          keyframeEndPath: '/k2.png',
          videoPath: '/v1.mp4',
          audioPath: '/a1.wav',
          finalScenePath: '/f1.mp4',
        }),
      ],
      keyframe: async () => {
        calls.push('kf');
        return { path: 'unused' };
      },
      video: async () => {
        calls.push('video');
        return { path: 'unused' };
      },
      audio: async () => {
        calls.push('audio');
        return { path: 'unused', durationSec: 0 };
      },
      lipsync: async () => {
        calls.push('lipsync');
        return { path: 'unused', bypassed: false };
      },
      compose: async (scenes, out) => {
        calls.push(`compose:${scenes.length}`);
        return { outputPath: out };
      },
    });
    const result = await runner.run();
    // every per-scene stage skipped → only compose runs
    expect(calls).toEqual(['compose:1']);
    expect(result.scenesRendered).toBe(1);
  });

  it('forces regeneration when forceRegenerate=true', async () => {
    const calls: string[] = [];
    const runner = new PipelineRunner({
      outputPath: '/tmp/out.mp4',
      scenes: [
        makeScene('s1', 0, {
          keyframeStartPath: '/k1.png',
          keyframeEndPath: '/k2.png',
          videoPath: '/v1.mp4',
          audioPath: '/a1.wav',
        }),
      ],
      forceRegenerate: true,
      keyframe: async (sc, kind) => {
        calls.push(`kf:${kind}`);
        return { path: `/new/${kind}.png` };
      },
      video: async () => {
        calls.push('video');
        return { path: '/new/v.mp4' };
      },
      audio: async () => {
        calls.push('audio');
        return { path: '/new/a.wav', durationSec: 5 };
      },
      lipsync: async (_sc, ctx) => {
        calls.push('lipsync');
        return { path: ctx.videoPath, bypassed: true };
      },
      compose: async (scenes, out) => {
        calls.push(`compose:${scenes.length}`);
        return { outputPath: out };
      },
    });
    await runner.run();
    expect(calls).toEqual(['kf:start', 'kf:end', 'video', 'audio', 'lipsync', 'compose:1']);
  });

  it('marks scene as failed but continues to compose other scenes', async () => {
    const events: string[] = [];
    const composeArgs: number[] = [];
    const runner = new PipelineRunner({
      outputPath: '/tmp/out.mp4',
      scenes: [makeScene('s1', 0), makeScene('s2', 1)],
      keyframe: async (sc, kind) => ({ path: `/k/${sc.sceneId}-${kind}.png` }),
      video: async (sc) => {
        if (sc.sceneId === 's1') throw new Error('boom');
        return { path: `/v/${sc.sceneId}.mp4` };
      },
      audio: async (sc) => ({ path: `/a/${sc.sceneId}.wav`, durationSec: 5 }),
      lipsync: async (_sc, ctx) => ({ path: ctx.videoPath, bypassed: true }),
      compose: async (scenes, out) => {
        composeArgs.push(scenes.length);
        return { outputPath: out };
      },
      hooks: { onEvent: (e) => events.push(`${e.type}:${e.stage ?? ''}`) },
    });
    const result = await runner.run();
    expect(composeArgs[0]).toBe(1); // only s2 makes it through
    expect(result.scenesFailed).toBe(1);
    expect(events.some((e) => e.startsWith('scene_stage_failed:video'))).toBe(true);
  });

  it('falls back to source video when lipsync stage fails', async () => {
    const calls: string[] = [];
    const runner = new PipelineRunner({
      outputPath: '/tmp/out.mp4',
      scenes: [makeScene('s1', 0)],
      keyframe: async (sc, kind) => ({ path: `/k/${kind}.png` }),
      video: async (sc) => ({ path: `/v.mp4` }),
      audio: async (sc) => ({ path: `/a.wav`, durationSec: 5 }),
      lipsync: async () => {
        throw new Error('latentsync boom');
      },
      compose: async (scenes, out) => {
        calls.push(`compose:${scenes.length}:${scenes[0]?.videoPath}`);
        return { outputPath: out };
      },
    });
    await runner.run();
    expect(calls[0]).toBe('compose:1:/v.mp4'); // fell back to source video
  });
});
