// composeFinal — concatenate per-scene videos (+ per-scene audio) into a
// single MP4 using a two-stage ffmpeg pipeline:
//
//   1) Normalise each scene to the target resolution / fps / SAR / pixel
//      format. If a separate audioPath is provided we splice it in instead
//      of using the embedded audio.
//   2) Concat the normalised intermediates with the demuxer.
//
// The two-stage approach is much more robust than a single complex_filter
// graph (sources with mismatched fps/SAR break concat unless re-encoded
// first). It also keeps memory low for long stories.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runFfmpeg } from './run.js';
import type { AspectRatio, CompositorOptions, CompositorResult, CompositorScene } from './types.js';

const ASPECT_RATIO_MAP: Record<AspectRatio, [number, number]> = {
  '16:9': [16, 9],
  '9:16': [9, 16],
  '1:1': [1, 1],
};

function dimsForAspect(width: number, ratio: AspectRatio): { w: number; h: number } {
  const [rw, rh] = ASPECT_RATIO_MAP[ratio];
  // Force even dims (libx264 requires multiple-of-2).
  const w = width % 2 === 0 ? width : width + 1;
  const h = Math.round((width * rh) / rw);
  return { w, h: h % 2 === 0 ? h : h + 1 };
}

export async function composeFinal(
  scenes: CompositorScene[],
  opts: CompositorOptions,
): Promise<CompositorResult> {
  if (scenes.length === 0) throw new Error('composeFinal: at least one scene required');

  const aspect: AspectRatio = opts.aspectRatio ?? '16:9';
  const width = opts.width ?? 1280;
  const fps = opts.fps ?? 24;
  const { w, h } = dimsForAspect(width, aspect);
  const crossfadeSec = Math.max(0, opts.crossfadeSec ?? 0);

  const outDir = dirname(opts.outputPath);
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  const work = mkdtempSync(join(tmpdir(), 'textvideo-compose-'));
  const normalised: string[] = [];
  let totalHint = 0;

  try {
    // Stage 1 — normalise each scene.
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i]!;
      const out = join(work, `s_${i.toString().padStart(4, '0')}.mp4`);
      await normaliseScene(sc, out, { w, h, fps, ffmpegPath: opts.ffmpegPath });
      normalised.push(out);
      if (sc.durationSec) totalHint += sc.durationSec;
    }

    // Optional intro/outro normalisation too.
    let intro: string | null = null;
    let outro: string | null = null;
    if (opts.introPath && existsSync(opts.introPath)) {
      intro = join(work, 'intro.mp4');
      await normaliseScene({ id: 'intro', videoPath: opts.introPath }, intro, {
        w,
        h,
        fps,
        ffmpegPath: opts.ffmpegPath,
      });
    }
    if (opts.outroPath && existsSync(opts.outroPath)) {
      outro = join(work, 'outro.mp4');
      await normaliseScene({ id: 'outro', videoPath: opts.outroPath }, outro, {
        w,
        h,
        fps,
        ffmpegPath: opts.ffmpegPath,
      });
    }

    // Stage 2 — concat (with optional crossfade between body scenes).
    const body =
      crossfadeSec > 0 && normalised.length > 1
        ? await concatWithCrossfade(normalised, crossfadeSec, work, opts)
        : await concatDemuxer([...(intro ? [intro] : []), ...normalised, ...(outro ? [outro] : [])], work, opts);

    // If we built body via crossfade, prepend intro / append outro via demuxer.
    let finalSrc = body;
    if (crossfadeSec > 0 && (intro || outro)) {
      const stitched = await concatDemuxer(
        [...(intro ? [intro] : []), body, ...(outro ? [outro] : [])],
        work,
        { ...opts, outputPath: join(work, 'stitched.mp4') },
      );
      finalSrc = stitched;
    }

    if (finalSrc !== opts.outputPath) {
      // Move final into place via ffmpeg copy (cheap re-mux, ensures faststart).
      await runFfmpeg(
        ['-y', '-i', finalSrc, '-c', 'copy', '-movflags', '+faststart', opts.outputPath],
        { binPath: opts.ffmpegPath, onProgress: opts.onProgress, timeoutMs: opts.timeoutMs },
      );
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  return {
    outputPath: opts.outputPath,
    scenesUsed: scenes.length,
    totalDurationSecHint: totalHint,
  };
}

