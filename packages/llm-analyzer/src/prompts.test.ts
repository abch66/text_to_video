import { describe, it, expect } from 'vitest';
import { buildStoryBiblePrompt, buildSceneExtractionPrompt } from './prompts.js';

describe('buildStoryBiblePrompt', () => {
  it('chứa source text và phong cách', () => {
    const prompt = buildStoryBiblePrompt({
      sourceText: 'Ngày xưa có một chàng trai tên là Nam.',
      visualMode: 'live_action',
      styleId: 'cinematic',
    });
    expect(prompt).toContain('Ngày xưa có một chàng trai');
    expect(prompt).toContain('Người thật');
    expect(prompt).toContain('Điện ảnh');
    // Output yêu cầu chỉ JSON
    expect(prompt).toContain('Chỉ trả JSON object');
  });

  it('hint khác nhau giữa 2D và live_action', () => {
    const a = buildStoryBiblePrompt({ sourceText: 'X', visualMode: '2d', styleId: 'anime_modern' });
    const b = buildStoryBiblePrompt({
      sourceText: 'X',
      visualMode: 'live_action',
      styleId: 'cinematic',
    });
    expect(a).not.toBe(b);
    expect(a).toContain('2D');
    expect(b).toContain('Người thật');
  });
});

describe('buildSceneExtractionPrompt', () => {
  it('chứa story bible JSON và yêu cầu cross-reference', () => {
    const prompt = buildSceneExtractionPrompt({
      sourceText: 'Truyện ngắn.',
      storyBibleJson: '{"title":"X","characters":[{"name":"Nam"}]}',
      visualMode: '3d',
      styleId: 'pixar',
      maxScenes: 30,
    });
    expect(prompt).toContain('STORY BIBLE');
    expect(prompt).toContain('PHẢI khớp');
    expect(prompt).toContain('Tối đa 30 cảnh');
  });
});
