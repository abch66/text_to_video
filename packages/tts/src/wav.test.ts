import { describe, expect, it } from 'vitest';
import { buildWav, estimateSpeechDurationSec } from './wav.js';

describe('buildWav', () => {
  it('produces a valid RIFF/WAVE header for silence', () => {
    const wav = buildWav({ durationSec: 1, signal: 'silence', sampleRate: 24000 });
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.toString('ascii', 12, 16)).toBe('fmt ');
    expect(wav.toString('ascii', 36, 40)).toBe('data');
    // 16-bit mono PCM @ 24000 Hz × 1 sec = 48,000 bytes data
    expect(wav.readUInt32LE(40)).toBe(48_000);
    expect(wav.length).toBe(44 + 48_000);
  });

  it('produces a sine wave when signal=sine', () => {
    const wav = buildWav({ durationSec: 0.5, signal: 'sine', sampleRate: 24000 });
    // first 100 samples should not all be zero
    let nonZero = 0;
    for (let i = 0; i < 100; i++) {
      if (wav.readInt16LE(44 + i * 2) !== 0) nonZero++;
    }
    expect(nonZero).toBeGreaterThan(50);
  });

  it('rounds duration sec to integer sample count', () => {
    const wav = buildWav({ durationSec: 0.5, sampleRate: 24000 });
    // 0.5 × 24000 = 12000 samples × 2 bytes = 24000 bytes data
    expect(wav.readUInt32LE(40)).toBe(24_000);
  });
});

describe('estimateSpeechDurationSec', () => {
  it('approximates duration from word count at 160 WPM', () => {
    const text = 'This is a sentence with eight words exactly here';
    // 9 words / 160 WPM × 60 = 3.375 sec
    const d = estimateSpeechDurationSec(text);
    expect(d).toBeGreaterThan(3);
    expect(d).toBeLessThan(4);
  });

  it('clamps minimum to 0.4s for short inputs', () => {
    expect(estimateSpeechDurationSec('hi')).toBeGreaterThanOrEqual(0.4);
    expect(estimateSpeechDurationSec('')).toBeGreaterThanOrEqual(0.4);
  });

  it('respects custom WPM', () => {
    const text = 'one two three four five six seven eight';
    const slow = estimateSpeechDurationSec(text, 80);
    const fast = estimateSpeechDurationSec(text, 200);
    expect(slow).toBeGreaterThan(fast);
  });
});
