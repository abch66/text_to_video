import { z } from 'zod';

export const VisualModeSchema = z.enum(['2d', '3d', 'live_action']);
export type VisualMode = z.infer<typeof VisualModeSchema>;

export interface StyleOption {
  id: string;
  label: string;
  styleToken: string;
  negativeToken: string;
}

export interface VisualModePreset {
  label: string;
  description: string;
  defaultStyle: string;
  styles: StyleOption[];
  baseStyleToken: string;
  baseNegativeToken: string;
  storyBibleHint: string;
  preferredKlingModel: 'kling-standard' | 'kling-pro' | 'kling-master';
  lipsyncEnabled: boolean;
  ttsVoiceHint: string;
}

export const VISUAL_MODE_PRESETS: Record<VisualMode, VisualModePreset> = {
  '2d': {
    label: '2D — Hoạt hình',
    description: 'Anime, manga, webtoon. Đường nét rõ, màu phẳng, biểu cảm cường điệu.',
    defaultStyle: 'anime_modern',
    styles: [
      {
        id: 'anime_modern',
        label: 'Anime hiện đại',
        styleToken: 'modern anime, clean lineart, vibrant colors, cel shading',
        negativeToken: 'photoreal, 3d render, realistic skin',
      },
      {
        id: 'anime_classic',
        label: 'Anime cổ 90s',
        styleToken: '90s anime, hand-drawn, film grain, nostalgic color palette',
        negativeToken: 'modern digital, photoreal, 3d',
      },
      {
        id: 'manga_bw',
        label: 'Manga đen trắng',
        styleToken: 'black and white manga, screentones, dynamic ink lines',
        negativeToken: 'color, photoreal, 3d',
      },
      {
        id: 'webtoon',
        label: 'Webtoon',
        styleToken: 'webtoon style, soft colors, digital painting, smooth gradients',
        negativeToken: 'photoreal, 3d render',
      },
      {
        id: 'watercolor',
        label: 'Màu nước',
        styleToken: 'watercolor illustration, soft edges, pastel colors, paper texture',
        negativeToken: 'photoreal, 3d render, sharp digital lines',
      },
      {
        id: 'chibi',
        label: 'Chibi / cute',
        styleToken: 'chibi style, oversized head, cute expressions, soft pastel',
        negativeToken: 'photoreal, realistic proportions, 3d render',
      },
    ],
    baseStyleToken: '2D illustration, consistent character design across all frames',
    baseNegativeToken:
      'photorealistic skin texture, real human, 3D CGI, uncanny valley, live-action footage',
    storyBibleHint:
      'Đây là video PHONG CÁCH HOẠT HÌNH 2D. Khi mô tả ngoại hình nhân vật, hãy suy nghĩ theo phong cách anime/manga: có thể cường điệu màu tóc (xanh, hồng...), đặc điểm trang phục rõ nét, biểu cảm mạnh.',
    preferredKlingModel: 'kling-standard',
    // Fix C7: lipsync model (LatentSync, Wav2Lip) train trên mặt người thật → chạy trên anime sẽ làm méo mặt.
    lipsyncEnabled: false,
    ttsVoiceHint: 'giọng diễn cảm, rõ ràng, tông giọng phù hợp kể chuyện anime',
  },
  '3d': {
    label: '3D — CGI',
    description: 'Pixar, DreamWorks, stylized 3D. Model 3 chiều có thể tích, ánh sáng dựng.',
    defaultStyle: 'pixar',
    styles: [
      {
        id: 'pixar',
        label: 'Pixar',
        styleToken: 'Pixar style 3D animation, soft lighting, warm color palette, expressive eyes',
        negativeToken: '2d drawing, anime lineart, photoreal, live-action',
      },
      {
        id: 'dreamworks',
        label: 'DreamWorks',
        styleToken: 'DreamWorks style 3D, dynamic lighting, bold character shapes',
        negativeToken: '2d drawing, anime lineart, photoreal, live-action',
      },
      {
        id: 'stylized_3d',
        label: '3D cách điệu',
        styleToken: 'stylized 3D render, non-photorealistic, painterly textures',
        negativeToken: 'photoreal, 2d drawing, live-action',
      },
      {
        id: 'claymation',
        label: 'Claymation',
        styleToken: 'claymation style, stop motion look, clay texture, slight imperfections',
        negativeToken: 'photoreal, smooth CGI, 2d drawing',
      },
      {
        id: 'unreal_cinematic',
        label: 'Unreal Cinematic',
        styleToken: 'Unreal Engine cinematic, high detail 3D, dramatic lighting, film look',
        negativeToken: '2d drawing, anime, hand-drawn',
      },
    ],
    baseStyleToken:
      '3D CGI rendering, three-point lighting, consistent character model across all frames',
    baseNegativeToken:
      '2D drawing, flat colors, anime lineart, live-action footage, real human skin pores',
    storyBibleHint:
      'Đây là video PHONG CÁCH 3D CGI (kiểu Pixar/DreamWorks). Mô tả ngoại hình nhân vật có thể cường điệu nhẹ (mắt to hơn, đầu to hơn chút) nhưng vẫn giữ được cảm giác nhân vật 3D có thể tích.',
    preferredKlingModel: 'kling-pro',
    // Fix C7: tương tự 2D — lipsync model không support 3D character. Tắt.
    lipsyncEnabled: false,
    ttsVoiceHint: 'giọng diễn cảm, năng lượng cao, phù hợp phim hoạt hình gia đình',
  },
  live_action: {
    label: 'Người thật — Điện ảnh',
    description: 'Photoreal. Cần lipsync bật vì miệng khớp audio là tối quan trọng.',
    defaultStyle: 'cinematic',
    styles: [
      {
        id: 'cinematic',
        label: 'Điện ảnh',
        styleToken:
          'cinematic photography, shallow depth of field, anamorphic lens, color graded',
        negativeToken: '2d drawing, anime, 3d render, cgi, cartoon',
      },
      {
        id: 'documentary',
        label: 'Tài liệu',
        styleToken: 'documentary style, natural lighting, handheld feel, realistic',
        negativeToken: '2d drawing, anime, 3d render, cgi',
      },
      {
        id: 'vintage_film',
        label: 'Vintage Film',
        styleToken: '70s film stock, grain, warm tones, vintage lens flares',
        negativeToken: 'digital, 2d, anime, 3d render, cgi',
      },
      {
        id: 'modern_drama',
        label: 'TV Drama',
        styleToken: 'modern TV drama, clean cinematography, natural color grade',
        negativeToken: '2d drawing, anime, 3d render, cgi',
      },
      {
        id: 'noir',
        label: 'Noir',
        styleToken: 'film noir, high contrast black and white, hard shadows, venetian blinds',
        negativeToken: 'color, 2d, anime, 3d render, cgi',
      },
      {
        id: 'music_video',
        label: 'Music Video',
        styleToken: 'music video style, stylized color grade, moody lighting, saturated',
        negativeToken: '2d drawing, anime, 3d render, cgi',
      },
    ],
    baseStyleToken:
      'photorealistic live-action cinematography, real human skin texture, natural lighting, consistent character appearance across all shots',
    baseNegativeToken:
      '2d drawing, anime, cartoon, 3d render, cgi, illustrated, painted, stylized, doll-like',
    storyBibleHint:
      'Đây là video NGƯỜI THẬT (photoreal). Mô tả ngoại hình nhân vật phải thực tế: không màu tóc kỳ lạ, không tỷ lệ cường điệu. Ghi rõ chủng tộc, độ tuổi, chiều cao, đặc điểm nhận dạng cụ thể.',
    preferredKlingModel: 'kling-master',
    // Fix C7: LatentSync/Wav2Lip train trên mặt người thật → BẬT lipsync để miệng khớp audio TTS.
    lipsyncEnabled: true,
    ttsVoiceHint: 'giọng tự nhiên, phù hợp độ tuổi/giới tính nhân vật, không kịch tính quá mức',
  },
};

/**
 * Build positive + negative style token cho prompt image/video gen.
 * Ghép base token của mode với token riêng của style preset.
 */
export function buildStyleToken(
  visualMode: VisualMode,
  styleId: string,
): { positive: string; negative: string } {
  const preset = VISUAL_MODE_PRESETS[visualMode];
  const style = preset.styles.find((s) => s.id === styleId) ?? preset.styles[0]!;
  return {
    positive: `${preset.baseStyleToken}, ${style.styleToken}`,
    negative: `${preset.baseNegativeToken}, ${style.negativeToken}`,
  };
}

/** True nếu style hợp lệ với visualMode. */
export function isValidStyle(visualMode: VisualMode, styleId: string): boolean {
  return VISUAL_MODE_PRESETS[visualMode].styles.some((s) => s.id === styleId);
}
