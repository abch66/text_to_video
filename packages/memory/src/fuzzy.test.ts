import { describe, it, expect } from 'vitest';
import { normalizeName, levenshtein, nameSimilarity, findBestMatch } from './fuzzy.js';

describe('normalizeName', () => {
  it('strips Vietnamese diacritics', () => {
    expect(normalizeName('Lạc Nam')).toBe('lac nam');
    expect(normalizeName('Đường Bá Chủ')).toBe('duong ba chu');
    expect(normalizeName('Phá Lôi')).toBe('pha loi');
  });

  it('collapses whitespace', () => {
    expect(normalizeName('  Lạc   Nam  ')).toBe('lac nam');
  });

  it('handles capital Đ', () => {
    expect(normalizeName('Đại sảnh')).toBe('dai sanh');
  });
});

describe('levenshtein', () => {
  it('handles empty strings', () => {
    expect(levenshtein('', '')).toBe(0);
    expect(levenshtein('abc', '')).toBe(3);
    expect(levenshtein('', 'abc')).toBe(3);
  });

  it('computes simple distances', () => {
    expect(levenshtein('cat', 'cat')).toBe(0);
    expect(levenshtein('cat', 'bat')).toBe(1);
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });
});

describe('nameSimilarity', () => {
  it('exact match returns 1.0', () => {
    expect(nameSimilarity('Lạc Nam', 'Lạc Nam')).toBe(1.0);
  });

  it('diacritics-insensitive exact match', () => {
    expect(nameSimilarity('Lạc Nam', 'Lac Nam')).toBe(1.0);
  });

  it('substring match scores high', () => {
    const score = nameSimilarity('Nam', 'Lạc Nam');
    expect(score).toBeGreaterThan(0.7);
    expect(score).toBeLessThan(1.0);
  });

  it('token overlap (Vietnamese names) scores moderately', () => {
    // "Lạc Nam" vs "Lạc Phá Lôi" share "Lạc" — should be > 0.5
    const score = nameSimilarity('Lạc Nam', 'Lạc Phá Lôi');
    expect(score).toBeGreaterThan(0.5);
    expect(score).toBeLessThan(0.85);
  });

  it('totally different names score low', () => {
    const score = nameSimilarity('Lạc Nam', 'Phá Lôi');
    expect(score).toBeLessThan(0.5);
  });

  it('typo with diacritic differences still matches', () => {
    const score = nameSimilarity('Lac Nam', 'Lạc Nam');
    expect(score).toBe(1.0);
  });
});

describe('findBestMatch', () => {
  const candidates = [
    { id: 'char_1', name: 'Lạc Nam', aliases: ['Nam', 'Lạc thiếu gia', 'thiếu gia'] },
    { id: 'char_2', name: 'Lạc Phá Lôi', aliases: ['Lão Lạc', 'gia chủ Lạc gia'] },
    { id: 'char_3', name: 'Lạc Vũ', aliases: ['Lạc nhị thiếu'] },
  ];

  it('matches exact name', () => {
    const result = findBestMatch('Lạc Nam', candidates);
    expect(result?.candidateId).toBe('char_1');
    expect(result?.matchedOn).toBe('name');
    expect(result?.score).toBe(1.0);
  });

  it('matches alias', () => {
    const result = findBestMatch('thiếu gia', candidates);
    expect(result?.candidateId).toBe('char_1');
    expect(result?.matchedOn).toBe('alias');
  });

  it('matches via diacritics-stripped form', () => {
    const result = findBestMatch('Lac Nam', candidates);
    expect(result?.candidateId).toBe('char_1');
  });

  it('prefers higher-score match across candidates', () => {
    // "Lạc Vũ" should match char_3 better than char_1's "Lạc thiếu gia"
    const result = findBestMatch('Lạc Vũ', candidates);
    expect(result?.candidateId).toBe('char_3');
  });

  it('returns null below threshold', () => {
    const result = findBestMatch('hoàn toàn khác', candidates, 0.7);
    expect(result).toBeNull();
  });

  it('handles short single-word matches via aliases', () => {
    const result = findBestMatch('Nam', candidates);
    expect(result?.candidateId).toBe('char_1');
  });
});
