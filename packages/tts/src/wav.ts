// Minimal WAV (PCM 16-bit mono) writer. No external deps so the stub can run
// during unit tests without ffmpeg installed.
//
// The output is a fully valid RIFF/WAVE file accepted by ffmpeg, ffprobe,
// browser <audio>, and most media players.

export interface WavOptions {
  sampleRate?: number; // default 24000 (matches ElevenLabs free tier)
  durationSec: number;
  /** 'silence' = zeros, 'sine' = simple beep so user can verify the audio exists. */
  signal?: 'silence' | 'sine';
  /** Frequency for sine wave (default 220 Hz, low and unobtrusive). */
  frequencyHz?: number;
  /** Amplitude 0..1 (default 0.05 = -26 dBFS, very quiet). */
  amplitude?: number;
}

export function buildWav(opts: WavOptions): Buffer {
  const sampleRate = opts.sampleRate ?? 24000;
  const duration = Math.max(0, opts.durationSec);
  const signal = opts.signal ?? 'silence';
  const freq = opts.frequencyHz ?? 220;
  const amp = opts.amplitude ?? 0.05;

  const numSamples = Math.round(duration * sampleRate);
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = numSamples * blockAlign;
  const headerSize = 44;

  const buf = Buffer.alloc(headerSize + dataSize);

  // RIFF header
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');

  // fmt chunk
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(bitsPerSample, 34);

  // data chunk
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  if (signal === 'sine') {
    const max = Math.floor(0x7fff * amp);
    for (let i = 0; i < numSamples; i++) {
      const sample = Math.sin((2 * Math.PI * freq * i) / sampleRate) * max;
      buf.writeInt16LE(Math.round(sample), headerSize + i * 2);
    }
  }
  // signal === 'silence' → buffer already zero-filled by Buffer.alloc.

  return buf;
}

export function estimateSpeechDurationSec(text: string, wpm = 160): number {
  // Rough estimate: tokenise on whitespace, average WPM, clamp to 0.4s minimum
  // so a single-word line still gets a hearable beep.
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0.4;
  const sec = (words / wpm) * 60;
  return Math.max(0.4, sec);
}
