import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { parseLlmJson } from '@textvideo/core';
import type { CriticAgent, CriticInput, CriticVerdict, ImageKind } from './types.js';

/**
 * Provider-agnostic LLM client that the critic talks to. Adapter pattern thay
 * vì hard-code GeminiWebClient để (a) test bằng stub dễ, (b) sau này swap sang
 * Imagen Critic API hoặc OpenAI Vision không cần đổi class.
 */
export interface CriticLlmClient {
  /**
   * Gửi prompt + 1 ảnh dạng base64. Trả lại text response (kỳ vọng JSON).
   *
   * Lý do tách `imageBase64` riêng: Gemini Web hiện chưa hỗ trợ upload ảnh
   * qua API hồn nhiên — caller có thể implement bằng dán ảnh vào prompt
   * hoặc dùng API endpoint chấp nhận multipart.
   */
  sendVisionPrompt(prompt: string, imageBase64: string, opts?: { mime?: string }): Promise<string>;
}

const VerdictSchema = z.object({
  // Cho phép number tự do; clamp ở caller. Tránh fail parse khi LLM nhả 12 / -1.
  score: z.number(),
  issues: z.array(z.string()).default([]),
  suggestion: z.string().optional(),
});

export interface CriticConfig {
  /** Threshold pass mặc định 7.0 (theo spec). Có thể override per-call. */
  threshold?: number;
  /** Số issue tối đa giữ lại (truncate nếu LLM trả nhiều). Mặc định 5. */
  maxIssues?: number;
}

/**
 * GeminiCritic: dùng vision LLM (Gemini hoặc adapter khác) để chấm 1 ảnh.
 *
 * Rubric mặc định ưu tiên 4 trục:
 *  1. Độ trung thành prompt (subject, hành động, bối cảnh khớp).
 *  2. Tính nhất quán với nhân vật (nếu `expectation` có mô tả appearance).
 *  3. Chất lượng kỹ thuật (anatomy, framing, lighting).
 *  4. Bias an toàn (không có watermark, text lạc, artefact rõ).
 *
 * Output format (JSON, schema-validated):
 *   { "score": 0..10, "issues": [...], "suggestion": "..." }
 */
export class GeminiCritic implements CriticAgent {
  readonly defaultThreshold: number;
  private readonly maxIssues: number;

  constructor(
    private readonly client: CriticLlmClient,
    cfg: CriticConfig = {},
  ) {
    this.defaultThreshold = cfg.threshold ?? 7.0;
    this.maxIssues = cfg.maxIssues ?? 5;
  }

  async evaluate(input: CriticInput, opts?: { threshold?: number }): Promise<CriticVerdict> {
    const threshold = opts?.threshold ?? this.defaultThreshold;
    const prompt = buildCriticPrompt(input);
    const imgBase64 = readFileSync(input.imagePath).toString('base64');

    const raw = await this.client.sendVisionPrompt(prompt, imgBase64, { mime: 'image/png' });
    const parsed = parseLlmJson(raw, VerdictSchema);

    const score = clamp(parsed.score, 0, 10);
    const issues = (parsed.issues ?? []).slice(0, this.maxIssues);

    return {
      score,
      passed: score >= threshold,
      issues,
      suggestion: parsed.suggestion,
    };
  }
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function buildCriticPrompt(input: CriticInput): string {
  const rubric = rubricFor(input.kind);
  return [
    'Bạn là Critic Agent chấm chất lượng ảnh do AI sinh ra cho phim Việt Nam.',
    '',
    `## Prompt gốc đã sinh ảnh\n${input.prompt}`,
    input.expectation ? `\n## Yêu cầu cụ thể\n${input.expectation}` : '',
    '',
    `## Rubric (loại ảnh: ${input.kind ?? 'general'})`,
    rubric,
    '',
    'Hãy chấm theo thang **0.0 - 10.0** (số thực, 1 chữ số thập phân).',
    'Liệt kê tối đa 5 lỗi cụ thể nếu có, và optional 1 suggestion ngắn gọn.',
    '',
    '## Output (CHÍNH XÁC JSON, không markdown, không text khác)',
    '{',
    '  "score": <number 0-10>,',
    '  "issues": [<string>, ...],',
    '  "suggestion": "<string optional>"',
    '}',
  ]
    .filter(Boolean)
    .join('\n');
}

function rubricFor(kind: ImageKind | undefined): string {
  switch (kind) {
    case 'setting_reference':
      return [
        '- Cảnh đúng atmosphere/era (cổ trang, hiện đại, ...).',
        '- Camera angle khớp tên góc (wide / gate / main_hall / courtyard / night).',
        '- Không có nhân vật rõ mặt (đây là reference bối cảnh, không phải scene).',
        '- Sạch lỗi: không watermark, không chữ AI lạ, không artefact rõ.',
      ].join('\n');
    case 'character_sheet':
      return [
        '- Khớp mô tả appearance (trang phục, tóc, vũ khí, tuổi).',
        '- Đứng tư thế trung lập (front / 3/4) trên nền sạch.',
        '- Anatomy đúng (tay/chân/mặt không méo).',
        '- Một nhân vật duy nhất, không có ai thừa.',
      ].join('\n');
    case 'scene_keyframe_start':
    case 'scene_keyframe_end':
      return [
        '- Khớp camera hint + shot type (wide / medium / close_up / extreme_close_up).',
        '- Nhân vật đúng version (giáp, vũ khí, biểu cảm) khớp expectation.',
        '- Action / dialogue mood đúng (chiến đấu, đau buồn, ngạc nhiên...).',
        '- Bối cảnh đúng (atmosphere, lighting). Không lệch chương / time-of-day.',
      ].join('\n');
    default:
      return [
        '- Khớp prompt và expectation.',
        '- Chất lượng kỹ thuật cao (anatomy, framing, lighting).',
        '- Sạch artefact, không watermark.',
      ].join('\n');
  }
}
