/**
 * Public types cho image-generation layer (M6).
 *
 * - `ImageGenAdapter`: contract của một provider sinh ảnh (Banana, Imagen, ...).
 * - `CriticAgent`: chấm chất lượng ảnh đã sinh.
 * - `ImageStorage`: nơi lưu ảnh trên đĩa, không phụ thuộc DB.
 *
 * Renderer/orchestrator (M6.2+) sẽ wire 3 thằng này lại với memory layer.
 */

export type ImageKind =
  | 'setting_reference' // 5 góc bối cảnh
  | 'character_sheet' // sheet front/side cho nhân vật
  | 'scene_keyframe_start'
  | 'scene_keyframe_end';

export interface ImageGenRequest {
  /** Prompt mô tả nội dung ảnh, đã merge persona/style/setting context. */
  prompt: string;
  /** Negative prompt (optional). */
  negativePrompt?: string;
  /** Seed để reproducible. Adapter có thể bỏ qua nếu provider không support. */
  seed?: number;
  /** Aspect ratio gợi ý. Mặc định '16:9'. */
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
  /** Reference images (đường dẫn local) — adapter có thể upload làm style ref. */
  referenceImagePaths?: string[];
}

export interface ImageGenResult {
  /** Đường dẫn tuyệt đối của file PNG/JPG đã ghi xuống đĩa. */
  imagePath: string;
  /** Prompt đã thực sự gửi đến provider (sau khi adapter có thể clean up). */
  prompt: string;
  /** Seed cuối cùng (nếu provider trả lại hoặc adapter tự sinh). */
  seed?: number;
  /** Provider name, ví dụ 'banana'. */
  provider: string;
  /** Account id từ AccountPool (nếu adapter được wire vào pool). */
  accountId?: string;
  /** Số credit đã tiêu (nếu adapter biết — Banana = 0). */
  cost?: number;
  /** Metadata adapter-specific (model, response id, ...). */
  metadata?: Record<string, unknown>;
}

export interface ImageGenAdapter {
  readonly provider: string;
  generateImage(req: ImageGenRequest, opts?: { outputPath: string }): Promise<ImageGenResult>;
}

// ─── Critic ──────────────────────────────────────────────────────────────────

export interface CriticInput {
  /** Đường dẫn ảnh cần chấm. */
  imagePath: string;
  /** Prompt gốc đã dùng để sinh ảnh. */
  prompt: string;
  /** Mô tả expectation chi tiết (optional, vd 'mặc giáp đỏ, tóc bạc'). */
  expectation?: string;
  /** Loại ảnh — critic có thể dùng để chọn rubric. */
  kind?: ImageKind;
}

export interface CriticVerdict {
  /** Score 0.0–10.0. */
  score: number;
  /** Có pass threshold không (caller cấu hình threshold). */
  passed: boolean;
  /** Lý do/lỗi cụ thể (tối đa 5 mục). */
  issues: string[];
  /** Suggestion sửa prompt (optional). */
  suggestion?: string;
}

export interface CriticAgent {
  /** Threshold pass mặc định, có thể override per-call. */
  readonly defaultThreshold: number;
  evaluate(input: CriticInput, opts?: { threshold?: number }): Promise<CriticVerdict>;
}

// ─── Storage ────────────────────────────────────────────────────────────────

export interface ImageStorageConfig {
  /** Thư mục root, ví dụ `~/.config/TextVideo/data/images`. */
  rootDir: string;
}

export interface ImageStorageWriteRequest {
  seriesId: string;
  kind: ImageKind;
  /** Một id ổn định để đặt tên file (vd. settingId, sceneId, refId). */
  ownerId: string;
  /** Suffix tuỳ chọn (vd. 'wide', 'gate'). Sẽ chèn trước extension. */
  suffix?: string;
  /** Buffer hoặc base64 data URL. */
  data: Buffer | string;
  /** Extension (mặc định 'png'). */
  ext?: 'png' | 'jpg' | 'jpeg' | 'webp';
}
