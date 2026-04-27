import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ImageKind, ImageStorageConfig, ImageStorageWriteRequest } from './types.js';

/**
 * Layout đĩa:
 *
 *   <rootDir>/<seriesId>/<kind>/<ownerId>[__<suffix>].<ext>
 *
 * Ví dụ:
 *   ~/.config/TextVideo/data/images/sr_abc/setting_reference/ref_lacgia__wide.png
 *   ~/.config/TextVideo/data/images/sr_abc/scene_keyframe_start/sc_001.png
 *
 * Layout có chủ đích phẳng-2-cấp để dễ sync / reset / xoá theo series mà không
 * cần parse DB. Khi xoá series chỉ cần `rm -rf <rootDir>/<seriesId>`.
 */
export class ImageStorage {
  constructor(private readonly cfg: ImageStorageConfig) {
    if (!existsSync(cfg.rootDir)) mkdirSync(cfg.rootDir, { recursive: true });
  }

  private dirFor(seriesId: string, kind: ImageKind): string {
    const dir = join(this.cfg.rootDir, seriesId, kind);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  pathFor(req: Omit<ImageStorageWriteRequest, 'data'>): string {
    const ext = req.ext ?? 'png';
    const base = req.suffix ? `${req.ownerId}__${req.suffix}` : req.ownerId;
    return join(this.dirFor(req.seriesId, req.kind), `${base}.${ext}`);
  }

  /**
   * Ghi ảnh xuống đĩa và trả lại đường dẫn tuyệt đối.
   * Chấp nhận Buffer hoặc base64 data URL (`data:image/png;base64,...`) hoặc base64 raw.
   */
  write(req: ImageStorageWriteRequest): string {
    const target = this.pathFor(req);
    const buf = toBuffer(req.data);
    writeFileSync(target, buf);
    return target;
  }

  read(path: string): Buffer {
    return readFileSync(path);
  }

  /**
   * Đọc file và trả lại data URL (base64) — tiện cho renderer hiển thị
   * qua <img src="...">. Không cache; caller tự cache nếu cần.
   */
  readAsDataUrl(path: string, mime: string = 'image/png'): string {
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
