// PassthroughAdapter — returns the source video unchanged. Used for 2D/3D
// visual modes where lipsync models trained on photoreal faces would degrade
// the image. Also used as a graceful fallback when LatentSync isn't installed.

import { copyFileSync, existsSync } from 'node:fs';
import { dirname, join, parse } from 'node:path';
import { mkdirSync } from 'node:fs';
import type { LipsyncAdapter, LipsyncRequest, LipsyncResult, LipsyncProvider } from './types.js';

export class PassthroughAdapter implements LipsyncAdapter {
  readonly provider: LipsyncProvider = 'passthrough';

  async process(req: LipsyncRequest): Promise<LipsyncResult> {
    if (req.outputPath && req.outputPath !== req.videoPath) {
      const dir = dirname(req.outputPath);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      copyFileSync(req.videoPath, req.outputPath);
      return {
        videoPath: req.outputPath,
        provider: this.provider,
        bypassed: true,
        reason: 'lipsync disabled for non-live-action visual modes',
      };
    }
    return {
      videoPath: req.videoPath,
      provider: this.provider,
      bypassed: true,
      reason: 'lipsync disabled for non-live-action visual modes',
    };
  }
}

export function deriveLipsyncOutputPath(videoPath: string): string {
  const p = parse(videoPath);
  return join(p.dir, `${p.name}__lipsync${p.ext}`);
}
