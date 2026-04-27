// CharacterRepository: Drizzle-backed access layer for characters_v2,
// character_versions, character_memories, character_relationships.
//
// All public methods are synchronous (better-sqlite3 is sync) and return
// domain objects (parsed JSON, typed). Used by the IPC layer + LLM pipeline.

import { eq, and, gte, lte, isNull, or, sql, desc, asc } from 'drizzle-orm';
import { type DB, charactersV2, characterVersions, characterMemories, characterRelationships } from '@textvideo/storage';
import { randomUUID } from 'node:crypto';

import type {
  CharacterEntity,
  CharacterVersion,
  CharacterMemory,
  CharacterRelationship,
  CharacterContext,
  NewCharacterInput,
  NewVersionInput,
  NewMemoryInput,
} from './types.js';
import { findBestMatch, type FuzzyCandidate, type FuzzyMatchResult } from './fuzzy.js';

function nowIso() {
  return new Date().toISOString();
}

function rowToCharacter(row: typeof charactersV2.$inferSelect): CharacterEntity {
  return {
    id: row.id,
    seriesId: row.seriesId,
    name: row.name,
    aliases: JSON.parse(row.aliases) as string[],
    role: row.role as CharacterEntity['role'],
    activeVersion: row.activeVersion,
    firstSeenChapter: row.firstSeenChapter,
    lastSeenChapter: row.lastSeenChapter,
    voiceId: row.voiceId,
    voiceProvider: row.voiceProvider,
    voiceTraits: JSON.parse(row.voiceTraitsJson) as Record<string, unknown>,
    autoVersionDetect: Boolean(row.autoVersionDetect),
    isLocked: Boolean(row.isLocked),
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToVersion(row: typeof characterVersions.$inferSelect): CharacterVersion {
  return {
    id: row.id,
    characterId: row.characterId,
    versionNumber: row.versionNumber,
    chapterStart: row.chapterStart,
    chapterEnd: row.chapterEnd,
    appearance: JSON.parse(row.appearanceJson) as CharacterVersion['appearance'],
    appearanceDiff: row.appearanceDiff,
    referenceImagePath: row.referenceImagePath,
    referenceImages: JSON.parse(row.referenceImagesJson ?? '{}') as Record<string, string>,
    referenceSeed: row.referenceSeed,
    cultivationLevel: row.cultivationLevel,
    status: row.status as CharacterVersion['status'],
    createdAt: row.createdAt,
  };
}

function rowToMemory(row: typeof characterMemories.$inferSelect): CharacterMemory {
  return {
    id: row.id,
    characterId: row.characterId,
    fact: row.fact,
    chapterSeen: row.chapterSeen,
    importance: row.importance,
    category: row.category as CharacterMemory['category'],
    createdAt: row.createdAt,
  };
}

function rowToRelationship(row: typeof characterRelationships.$inferSelect): CharacterRelationship {
  return {
    id: row.id,
    fromCharacterId: row.fromCharacterId,
    toCharacterId: row.toCharacterId,
    relationship: row.relationship,
    notes: row.notes,
    fromChapter: row.fromChapter,
    toChapter: row.toChapter,
    createdAt: row.createdAt,
  };
}

export class CharacterRepository {
  constructor(private db: DB) {}

  // ─── Characters ──────────────────────────────────────────────────────────

  createCharacter(input: NewCharacterInput): CharacterEntity {
    const id = `char_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(charactersV2)
      .values({
        id,
        seriesId: input.seriesId,
        name: input.name,
        aliases: JSON.stringify(input.aliases ?? []),
        role: input.role ?? 'supporting',
        activeVersion: 1,
        firstSeenChapter: input.firstSeenChapter ?? null,
        voiceId: input.voiceId ?? null,
        voiceTraitsJson: JSON.stringify(input.voiceTraits ?? {}),
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getCharacter(id)!;
  }

  getCharacter(id: string): CharacterEntity | null {
    const rows = this.db.select().from(charactersV2).where(eq(charactersV2.id, id)).all();
    return rows[0] ? rowToCharacter(rows[0]) : null;
  }

  listCharacters(seriesId: string): CharacterEntity[] {
    const rows = this.db
      .select()
      .from(charactersV2)
      .where(eq(charactersV2.seriesId, seriesId))
      .orderBy(asc(charactersV2.name))
      .all();
    return rows.map(rowToCharacter);
  }

  updateCharacter(id: string, patch: Partial<NewCharacterInput>): CharacterEntity | null {
    const updates: Record<string, unknown> = { updatedAt: nowIso() };
    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.aliases !== undefined) updates.aliases = JSON.stringify(patch.aliases);
    if (patch.role !== undefined) updates.role = patch.role;
    if (patch.firstSeenChapter !== undefined) updates.firstSeenChapter = patch.firstSeenChapter;
    if (patch.voiceId !== undefined) updates.voiceId = patch.voiceId;
    if (patch.voiceTraits !== undefined) updates.voiceTraitsJson = JSON.stringify(patch.voiceTraits);
    if (patch.notes !== undefined) updates.notes = patch.notes;

    this.db.update(charactersV2).set(updates).where(eq(charactersV2.id, id)).run();
    return this.getCharacter(id);
  }

  deleteCharacter(id: string): void {
    this.db.delete(charactersV2).where(eq(charactersV2.id, id)).run();
  }

  /**
   * Add an alias to a character (deduplicated).
   */
  addAlias(characterId: string, alias: string): void {
    const ch = this.getCharacter(characterId);
    if (!ch) return;
    const trimmed = alias.trim();
    if (!trimmed || ch.aliases.includes(trimmed)) return;
    const newAliases = [...ch.aliases, trimmed];
    this.db
      .update(charactersV2)
      .set({ aliases: JSON.stringify(newAliases), updatedAt: nowIso() })
      .where(eq(charactersV2.id, characterId))
      .run();
  }

  /**
   * Lock/unlock a character (locked → user manages versions manually,
   * auto-detection skips it).
   */
  setLocked(characterId: string, locked: boolean): void {
    this.db
      .update(charactersV2)
      .set({ isLocked: locked, updatedAt: nowIso() })
      .where(eq(charactersV2.id, characterId))
      .run();
  }

  /**
   * Mark a character as last-seen at chapter N.
   */
  touchLastSeen(characterId: string, chapter: number): void {
    const ch = this.getCharacter(characterId);
    if (!ch) return;
    if (ch.lastSeenChapter !== null && ch.lastSeenChapter >= chapter) return;
    this.db
      .update(charactersV2)
      .set({ lastSeenChapter: chapter, updatedAt: nowIso() })
      .where(eq(charactersV2.id, characterId))
      .run();
  }

  // ─── Fuzzy resolution ─────────────────────────────────────────────────────

  /**
   * Resolve a name mention (from LLM output) to an existing character in this series.
   * Returns null if no match above threshold.
   */
  resolveMention(seriesId: string, mention: string, threshold = 0.7): FuzzyMatchResult | null {
    const characters = this.listCharacters(seriesId);
    const candidates: FuzzyCandidate[] = characters.map((c) => ({
      id: c.id,
      name: c.name,
      aliases: c.aliases,
    }));
    return findBestMatch(mention, candidates, threshold);
  }

  /**
   * Bulk resolve a list of mentions; returns map mention → matchedCharacterId | null.
   */
  resolveMentionsBatch(seriesId: string, mentions: string[], threshold = 0.7): Map<string, string | null> {
    const characters = this.listCharacters(seriesId);
    const candidates: FuzzyCandidate[] = characters.map((c) => ({
      id: c.id,
      name: c.name,
      aliases: c.aliases,
    }));
    const out = new Map<string, string | null>();
    for (const m of mentions) {
      const match = findBestMatch(m, candidates, threshold);
      out.set(m, match?.candidateId ?? null);
    }
    return out;
  }

  // ─── Versions ─────────────────────────────────────────────────────────────

  createVersion(input: NewVersionInput): CharacterVersion {
    const character = this.getCharacter(input.characterId);
    if (!character) throw new Error(`Character ${input.characterId} not found`);

    // Compute next version number
    const existing = this.db
      .select()
      .from(characterVersions)
      .where(eq(characterVersions.characterId, input.characterId))
      .all();
    const nextVersionNumber = existing.length === 0 ? 1 : Math.max(...existing.map((v) => v.versionNumber)) + 1;

    // Close the previous open version (chapterEnd = chapterStart - 1)
    const openVersions = existing.filter((v) => v.chapterEnd === null);
    for (const v of openVersions) {
      this.db
        .update(characterVersions)
        .set({ chapterEnd: input.chapterStart - 1 })
        .where(eq(characterVersions.id, v.id))
        .run();
    }

    const id = `ver_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(characterVersions)
      .values({
        id,
        characterId: input.characterId,
        versionNumber: nextVersionNumber,
        chapterStart: input.chapterStart,
        chapterEnd: input.chapterEnd ?? null,
        appearanceJson: JSON.stringify(input.appearance),
        appearanceDiff: input.appearanceDiff ?? null,
        cultivationLevel: input.cultivationLevel ?? null,
        createdAt: now,
      })
      .run();

    // Update active version on character
    this.db
      .update(charactersV2)
      .set({ activeVersion: nextVersionNumber, updatedAt: now })
      .where(eq(charactersV2.id, input.characterId))
      .run();

    return this.getVersion(id)!;
  }

  getVersion(id: string): CharacterVersion | null {
    const rows = this.db.select().from(characterVersions).where(eq(characterVersions.id, id)).all();
    return rows[0] ? rowToVersion(rows[0]) : null;
  }

  listVersions(characterId: string): CharacterVersion[] {
    const rows = this.db
      .select()
      .from(characterVersions)
      .where(eq(characterVersions.characterId, characterId))
      .orderBy(asc(characterVersions.versionNumber))
      .all();
    return rows.map(rowToVersion);
  }

  /**
   * Pick the active version for a given chapter:
   *   chapter_start <= chapter AND (chapter_end IS NULL OR chapter_end >= chapter)
   */
  getActiveVersion(characterId: string, chapter: number): CharacterVersion | null {
    const rows = this.db
      .select()
      .from(characterVersions)
      .where(
        and(
          eq(characterVersions.characterId, characterId),
          lte(characterVersions.chapterStart, chapter),
          or(
            isNull(characterVersions.chapterEnd),
            gte(characterVersions.chapterEnd, chapter)
          )
        )
      )
      .orderBy(desc(characterVersions.versionNumber))
      .limit(1)
      .all();
    return rows[0] ? rowToVersion(rows[0]) : null;
  }

  setVersionReferenceImage(versionId: string, primaryPath: string, allAngles?: Record<string, string>, seed?: number): void {
    const updates: Record<string, unknown> = {
      referenceImagePath: primaryPath,
      status: 'ready',
    };
    if (allAngles !== undefined) updates.referenceImagesJson = JSON.stringify(allAngles);
    if (seed !== undefined) updates.referenceSeed = seed;
    this.db.update(characterVersions).set(updates).where(eq(characterVersions.id, versionId)).run();
  }

  // ─── Memories ─────────────────────────────────────────────────────────────

  addMemory(input: NewMemoryInput): CharacterMemory {
    const id = `mem_${randomUUID()}`;
    const now = nowIso();
    const importance = Math.max(1, Math.min(5, input.importance ?? 3));
    this.db
      .insert(characterMemories)
      .values({
        id,
        characterId: input.characterId,
        fact: input.fact,
        chapterSeen: input.chapterSeen,
        importance,
        category: input.category ?? null,
        createdAt: now,
      })
      .run();
    return this.getMemory(id)!;
  }

  getMemory(id: string): CharacterMemory | null {
    const rows = this.db.select().from(characterMemories).where(eq(characterMemories.id, id)).all();
    return rows[0] ? rowToMemory(rows[0]) : null;
  }

  listMemories(characterId: string, opts?: { upToChapter?: number; minImportance?: number }): CharacterMemory[] {
    const conditions = [eq(characterMemories.characterId, characterId)];
    if (opts?.upToChapter !== undefined) {
      conditions.push(lte(characterMemories.chapterSeen, opts.upToChapter));
    }
    if (opts?.minImportance !== undefined) {
      conditions.push(gte(characterMemories.importance, opts.minImportance));
    }
    const rows = this.db
      .select()
      .from(characterMemories)
      .where(and(...conditions))
      .orderBy(desc(characterMemories.importance), asc(characterMemories.chapterSeen))
      .all();
    return rows.map(rowToMemory);
  }

  /**
   * Get top-N memories ordered by importance (desc) and recency (desc),
   * filtered up to `currentChapter` so we never leak future events.
   */
  getTopMemories(characterId: string, currentChapter: number, limit = 10): CharacterMemory[] {
    const rows = this.db
      .select()
      .from(characterMemories)
      .where(
        and(
          eq(characterMemories.characterId, characterId),
          lte(characterMemories.chapterSeen, currentChapter)
        )
      )
      .orderBy(desc(characterMemories.importance), desc(characterMemories.chapterSeen))
      .limit(limit)
      .all();
    return rows.map(rowToMemory);
  }

  deleteMemory(id: string): void {
    this.db.delete(characterMemories).where(eq(characterMemories.id, id)).run();
  }

  // ─── Relationships ────────────────────────────────────────────────────────

  addRelationship(
    fromCharacterId: string,
    toCharacterId: string,
    relationship: string,
    opts?: { notes?: string; fromChapter?: number; toChapter?: number }
  ): CharacterRelationship {
    const id = `rel_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(characterRelationships)
      .values({
        id,
        fromCharacterId,
        toCharacterId,
        relationship,
        notes: opts?.notes ?? null,
        fromChapter: opts?.fromChapter ?? null,
        toChapter: opts?.toChapter ?? null,
        createdAt: now,
      })
      .run();
    const row = this.db
      .select()
      .from(characterRelationships)
      .where(eq(characterRelationships.id, id))
      .all()[0];
    if (!row) throw new Error(`Failed to insert relationship ${id}`);
    return rowToRelationship(row);
  }

  listRelationshipsFrom(characterId: string): CharacterRelationship[] {
    const rows = this.db
      .select()
      .from(characterRelationships)
      .where(eq(characterRelationships.fromCharacterId, characterId))
      .all();
    return rows.map(rowToRelationship);
  }

  listRelationshipsInvolving(characterId: string): CharacterRelationship[] {
    const rows = this.db
      .select()
      .from(characterRelationships)
      .where(
        or(
          eq(characterRelationships.fromCharacterId, characterId),
          eq(characterRelationships.toCharacterId, characterId)
        )
      )
      .all();
    return rows.map(rowToRelationship);
  }

  // ─── Aggregate context ───────────────────────────────────────────────────

  /**
   * Build the full RAG-ready context for a character at a specific chapter.
   * Combines: entity, active version, top memories, all relationships.
   */
  getContext(characterId: string, currentChapter: number, opts?: { topK?: number }): CharacterContext | null {
    const character = this.getCharacter(characterId);
    if (!character) return null;
    const activeVersion = this.getActiveVersion(characterId, currentChapter);
    const topMemories = this.getTopMemories(characterId, currentChapter, opts?.topK ?? 10);
    const relationships = this.listRelationshipsInvolving(characterId);
    return { character, activeVersion, topMemories, relationships };
  }

  /**
   * Count memories by chapter for a character (useful for UI sparklines).
   */
  memoryCountByChapter(characterId: string): Map<number, number> {
    const rows = this.db
      .select({
        chapter: characterMemories.chapterSeen,
        count: sql<number>`count(*)`,
      })
      .from(characterMemories)
      .where(eq(characterMemories.characterId, characterId))
      .groupBy(characterMemories.chapterSeen)
      .all();
    const out = new Map<number, number>();
    for (const r of rows) out.set(r.chapter, Number(r.count));
    return out;
  }
}
