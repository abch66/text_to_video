import { describe, it, expect } from 'vitest';
import { detectVersionChange } from './version-detect.js';

describe('detectVersionChange', () => {
  it('returns triggered=false when no diff', () => {
    const app = {
      age: 16,
      build: 'gầy gò',
      hair: 'xám tro',
      distinctive: ['mù', 'sẹo mắt'],
    };
    const result = detectVersionChange(app, app);
    expect(result.triggered).toBe(false);
    expect(result.changedFields).toHaveLength(0);
  });

  it('detects single field change with low confidence', () => {
    const prev = { build: 'gầy gò', hair: 'xám tro' };
    const next = { build: 'gầy gò', hair: 'đen ngắn' };
    const result = detectVersionChange(prev, next);
    expect(result.changedFields).toContain('hair');
    expect(result.confidence).toBeLessThanOrEqual(0.3);
  });

  it('triggers when 2+ fields change', () => {
    const prev = { build: 'gầy gò', hair: 'xám tro', eyes: 'mù' };
    const next = { build: 'gầy gò', hair: 'đen ngắn', eyes: 'đỏ cơ khí' };
    const result = detectVersionChange(prev, next);
    expect(result.triggered).toBe(true);
    expect(result.changedFields.length).toBeGreaterThanOrEqual(2);
  });

  it('triggers when distinctive markers shift significantly', () => {
    const prev = {
      distinctive: ['mù', 'sẹo mắt', 'băng gạc trắng'],
    };
    const next = {
      distinctive: ['đôi mắt cơ khí đỏ', 'linh khí mỏng'],
    };
    const result = detectVersionChange(prev, next);
    expect(result.triggered).toBe(true);
    expect(result.changedFields).toContain('distinctive');
    expect(result.reason).toContain('bỏ');
    expect(result.reason).toContain('thêm');
  });

  it('detects keyword in narrative even with minor field change', () => {
    const prev = { hair: 'xám tro' };
    const next = { hair: 'xám tro' };
    const narrative = 'Lạc Nam đột phá Luyện Khí kỳ, linh khí trào ra...';
    const result = detectVersionChange(prev, next, narrative);
    expect(result.triggered).toBe(true);
    expect(result.matchedKeywords).toContain('dot pha');
  });

  it('keyword "phục hồi" triggers change', () => {
    const prev = { distinctive: ['mù'] };
    const next = { distinctive: ['mù'] };
    const narrative = 'Mắt Lạc Nam phục hồi nhờ linh đan';
    const result = detectVersionChange(prev, next, narrative);
    expect(result.triggered).toBe(true);
    expect(result.matchedKeywords).toContain('phuc hoi');
  });

  it('multiple keywords yield higher confidence', () => {
    const prev = { age: 16 };
    const next = { age: 18 };
    const narrative = 'Hắn đột phá Luyện Khí kỳ và lột xác hoàn toàn';
    const result = detectVersionChange(prev, next, narrative);
    expect(result.matchedKeywords.length).toBeGreaterThanOrEqual(2);
    expect(result.confidence).toBeGreaterThan(0.5);
  });

  it('does not trigger on empty appearances with no narrative', () => {
    const result = detectVersionChange({}, {});
    expect(result.triggered).toBe(false);
  });
});
