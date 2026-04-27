import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GeminiCritic, type CriticLlmClient } from './critic.js';

function makeClient(response: string): CriticLlmClient & { calls: { prompt: string; image: string }[] } {
  const calls: { prompt: string; image: string }[] = [];
  return {
    calls,
    async sendVisionPrompt(prompt, imageBase64) {
      calls.push({ prompt, image: imageBase64 });
      return response;
    },
  };
}

describe('GeminiCritic', () => {
  let imagePath: string;

  beforeEach(() => {
    const dir = mkdtempSync(join(tmpdir(), 'critic-'));
    imagePath = join(dir, 'fake.png');
    writeFileSync(imagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it('parses a valid JSON verdict and pasess at threshold 7.0', async () => {
    const client = makeClient(JSON.stringify({ score: 8.5, issues: ['minor framing'], suggestion: 'tighten crop' }));
    const critic = new GeminiCritic(client);
    const v = await critic.evaluate({ imagePath, prompt: 'a hero', kind: 'character_sheet' });
    expect(v.score).toBe(8.5);
    expect(v.passed).toBe(true);
    expect(v.issues).toEqual(['minor framing']);
    expect(v.suggestion).toBe('tighten crop');
  });

  it('marks passed=false when score < default threshold (7.0)', async () => {
    const client = makeClient(JSON.stringify({ score: 6.5, issues: ['blurry'] }));
    const critic = new GeminiCritic(client);
    const v = await critic.evaluate({ imagePath, prompt: 'x' });
    expect(v.passed).toBe(false);
  });

  it('respects per-call threshold override', async () => {
    const client = makeClient(JSON.stringify({ score: 6.0, issues: [] }));
    const critic = new GeminiCritic(client);
    const v = await critic.evaluate({ imagePath, prompt: 'x' }, { threshold: 5.0 });
    expect(v.passed).toBe(true);
  });

  it('clamps score into [0, 10] when LLM goes out of range', async () => {
    const client = makeClient(JSON.stringify({ score: 12, issues: [] }));
    const critic = new GeminiCritic(client);
    const v = await critic.evaluate({ imagePath, prompt: 'x' });
    expect(v.score).toBe(10);
  });

  it('truncates issues to maxIssues (default 5)', async () => {
    const issues = Array.from({ length: 9 }, (_, i) => `issue ${i}`);
    const client = makeClient(JSON.stringify({ score: 8, issues }));
    const critic = new GeminiCritic(client);
    const v = await critic.evaluate({ imagePath, prompt: 'x' });
    expect(v.issues).toHaveLength(5);
    expect(v.issues[0]).toBe('issue 0');
    expect(v.issues[4]).toBe('issue 4');
  });

  it('includes the rubric for the given image kind in the prompt', async () => {
    const client = makeClient(JSON.stringify({ score: 8, issues: [] }));
    const critic = new GeminiCritic(client);
    await critic.evaluate({ imagePath, prompt: 'a courtyard', kind: 'setting_reference' });
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]!.prompt).toContain('reference bối cảnh');
    expect(client.calls[0]!.prompt).toContain('main_hall');
  });

  it('passes the image as base64 to the LLM client', async () => {
    const client = makeClient(JSON.stringify({ score: 8, issues: [] }));
    const critic = new GeminiCritic(client);
    await critic.evaluate({ imagePath, prompt: 'x' });
    expect(client.calls[0]!.image).toMatch(/^[A-Za-z0-9+/=]+$/);
    // 4 raw bytes → 8 chars base64 (no padding) or 8 chars + padding
    expect(client.calls[0]!.image.length).toBeGreaterThanOrEqual(6);
  });

  it('throws if LLM returns un-parseable garbage', async () => {
    const client = makeClient('completely not json at all');
    const critic = new GeminiCritic(client);
    await expect(critic.evaluate({ imagePath, prompt: 'x' })).rejects.toThrow();
  });

  it('handles JSON inside markdown fences (parseLlmJson does the work)', async () => {
    const client = makeClient('```json\n{"score": 7.2, "issues": ["a"]}\n```');
    const critic = new GeminiCritic(client);
    const v = await critic.evaluate({ imagePath, prompt: 'x' });
    expect(v.score).toBeCloseTo(7.2);
    expect(v.passed).toBe(true);
  });

  it('appends expectation to the prompt when supplied', async () => {
    const client = makeClient(JSON.stringify({ score: 8, issues: [] }));
    const critic = new GeminiCritic(client);
    await critic.evaluate({
      imagePath,
      prompt: 'a knight',
      expectation: 'mặc giáp đỏ, tóc bạc',
      kind: 'character_sheet',
    });
    expect(client.calls[0]!.prompt).toContain('mặc giáp đỏ, tóc bạc');
  });
});
