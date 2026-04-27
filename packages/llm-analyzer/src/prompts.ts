import type { VisualMode } from '@textvideo/core';
import { VISUAL_MODE_PRESETS } from '@textvideo/core';

/**
 * Pass 1 — Story Bible: trích context toàn cục (nhân vật, bối cảnh, motif).
 * Output JSON theo StoryBibleSchema (zod).
 */
export function buildStoryBiblePrompt(args: {
  sourceText: string;
  visualMode: VisualMode;
  styleId: string;
  language?: string;
}): string {
  const lang = args.language ?? 'tiếng Việt';
  const preset = VISUAL_MODE_PRESETS[args.visualMode];
  const style = preset.styles.find((s) => s.id === args.styleId) ?? preset.styles[0]!;
  const styleHint = preset.storyBibleHint;

  return `Bạn là biên kịch chuyên nghiệp. Hãy đọc TOÀN BỘ truyện ${lang} dưới đây và trích xuất "Story Bible" — từ điển nhân vật, bối cảnh, motif xuyên suốt — để các cảnh sau giữ tính nhất quán.

PHONG CÁCH HÌNH ẢNH: ${preset.label} → ${style.label}.
GỢI Ý NGOẠI HÌNH: ${styleHint}

YÊU CẦU OUTPUT (chỉ JSON, không markdown, không text giải thích):
{
  "title": "tiêu đề ngắn của truyện (≤ 60 ký tự)",
  "logline": "1 câu tóm tắt (≤ 200 ký tự)",
  "synopsis": "tóm tắt 2-3 câu",
  "themes": ["chủ đề 1", "chủ đề 2"],
  "characters": [
    {
      "name": "Tên nhân vật",
      "role": "protagonist | antagonist | supporting | background",
      "description": "mô tả chi tiết tính cách và xuất thân (1-2 câu)",
      "appearance": "mô tả ngoại hình CỤ THỂ (tuổi, giới tính, chiều cao, kiểu tóc, màu mắt, trang phục đặc trưng) — phù hợp phong cách ${style.label}",
      "voiceHint": "gợi ý giọng (trầm/cao/khàn/nhẹ nhàng/tuổi)"
    }
  ],
  "settings": [
    {
      "name": "Tên bối cảnh (vd 'Quán trọ', 'Núi Hoa Sơn')",
      "description": "mô tả không gian (1-2 câu)",
      "atmosphere": "không khí (u tối/ấm áp/căng thẳng/yên bình)"
    }
  ],
  "motifs": ["motif 1 (vd: 'mưa bão', 'ánh trăng')", "motif 2"]
}

GIỚI HẠN:
- Tối đa 30 nhân vật. Nếu nhiều hơn, gom các nhân vật phụ ít xuất hiện vào "background".
- Tối đa 20 bối cảnh.
- Mọi tên giữ nguyên tiếng Việt.

TRUYỆN:
"""
${args.sourceText}
"""

Chỉ trả JSON object trên, không kèm bất cứ text nào khác.`;
}

/**
 * Pass 2 — Scene extraction: chia truyện thành các cảnh, tham chiếu Story Bible.
 */
export function buildSceneExtractionPrompt(args: {
  sourceText: string;
  storyBibleJson: string;
  visualMode: VisualMode;
  styleId: string;
  maxScenes?: number;
}): string {
  const preset = VISUAL_MODE_PRESETS[args.visualMode];
  const style = preset.styles.find((s) => s.id === args.styleId) ?? preset.styles[0]!;
  const max = args.maxScenes ?? 60;

  return `Bạn là đạo diễn cắt cảnh. Dùng Story Bible dưới đây làm GỐC THAM CHIẾU và chia truyện thành các cảnh tuần tự.

PHONG CÁCH: ${preset.label} → ${style.label} (mô tả ngắn gọn cảnh phải khớp).

STORY BIBLE (JSON):
${args.storyBibleJson}

YÊU CẦU OUTPUT (chỉ JSON, không markdown):
{
  "scenes": [
    {
      "index": 1,
      "settingName": "Tên bối cảnh — PHẢI khớp 1 trong settings của Story Bible",
      "characterNames": ["Tên nhân vật xuất hiện — PHẢI khớp characters của Story Bible"],
      "summary": "tóm tắt cảnh 1 câu",
      "actionDescription": "mô tả hành động/chuyển động trong cảnh (≤ 200 ký tự, phù hợp tạo video 5-10s)",
      "dialogues": [
        {
          "characterName": "Tên — phải khớp characters",
          "text": "câu thoại tiếng Việt (≤ 80 ký tự, đọc tự nhiên trong 5-7s)"
        }
      ],
      "narration": "lời dẫn của người kể (nếu có; null nếu không) — phù hợp truyện chữ chuyển video",
      "estimatedDurationSec": 5,
      "moodHint": "không khí cảnh (vd 'căng thẳng', 'lãng mạn')"
    }
  ]
}

QUY TẮC:
- Tối đa ${max} cảnh.
- Mỗi cảnh dài 5-10 giây thời lượng video → action ngắn gọn, không nhồi nhiều hành động.
- Nếu cảnh không có thoại → "dialogues": [] và dùng "narration".
- "settingName" và "characterName" PHẢI tồn tại trong Story Bible (không tự bịa).
- Cảnh phải tuần tự, đánh số "index" 1..N.
- KHÔNG copy nguyên văn truyện; tóm tắt và mô tả hành động.

TRUYỆN GỐC (để tham chiếu):
"""
${args.sourceText}
"""

Chỉ trả JSON object trên, không kèm bất cứ text nào khác.`;
}
