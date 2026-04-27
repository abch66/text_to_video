import { describe, expect, it, beforeEach } from 'vitest';
import {
  _setFfmpegPathForTesting,
  isFfmpegAvailable,
  resolveFfmpegPath,
} from './ffmpeg-bin.js';

describe('resolveFfmpegPath', () => {
  beforeEach(() => {
    _setFfmpegPathForTesting(undefined as unknown as null);
  });

  it('returns the injected path when set via test seam', () => {
    _setFfmpegPathForTesting('/fake/ffmpeg');
    expect(resolveFfmpegPath()).toBe('/fake/ffmpeg');
  });

  it('throws when no ffmpeg is found and seam is null', () => {
    _setFfmpegPathForTesting(null);
    expect(() => resolveFfmpegPath()).toThrow(/ffmpeg not found/);
    expect(isFfmpegAvailable()).toBe(false);
  });
});
