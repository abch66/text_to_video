import type { SessionManager } from '@textvideo/auth';
import {
  parseLlmJson,
  type StoryBible,
  type Character,
  type Setting,
  type VisualMode,
} from '@textvideo/core';
import { z } from 'zod';
import { GeminiWebClient } from './gemini-client.js';
import { buildSceneExtractionPrompt, buildStoryBiblePrompt } from './prompts.js';

/**
 * Schema NỚI cho LLM output: chấp nhận `appearance` là string hoặc object,
 * `voiceHint` thay cho `voiceTraits`, không yêu cầu `id`/`seed` (sẽ tự sinh).
 * Cho phép validate hiệu quả hơn khi Gemini trả format gọn.
 */
const LlmCharacterSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  aliases: z.array(z.string()).default([]),
  role: z
    .enum(['protagonist', 'antagonist', 'supporting', 'minor', 'background'])
    .default('supporting'),
  description: z.string().optional(),
  appearance: z.union([z.string(), z.record(z.unknown())]).optional(),
  voiceHint: z.string().optional(),
  voiceTraits: z.record(z.unknown()).optional(),
  seed: z.number().int().optional(),
  voiceId: z.string().optional(),
});

const LlmSettingSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  atmosphere: z.string().optional(),
  timeOfDay: z.string().optional(),
  weather: z.string().optional(),
});

const LlmStoryBibleSchema = z.object({
  title: z.string(),
  logline: z.string().optional(),
  synopsis: z.string().optional(),
  genre: z.string().optional(),
  tone: z.string().optional(),
  themes: z.array(z.string()).default([]),
  characters: z.array(LlmCharacterSchema),
  settings: z.array(LlmSettingSchema),
  motifs: z.array(z.string()).default([]),
  timelineNotes: z.string().optional(),
});
type LlmStoryBible = z.infer<typeof LlmStoryBibleSchema>;

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'unknown';
}

