import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VideoStorage } from './video-storage.js';
import { KlingStubAdapter, Veo3StubAdapter } from './kling-stub.js';

describe('KlingStubAdapter', () => {
  let storage: VideoStorage;
  let startFrame: string;
  let endFrame: string;

  beforeEach(() => {
    const root = mkdtempSync(join(tmpdir(), 'vg-stub-'));
    storage = new VideoStorage({ rootDir: root });
    startFrame = join(root, 'start.png');
    endFrame = join(root, 'end.png');
    writeFileSync(startFrame, Buffer.from([0x89, 0x50]));
    writeFileSync(endFrame, Buffer.from([0x89, 0x50]));
  });

  it('writes a non-empty mp4 and returns metadata with provider=kling', async () => {
    const adapter = new KlingStubAdapter(storage, { ownerId: 'sc_001', seriesId: 'sr_a' });
    const out = await adapter.generateVideo({
      prompt: 'dolly in toward Lạc Nam',
      startFramePath: startFrame,
      endFramePath: endFrame,
      durationSec: 5,
    });
    expect(out.provider).toBe('kling');
    expect(out.durationSec).toBe(5);
    expect(out.creditsUsed).toBe(5);
    expect(out.videoPath.endsWith('sc_001.mp4')).toBe(true);
    expect(statSync(out.videoPath).size).toBeGreaterThan(0);
  });

  it('is deterministic per (prompt, frames, duration)', async () => {
    const adapter = new KlingStubAdapter(storage, { ownerId: 'sc_002', seriesId: 'sr_a' });
    const a = await adapter.generateVideo({
      prompt: 'p',
      startFramePath: startFrame,
      durationSec: 5,
    });
    const b = await adapter.generateVideo({
      prompt: 'p',
      startFramePath: startFrame,
      durationSec: 5,
    });
    expect(a.seed).toBe(b.seed);
    expect(statSync(a.videoPath).size).toBe(statSync(b.videoPath).size);
  });

  it('throws when start frame is missing', async () => {
    const adapter = new KlingStubAdapter(storage, { ownerId: 'sc_003', seriesId: 'sr_a' });
    await expect(
      adapter.generateVideo({
        prompt: 'p',
        startFramePath: '/no/such/frame.png',
        durationSec: 5,
      }),
    ).rejects.toThrow(/startFramePath not found/);
  });

  it('throws when end frame is set but missing', async () => {
    const adapter = new KlingStubAdapter(storage, { ownerId: 'sc_004', seriesId: 'sr_a' });
    await expect(
      adapter.generateVideo({
        prompt: 'p',
        startFramePath: startFrame,
        endFramePath: '/no/such/end.png',
        durationSec: 5,
      }),
    ).rejects.toThrow(/endFramePath not found/);
  });

  it('honors caller-provided seed and creditsPerCall', async () => {
    const adapter = new KlingStubAdapter(storage, {
      ownerId: 'sc_005',
      seriesId: 'sr_a',
      creditsPerCall: 12,
    });
    const out = await adapter.generateVideo({
      prompt: 'p',
      startFramePath: startFrame,
      durationSec: 5,
      seed: 99,
    });
    expect(out.seed).toBe(99);
    expect(out.creditsUsed).toBe(12);
  });
});

describe('Veo3StubAdapter', () => {
  it('writes mp4 and reports provider=veo3 with default cost 10', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vg-veo3-'));
    const storage = new VideoStorage({ rootDir: root });
    const startFrame = join(root, 'start.png');
    writeFileSync(startFrame, Buffer.from([0x89, 0x50]));
    const adapter = new Veo3StubAdapter(storage, { ownerId: 'sc_v3', seriesId: 'sr_a' });
    const out = await adapter.generateVideo({
      prompt: 'p',
      startFramePath: startFrame,
      durationSec: 5,
    });
    expect(out.provider).toBe('veo3');
    expect(out.creditsUsed).toBe(10);
    expect(out.videoPath.endsWith('sc_v3.mp4')).toBe(true);
  });
});