async function normaliseScene(
  sc: CompositorScene,
  outPath: string,
  cfg: { w: number; h: number; fps: number; ffmpegPath?: string; onProgress?: CompositorOptions['onProgress'] },
): Promise<void> {
  // Layout inputs as: [0] = video, [1] = audio (real or synthesised silence).
  // Then -map 0:v:0 + -map 1:a:0 always works.
  const args: string[] = ['-y', '-i', sc.videoPath];
  const silenceDur = String(Math.max(0.1, sc.durationSec ?? 5));
  if (sc.audioPath) {
    args.push('-i', sc.audioPath);
  } else {
    args.push(
      '-f',
      'lavfi',
      '-t',
      silenceDur,
      '-i',
      'anullsrc=channel_layout=stereo:sample_rate=48000',
    );
  }
  args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
  args.push(
    '-vf',
    `scale=${cfg.w}:${cfg.h}:force_original_aspect_ratio=decrease,pad=${cfg.w}:${cfg.h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${cfg.fps}`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    outPath,
  );
  await runFfmpeg(args, { binPath: cfg.ffmpegPath, onProgress: cfg.onProgress });
}

async function concatDemuxer(parts: string[], work: string, opts: CompositorOptions): Promise<string> {
  const listFile = join(work, `list_${Date.now()}.txt`);
  writeFileSync(listFile, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'));
  const out = opts.outputPath.startsWith(work) ? opts.outputPath : join(work, 'body.mp4');
  await runFfmpeg(
    ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', out],
    { binPath: opts.ffmpegPath, onProgress: opts.onProgress, timeoutMs: opts.timeoutMs },
  );
  return out;
}

async function concatWithCrossfade(
  parts: string[],
  fadeSec: number,
  work: string,
  opts: CompositorOptions,
): Promise<string> {
  // ffmpeg xfade chain: build a complex filter with N-1 xfade transitions.
  // We need to know each clip's duration. Use ffprobe via the bin path.
  // For simplicity in this build (and to keep the dep surface small), we
  // approximate offsets using durations provided by clip lengths via
  // ffmpeg's `-t` echo: we run a probe on each part.
  const durations: number[] = [];
  for (const p of parts) {
    durations.push(await probeDurationSec(p, opts.ffmpegPath));
  }

  const inputs: string[] = [];
  for (const p of parts) {
    inputs.push('-i', p);
  }

  // Build filter graph: chain xfade across video, acrossfade across audio.
  const nodes: string[] = [];
  let prevV = '[0:v]';
  let prevA = '[0:a]';
  let cumOffset = durations[0]! - fadeSec;

  for (let i = 1; i < parts.length; i++) {
    const vOut = `[v${i}]`;
    const aOut = `[a${i}]`;
    nodes.push(`${prevV}[${i}:v]xfade=transition=fade:duration=${fadeSec}:offset=${cumOffset.toFixed(3)}${vOut}`);
    nodes.push(`${prevA}[${i}:a]acrossfade=d=${fadeSec}${aOut}`);
    prevV = vOut;
    prevA = aOut;
    cumOffset += durations[i]! - fadeSec;
  }

  const out = join(work, 'body_xfade.mp4');
  const filter = nodes.join(';');

  await runFfmpeg(
    [
      '-y',
      ...inputs,
      '-filter_complex',
      filter,
      '-map',
      prevV,
      '-map',
      prevA,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '23',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      out,
    ],
    { binPath: opts.ffmpegPath, onProgress: opts.onProgress, timeoutMs: opts.timeoutMs },
  );
  return out;
}

async function probeDurationSec(path: string, ffmpegPath?: string): Promise<number> {
  // ffmpeg-static does NOT bundle ffprobe, so fall back to using `ffmpeg -i`
  // which prints duration to stderr. We use a tiny -t 0.001 -f null dance.
  const { spawn } = await import('node:child_process');
  const bin = ffmpegPath ?? (await import('./ffmpeg-bin.js')).resolveFfmpegPath();
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, ['-hide_banner', '-i', path], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf8');
    });
    proc.on('close', () => {
      const m = /Duration: (\d{2}):(\d{2}):(\d{2}\.\d+)/.exec(stderr);
      if (!m) {
        // Some inputs don't print Duration — fall back to 5s.
        resolve(5);
        return;
      }
      const h = Number(m[1]),
        mn = Number(m[2]),
        s = Number(m[3]);
      resolve(h * 3600 + mn * 60 + s);
    });
    proc.on('error', reject);
  });
}
