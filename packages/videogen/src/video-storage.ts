import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface VideoStorageConfig {
  /** Absolute path; service will create on first use. */
  rootDir: string;
}

export interface VideoStorageWriteRequest {
  seriesId: string;
  /** scene_video | preview | etc. Free-form to mirror ImageStorage. */
  kind: 'scene_video' | 'scene_preview';
  ownerId: string;
  suffix?: string;
  data: Buffer | string; // Buffer | base64 data URL | raw base64
  ext?: 'mp4' | 'webm';
}

/**
 * Filesystem layout (mirrors ImageStorage):
 *
 *   <rootDir>/<seriesId>/<kind>/<ownerId>[__<suffix>].<ext>
 *
 * Examples:
 *   ~/.config/TextVideo/data/videos/sr_abc/scene_video/sc_001.mp4
 *   ~/.config/TextVideo/data/videos/sr_abc/scene_preview/sc_001__thumb.mp4
 */
export class VideoStorage {
  constructor(private readonly cfg: VideoStorageConfig) {
    if (!existsSync(cfg.rootDir)) mkdirSync(cfg.rootDir, { recursive: true });
  }

  private dirFor(seriesId: string, kind: VideoStorageWriteRequest['kind']): string {
    const dir = join(this.cfg.rootDir, seriesId, kind);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  pathFor(req: Omit<VideoStorageWriteRequest, 'data'>): string {
    const ext = req.ext ?? 'mp4';
    const base = req.suffix ? `${req.ownerId}__${req.suffix}` : req.ownerId;
    return join(this.dirFor(req.seriesId, req.kind), `${base}.${ext}`);
  }

  write(req: VideoStorageWriteRequest): string {
    const target = this.pathFor(req);
    const buf = toBuffer(req.data);
    writeFileSync(target, buf);
    return target;
  }

  read(path: string): Buffer {
    return readFileSync(path);
  }

  readAsDataUrl(path: string, mime = 'video/mp4'): string {
    const buf = readFileSync(path);
    return `data:${mime};base64,${buf.toString('base64')}`;
  }
}

function toBuffer(data: Buffer | string): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data.startsWith('data:')) {
    const idx = data.indexOf(',');
    if (idx === -1) throw new Error('Invalid data URL');
    return Buffer.from(data.slice(idx + 1), 'base64');
  }
  return Buffer.from(data, 'base64');
}
