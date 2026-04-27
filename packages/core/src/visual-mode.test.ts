import { describe, it, expect } from 'vitest';
import { VISUAL_MODE_PRESETS, buildStyleToken, isValidStyle } from './visual-mode.js';
import { ProjectSettingsSchema } from './types.js';

describe('VISUAL_MODE_PRESETS', () => {
  it('có đủ 3 mode', () => {
    expect(Object.keys(VISUAL_MODE_PRESETS).sort()).toEqual(['2d', '3d', 'live_action']);
  });

  it('mỗi mode có ít nhất 5 style', () => {
    for (const preset of Object.values(VISUAL_MODE_PRESETS)) {
      expect(preset.styles.length).toBeGreaterThanOrEqual(5);
    }
  });

  it('defaultStyle của mỗi mode phải tồn tại trong styles list', () => {
    for (const preset of Object.values(VISUAL_MODE_PRESETS)) {
      expect(preset.styles.some((s) => s.id === preset.defaultStyle)).toBe(true);
    }
  });

  it('2d và 3d tắt lipsync, live_action bật lipsync', () => {
    expect(VISUAL_MODE_PRESETS['2d'].lipsyncEnabled).toBe(false);
    expect(VISUAL_MODE_PRESETS['3d'].lipsyncEnabled).toBe(false);
    expect(VISUAL_MODE_PRESETS.live_action.lipsyncEnabled).toBe(true);
  });
});

describe('buildStyleToken', () => {
  it('trả về object {positive, negative}', () => {
    const r = buildStyleToken('2d', 'anime_modern');
    expect(r).toHaveProperty('positive');
    expect(r).toHaveProperty('negative');
    expect(typeof r.positive).toBe('string');
    expect(typeof r.negative).toBe('string');
  });

  it('positive chứa base token của mode', () => {
    const r = buildStyleToken('live_action', 'cinematic');
    expect(r.positive).toContain('photorealistic');
    expect(r.positive).toContain('cinematic');
  });

  it('fallback về style đầu tiên nếu styleId không tồn tại', () => {
    const r = buildStyleToken('2d', 'không-tồn-tại');
    expect(r.positive).toContain('anime');
  });
});

describe('isValidStyle', () => {
  it('true với style hợp lệ', () => {
    expect(isValidStyle('2d', 'anime_modern')).toBe(true);
    expect(isValidStyle('live_action', 'noir')).toBe(true);
  });
  it('false với style không thuộc mode', () => {
    expect(isValidStyle('2d', 'cinematic')).toBe(false);
    expect(isValidStyle('live_action', 'chibi')).toBe(false);
  });
});

describe('ProjectSettingsSchema refine', () => {
  it('reject khi style không thuộc visualMode', () => {
    const r = ProjectSettingsSchema.safeParse({
      style: 'cinematic',
      visualMode: '2d',
      aspectRatio: '16:9',
      languageHint: 'vi',
    });
    expect(r.success).toBe(false);
  });
  it('accept khi style khớp visualMode', () => {
    const r = ProjectSettingsSchema.safeParse({
      style: 'anime_modern',
      visualMode: '2d',
      aspectRatio: '16:9',
      languageHint: 'vi',
    });
    expect(r.success).toBe(true);
  });
});
