// RagService: high-level façade that orchestrates Embedder + EmbeddingsRepository
// + CharacterRepository + SettingRepository to provide context retrieval for the
// LLM analyzer pipeline.
//
// Typical flow:
//   1. After indexing a chapter, call indexCharacter(charId, currentChapter)
//      → builds a text summary from entity + active version + recent memories
//      → embeds it and upserts into the embeddings table.
//   2. When analyzing a new chapter, call retrieve(seriesId, queryText, currentChapter)
//      → embeds the query (chapter text or scene description)
//      → returns top-K characters/settings/memories ranked by cosine similarity
//      → resolved to full domain objects (CharacterContext, SettingContext, etc.)

import type { Embedder } from './embedder.js';
import type { Appearance, CharacterContext } from './types.js';
import type { SettingContext } from './setting-types.js';
import type { CharacterRepository } from './character-repo.js';
import type { SettingRepository } from './setting-repo.js';
import { EmbeddingsRepository, type OwnerType, type SearchHit } from './embeddings-repo.js';
import type { DB } from '@textvideo/storage';

export interface RagServiceDeps {
  db: DB;
  embedder: Embedder;
  characterRepo: CharacterRepository;
  settingRepo: SettingRepository;
}

export interface RetrieveResult {
  hit: SearchHit;
  characterContext?: CharacterContext;
  settingContext?: SettingContext;
}

export interface RetrieveOptions {
  topK?: number;
  ownerTypes?: OwnerType[]; // restrict to subset (e.g. characters only)
  minScore?: number;
  /** When set, character contexts are resolved at this chapter (active version + memory ceiling). */
  currentChapter?: number;
}

/**
 * Build a compact text summary for a character — used as the embedding source.
 * Keep concise (~200-400 chars) so cosine signal is dense.
 */
export function summarizeCharacterForEmbedding(
  characterContext: CharacterContext
): string {
  const c = characterContext.character;
  const v = characterContext.activeVersion;
  const memories = characterContext.topMemories.slice(0, 5);

  const aliasPart = c.aliases.length > 0 ? ` (còn gọi: ${c.aliases.join(', ')})` : '';
  const rolePart = `vai ${c.role}`;
  const versionPart = v
    ? `Ngoại hình: ${describeAppearance(v.appearance)}.${v.cultivationLevel ? ` Cảnh giới: ${v.cultivationLevel}.` : ''}`
    : '';
  const memoryPart =
    memories.length > 0
      ? `Sự kiện chính: ${memories.map((m) => m.fact).join('; ')}.`
      : '';

  return [`${c.name}${aliasPart}, ${rolePart}.`, versionPart, memoryPart]
    .filter(Boolean)
    .join(' ')
    .trim();
}

function describeAppearance(app: Appearance | undefined): string {
  if (!app) return '';
  const parts: string[] = [];
  if (app.age !== undefined) parts.push(`tuổi ${app.age}`);
  if (app.gender) parts.push(app.gender);
  if (app.build) parts.push(app.build);
  if (app.hair) parts.push(`tóc ${app.hair}`);
  if (app.eyes) parts.push(`mắt ${app.eyes}`);
  if (app.distinctive && app.distinctive.length > 0) {
    parts.push(`đặc điểm: ${app.distinctive.join(', ')}`);
  }
  if (app.outfit) parts.push(`mặc ${app.outfit}`);
  return parts.join(', ');
}

/**
 * Build a compact text summary for a setting.
 */
export function summarizeSettingForEmbedding(ctx: SettingContext): string {
  const s = ctx.setting;
  const ancestorPath = ctx.ancestors.map((a) => a.name).join(' → ');
  const pathPart = ancestorPath ? `${ancestorPath} → ` : '';
  const meta = [
    s.category ? `loại ${s.category}` : null,
    s.atmosphere ? `không khí ${s.atmosphere}` : null,
    s.defaultTimeOfDay ? `thời gian: ${s.defaultTimeOfDay}` : null,
    s.defaultWeather ? `thời tiết: ${s.defaultWeather}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  return [`${pathPart}${s.name}.`, s.description, meta].filter(Boolean).join(' ').trim();
}

export class RagService {
  private embeddingsRepo: EmbeddingsRepository;

  constructor(private deps: RagServiceDeps) {
    this.embeddingsRepo = new EmbeddingsRepository(deps.db);
  }

  /**
   * Build embedding for a character at a specific chapter and upsert it.
   * Re-call whenever a character version or important memory changes.
   */
  async indexCharacter(characterId: string, currentChapter: number): Promise<void> {
    const ctx = this.deps.characterRepo.getContext(characterId, currentChapter);
    if (!ctx) return;
    const text = summarizeCharacterForEmbedding(ctx);
    if (!text) return;
    const vec = await this.deps.embedder.embed(text);
    this.embeddingsRepo.upsert({
      ownerType: 'character',
      ownerId: characterId,
      seriesId: ctx.character.seriesId,
      text,
      vector: vec,
      model: this.deps.embedder.model,
    });
  }

  /**
   * Build embedding for a setting and upsert it.
   */
  async indexSetting(settingId: string): Promise<void> {
    const ctx = this.deps.settingRepo.getContext(settingId);
    if (!ctx) return;
    const text = summarizeSettingForEmbedding(ctx);
    if (!text) return;
    const vec = await this.deps.embedder.embed(text);
    this.embeddingsRepo.upsert({
      ownerType: 'setting',
      ownerId: settingId,
      seriesId: ctx.setting.seriesId,
      text,
      vector: vec,
      model: this.deps.embedder.model,
    });
  }

  /**
   * Index every character + setting in a series. Useful for first-time bulk indexing.
   */
  async indexSeries(seriesId: string, currentChapter: number): Promise<{ characters: number; settings: number }> {
    const chars = this.deps.characterRepo.listCharacters(seriesId);
    for (const c of chars) await this.indexCharacter(c.id, currentChapter);
    const settings = this.deps.settingRepo.listSettings(seriesId);
    for (const s of settings) await this.indexSetting(s.id);
    return { characters: chars.length, settings: settings.length };
  }

  /**
   * Retrieve top-K relevant entities for a query text.
   * Returns hits with full domain context resolved when ownerType is recognized.
   */
  async retrieve(
    seriesId: string,
    queryText: string,
    opts: RetrieveOptions = {}
  ): Promise<RetrieveResult[]> {
    const hits = await this.embeddingsRepo.searchByText(
      seriesId,
      queryText,
      this.deps.embedder,
      {
        topK: opts.topK ?? 10,
        ownerTypes: opts.ownerTypes,
        minScore: opts.minScore ?? 0.3,
      }
    );

    const out: RetrieveResult[] = [];
    for (const h of hits) {
      const result: RetrieveResult = { hit: h };
      if (h.ownerType === 'character') {
        const chapter = opts.currentChapter ?? Number.MAX_SAFE_INTEGER;
        result.characterContext =
          this.deps.characterRepo.getContext(h.ownerId, chapter) ?? undefined;
      } else if (h.ownerType === 'setting') {
        result.settingContext = this.deps.settingRepo.getContext(h.ownerId) ?? undefined;
      }
      out.push(result);
    }
    return out;
  }

  /**
   * Direct access to the underlying embeddings repo (for advanced use).
   */
  embeddings(): EmbeddingsRepository {
    return this.embeddingsRepo;
  }
}