function hashSeed(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Convert LLM output → strict domain StoryBible: tự sinh id, seed, bóc tách appearance. */
function normalizeStoryBible(raw: LlmStoryBible): StoryBible {
  const characters: Character[] = raw.characters.map((c) => {
    const id = c.id ?? `char_${slugify(c.name)}`;
    const appearance =
      typeof c.appearance === 'string'
        ? { distinctive: [c.appearance] }
        : c.appearance && typeof c.appearance === 'object'
          ? { distinctive: [], ...(c.appearance as Record<string, unknown>) }
          : { distinctive: [] };
    const voiceTraits =
      c.voiceTraits ?? (c.voiceHint ? { notes: c.voiceHint } : {});
    return {
      id,
      name: c.name,
      aliases: c.aliases ?? [],
      role: c.role,
      appearance: appearance as Character['appearance'],
      voiceTraits: voiceTraits as Character['voiceTraits'],
      seed: c.seed ?? hashSeed(id),
      voiceId: c.voiceId,
    };
  });

  const settings: Setting[] = raw.settings.map((s) => ({
    id: s.id ?? `setting_${slugify(s.name)}`,
    name: s.name,
    description: s.description ?? s.atmosphere ?? '',
    timeOfDay: s.timeOfDay,
    weather: s.weather,
  }));

  return {
    title: raw.title,
    logline: raw.logline ?? '',
    synopsis: raw.synopsis,
    genre: raw.genre,
    tone: raw.tone,
    themes: raw.themes ?? [],
    characters,
    settings,
    motifs: raw.motifs ?? [],
    timelineNotes: raw.timelineNotes,
  };
}

// Pass-2 output schema (scenes có characterName/settingName, không phải ID).
const SceneRawSchema = z.object({
  index: z.number().int().min(1),
  settingName: z.string(),
  characterNames: z.array(z.string()),
  summary: z.string(),
  actionDescription: z.string(),
  dialogues: z.array(
    z.object({
      characterName: z.string(),
      text: z.string(),
    })
  ),
  narration: z.string().nullable(),
  estimatedDurationSec: z.number(),
  moodHint: z.string().optional(),
});
const ScenesEnvelopeSchema = z.object({ scenes: z.array(SceneRawSchema) });
export type SceneRaw = z.infer<typeof SceneRawSchema>;

export interface AnalyzeProgress {
  phase: 'pass1_starting' | 'pass1_done' | 'pass2_starting' | 'pass2_done';
  message: string;
}

export interface AnalyzeOptions {
  sourceText: string;
  visualMode: VisualMode;
  styleId: string;
  maxScenes?: number;
  language?: string;
  onProgress?: (p: AnalyzeProgress) => void;
}

export interface AnalyzeResult {
  storyBible: StoryBible;
  scenes: SceneRaw[];
}

export class LlmAnalyzer {
  constructor(private sessionManager: SessionManager) {}

  /**
   * 2-pass analysis qua Gemini Web UI.
   * Pass 1: extract Story Bible (characters, settings, motifs).
   * Pass 2: tách scenes có tham chiếu Story Bible.
   */
  async analyze(opts: AnalyzeOptions): Promise<AnalyzeResult> {
    const ctx = await this.sessionManager.launchContext('google', { headless: false });
    const client = new GeminiWebClient(ctx);

    // ---------- Pass 1 ----------
    opts.onProgress?.({ phase: 'pass1_starting', message: 'Đang phân tích Story Bible…' });
    await client.newConversation();
    const pass1Prompt = buildStoryBiblePrompt({
      sourceText: opts.sourceText,
      visualMode: opts.visualMode,
      styleId: opts.styleId,
      language: opts.language,
    });
    const pass1Raw = await client.sendPrompt(pass1Prompt);
    const llmBible = parseLlmJson(pass1Raw, LlmStoryBibleSchema);
    const storyBible = normalizeStoryBible(llmBible);
    opts.onProgress?.({
      phase: 'pass1_done',
      message: `Story Bible: ${storyBible.characters.length} nhân vật, ${storyBible.settings.length} bối cảnh.`,
    });

    // ---------- Pass 2 ----------
    opts.onProgress?.({ phase: 'pass2_starting', message: 'Đang chia cảnh…' });
    await client.newConversation();
    const pass2Prompt = buildSceneExtractionPrompt({
      sourceText: opts.sourceText,
      storyBibleJson: JSON.stringify(storyBible, null, 2),
      visualMode: opts.visualMode,
      styleId: opts.styleId,
      maxScenes: opts.maxScenes,
    });
    const pass2Raw = await client.sendPrompt(pass2Prompt);
    const envelope = parseLlmJson(pass2Raw, ScenesEnvelopeSchema);

    // Cross-reference settingName / characterName với Story Bible.
    // Pass 2 thường khám phá thêm character/setting flashback hoặc minor mà pass 1
    // bỏ sót — thay vì throw, ta tự augment Story Bible. Orchestrator sẽ xử lý
    // các entity mới như bình thường (createCharacter / createSetting).
    const knownSettings = new Set(storyBible.settings.map((s) => s.name));
    const knownChars = new Set(storyBible.characters.map((c) => c.name));
    const augmentChar = (name: string) => {
      if (knownChars.has(name)) return;
      knownChars.add(name);
      storyBible.characters.push({
        id: `char_${slugify(name)}`,
        name,
        aliases: [],
        role: 'minor',
        appearance: { distinctive: [] } as Character['appearance'],
        voiceTraits: {} as Character['voiceTraits'],
        seed: hashSeed(`char_${slugify(name)}`),
      });
    };
    const augmentSetting = (name: string) => {
      if (knownSettings.has(name)) return;
      knownSettings.add(name);
      storyBible.settings.push({
        id: `setting_${slugify(name)}`,
        name,
        description: '',
      });
    };
    for (const sc of envelope.scenes) {
      augmentSetting(sc.settingName);
      for (const name of sc.characterNames) augmentChar(name);
      for (const d of sc.dialogues) augmentChar(d.characterName);
    }

    opts.onProgress?.({
      phase: 'pass2_done',
      message: `Đã chia ${envelope.scenes.length} cảnh.`,
    });

    return { storyBible, scenes: envelope.scenes };
  }
}
