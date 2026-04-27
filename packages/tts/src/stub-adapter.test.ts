import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AudioStorage } from './audio-storage.js';
import { StubTtsAdapter } from './stub-adapter.js';

describe('StubTtsAdapter', () => {
  let tmp: string;
  let storage: AudioStorage;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'tts-stub-'));
    storage = new AudioStorage({ rootDir: tmp });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('writes a non-empty WAV at the expected duration', async () => {
    const adapter = new StubTtsAdapter(storage, {
      seriesId: 'series_a',
      ownerId: 'scene_1',
    });
    const result = await adapter.generate({
      text: 'hello world',
      expectedDurationSec: 1.5,
    });
    expect(result.provider).toBe('stub');
    expect(result.durationSec).toBe(1.5);
    expect(result.audioPath).toContain('series_a');
    expect(result.audioPath).toMatch(/\.wav$/);
    const stat = statSync(result.audioPath);
    // 1.5 sec × 24000 Hz × 2 bytes ~= 72,000 + 44 byte header
    expect(stat.size).toBeGreaterThan(70_000);
    expect(stat.size).toBeLessThan(75_000);
  });

  it('falls back to estimate when expectedDurationSec is missing', async () => {
    const adapter = new StubTtsAdapter(storage, {
      seriesId: 'series_a',
      ownerId: 'scene_2',
    });
    const result = await adapter.generate({ text: 'hi' });
    expect(result.durationSec).toBeGreaterThanOrEqual(0.4);
  });
});
