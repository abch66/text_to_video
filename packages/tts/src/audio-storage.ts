import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface AudioStorageConfig {
  /** Absolute path; created on first use. */
  rootDir: string;
}

export interface AudioStorageWriteRequest {
  seriesId: string;
  /** scene_audio | dialogue | narration */
  kind: 'scene_audio' | 'dialogue' | 'narration';
  ownerId: string;
  suffix?: string;
  data: Buffer | string; // Buffer | base64 data URL | raw base64
  ext?: 'wav' | 'mp3';
}

/**
 * Filesystem layout (mirrors VideoStorage):
 *
 *   <rootDir>/<seriesId>/<kind>/<ownerId>[__<suffix>].<ext>
 */
export class AudioStorage {
  constructor(private readonly cfg: AudioStorageConfig) {
    if (!existsSync(cfg.rootDir)) mkdirSync(cfg.rootDir, { recursive: true });
  }

  private dirFor(seriesId: string, kind: AudioStorageWriteRequest['kind']): string {
    const dir = join(this.cfg.rootDir, seriesId, kind);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  pathFor(req: Omit<AudioStorageWriteRequest, 'data'>): string {
    const ext = req.ext ?? 'wav';
    const base = req.suffix ? `${req.ownerId}__${req.suffix}` : req.ownerId;
    return join(this.dirFor(req.seriesId, req.kind), `${base}.${ext}`);
  }

  write(req: AudioStorageWriteRequest): string {
    const target = this.pathFor(req);
    const buf = toBuffer(req.data);
    writeFileSync(target, buf);
    return target;
  }

  read(path: string): Buffer {
    return readFileSync(path);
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
