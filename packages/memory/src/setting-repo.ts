// SettingRepository: Drizzle-backed access for settings_v2 + setting_references.
// Mirrors CharacterRepository shape: CRUD + fuzzy resolve + hierarchical tree + aggregate context.

import { eq, and, asc, isNull } from 'drizzle-orm';
import { type DB, settingsV2, settingReferences } from '@textvideo/storage';
import { randomUUID } from 'node:crypto';

import type {
  SettingEntity,
  SettingReference,
  SettingTreeNode,
  NewSettingInput,
  NewReferenceInput,
  SettingContext,
} from './setting-types.js';
import { DEFAULT_ANGLES } from './setting-types.js';
import { findBestMatch, type FuzzyCandidate, type FuzzyMatchResult } from './fuzzy.js';

function nowIso() {
  return new Date().toISOString();
}

function rowToSetting(row: typeof settingsV2.$inferSelect): SettingEntity {
  return {
    id: row.id,
    seriesId: row.seriesId,
    parentSettingId: row.parentSettingId,
    name: row.name,
    description: row.description,
    category: row.category,
    atmosphere: row.atmosphere,
    defaultTimeOfDay: row.defaultTimeOfDay,
    defaultWeather: row.defaultWeather,
    firstSeenChapter: row.firstSeenChapter,
    lastSeenChapter: row.lastSeenChapter,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToRef(row: typeof settingReferences.$inferSelect): SettingReference {
  return {
    id: row.id,
    settingId: row.settingId,
    angle: row.angle,
    variant: row.variant,
    imagePath: row.imagePath,
    prompt: row.prompt,
    seed: row.seed,
    status: row.status as SettingReference['status'],
    createdAt: row.createdAt,
  };
}

export class SettingRepository {
  constructor(private db: DB) {}

  // ─── Settings ─────────────────────────────────────────────────────────────

  createSetting(input: NewSettingInput): SettingEntity {
    const id = `set_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(settingsV2)
      .values({
        id,
        seriesId: input.seriesId,
        parentSettingId: input.parentSettingId ?? null,
        name: input.name,
        description: input.description,
        category: input.category ?? null,
        atmosphere: input.atmosphere ?? null,
        defaultTimeOfDay: input.defaultTimeOfDay ?? null,
        defaultWeather: input.defaultWeather ?? null,
        firstSeenChapter: input.firstSeenChapter ?? null,
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getSetting(id)!;
  }

  getSetting(id: string): SettingEntity | null {
    const rows = this.db.select().from(settingsV2).where(eq(settingsV2.id, id)).all();
    return rows[0] ? rowToSetting(rows[0]) : null;
  }

  listSettings(seriesId: string): SettingEntity[] {
    const rows = this.db
      .select()
      .from(settingsV2)
      .where(eq(settingsV2.seriesId, seriesId))
      .orderBy(asc(settingsV2.name))
      .all();
    return rows.map(rowToSetting);
  }

  /**
   * List only root-level settings (parent = null).
   */
  listRootSettings(seriesId: string): SettingEntity[] {
    const rows = this.db
      .select()
      .from(settingsV2)
      .where(and(eq(settingsV2.seriesId, seriesId), isNull(settingsV2.parentSettingId)))
      .orderBy(asc(settingsV2.name))
      .all();
    return rows.map(rowToSetting);
  }

  /**
   * List direct children of a setting.
   */
  listChildren(parentSettingId: string): SettingEntity[] {
    const rows = this.db
      .select()
      .from(settingsV2)
      .where(eq(settingsV2.parentSettingId, parentSettingId))
      .orderBy(asc(settingsV2.name))
      .all();
    return rows.map(rowToSetting);
  }

  /**
   * Build full tree (recursive) of a series. Useful for UI nav.
   */
  buildTree(seriesId: string): SettingTreeNode[] {
    const all = this.listSettings(seriesId);
    const byParent = new Map<string | null, SettingEntity[]>();
    for (const s of all) {
      const key = s.parentSettingId ?? null;
      const list = byParent.get(key) ?? [];
      list.push(s);
      byParent.set(key, list);
    }
    const build = (parentId: string | null): SettingTreeNode[] => {
      const direct = byParent.get(parentId) ?? [];
      return direct.map((s) => ({ ...s, children: build(s.id) }));
    };
    return build(null);
  }

  /**
   * Walk up the parent chain to root. Result is ordered root → ... → parent.
   * Detects cycles (returns partial chain if cycle found).
   */
  getAncestors(settingId: string): SettingEntity[] {
    const seen = new Set<string>();
    const chain: SettingEntity[] = [];
    let curId: string | null = settingId;
    while (curId !== null) {
      if (seen.has(curId)) break; // cycle guard
      seen.add(curId);
      const cur: SettingEntity | null = this.getSetting(curId);
      if (!cur) break;
      curId = cur.parentSettingId;
      if (curId !== null) {
        const parent: SettingEntity | null = this.getSetting(curId);
        if (parent) chain.unshift(parent);
      }
    }
    return chain;
  }

  updateSetting(id: string, patch: Partial<NewSettingInput>): SettingEntity | null {
    const updates: Record<string, unknown> = { updatedAt: nowIso() };
    if (patch.parentSettingId !== undefined) updates.parentSettingId = patch.parentSettingId;
    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.description !== undefined) updates.description = patch.description;
    if (patch.category !== undefined) updates.category = patch.category;
    if (patch.atmosphere !== undefined) updates.atmosphere = patch.atmosphere;
    if (patch.defaultTimeOfDay !== undefined) updates.defaultTimeOfDay = patch.defaultTimeOfDay;
    if (patch.defaultWeather !== undefined) updates.defaultWeather = patch.defaultWeather;
    if (patch.firstSeenChapter !== undefined) updates.firstSeenChapter = patch.firstSeenChapter;
    if (patch.notes !== undefined) updates.notes = patch.notes;
    this.db.update(settingsV2).set(updates).where(eq(settingsV2.id, id)).run();
    return this.getSetting(id);
  }

  /**
   * Delete a setting and recursively all descendants (manual cascade since
   * the self-reference parent_setting_id has no FK constraint).
   */
  deleteSetting(id: string): void {
    const children = this.listChildren(id);
    for (const c of children) this.deleteSetting(c.id);
    this.db.delete(settingsV2).where(eq(settingsV2.id, id)).run();
  }

  /**
   * Mark a setting as last-seen at chapter N (forward-only).
   */
  touchLastSeen(settingId: string, chapter: number): void {
    const s = this.getSetting(settingId);
    if (!s) return;
    if (s.lastSeenChapter !== null && s.lastSeenChapter >= chapter) return;
    this.db
      .update(settingsV2)
      .set({ lastSeenChapter: chapter, updatedAt: nowIso() })
      .where(eq(settingsV2.id, settingId))
      .run();
  }

  /**
   * Re-parent: move a setting under a new parent (or to root with null).
   * Validates no cycle would be created.
   */
  setParent(settingId: string, newParentId: string | null): { ok: boolean; reason?: string } {
    if (newParentId === settingId) return { ok: false, reason: 'Cannot parent self' };
    if (newParentId !== null) {
      // walk up newParent's ancestry — if we hit settingId, that's a cycle.
      const ancestors = this.getAncestors(newParentId).map((a) => a.id);
      ancestors.push(newParentId);
      if (ancestors.includes(settingId)) {
        return { ok: false, reason: 'Cycle detected' };
      }
    }
    this.db
      .update(settingsV2)
      .set({ parentSettingId: newParentId, updatedAt: nowIso() })
      .where(eq(settingsV2.id, settingId))
      .run();
    return { ok: true };
  }

  // ─── Fuzzy resolve ────────────────────────────────────────────────────────

  resolveMention(seriesId: string, mention: string, threshold = 0.7): FuzzyMatchResult | null {
    const settings = this.listSettings(seriesId);
    const candidates: FuzzyCandidate[] = settings.map((s) => ({
      id: s.id,
      name: s.name,
      aliases: [], // settings table doesn't have aliases yet — could add later
    }));
    return findBestMatch(mention, candidates, threshold);
  }

  resolveMentionsBatch(seriesId: string, mentions: string[], threshold = 0.7): Map<string, string | null> {
    const settings = this.listSettings(seriesId);
    const candidates: FuzzyCandidate[] = settings.map((s) => ({
      id: s.id,
      name: s.name,
      aliases: [],
    }));
    const out = new Map<string, string | null>();
    for (const m of mentions) {
      const match = findBestMatch(m, candidates, threshold);
      out.set(m, match?.candidateId ?? null);
    }
    return out;
  }

  // ─── References (5 angles + variants) ─────────────────────────────────────

  createReference(input: NewReferenceInput): SettingReference {
    const id = `ref_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(settingReferences)
      .values({
        id,
        settingId: input.settingId,
        angle: input.angle,
        variant: input.variant ?? null,
        prompt: input.prompt ?? null,
        createdAt: now,
      })
      .run();
    return this.getReference(id)!;
  }

  getReference(id: string): SettingReference | null {
    const rows = this.db.select().from(settingReferences).where(eq(settingReferences.id, id)).all();
    return rows[0] ? rowToRef(rows[0]) : null;
  }

  listReferences(settingId: string): SettingReference[] {
    const rows = this.db
      .select()
      .from(settingReferences)
      .where(eq(settingReferences.settingId, settingId))
      .orderBy(asc(settingReferences.angle), asc(settingReferences.variant))
      .all();
    return rows.map(rowToRef);
  }

  /**
   * Find a specific reference by (angle, variant). Returns null if not found.
   */
  findReference(settingId: string, angle: string, variant: string | null = null): SettingReference | null {
    const rows = this.db
      .select()
      .from(settingReferences)
      .where(
        and(
          eq(settingReferences.settingId, settingId),
          eq(settingReferences.angle, angle),
          variant === null
            ? isNull(settingReferences.variant)
            : eq(settingReferences.variant, variant)
        )
      )
      .all();
    return rows[0] ? rowToRef(rows[0]) : null;
  }

  /**
   * Pick best-available reference for a desired (angle, variant):
   *   1. exact match (angle + variant)
   *   2. base match (angle + null variant)
   *   3. any reference for the setting (any angle, base variant)
   *   4. null
   */
  pickBestReference(settingId: string, desiredAngle: string, desiredVariant: string | null = null): SettingReference | null {
    const exact = this.findReference(settingId, desiredAngle, desiredVariant);
    if (exact) return exact;
    if (desiredVariant !== null) {
      const base = this.findReference(settingId, desiredAngle, null);
      if (base) return base;
    }
    // fall back to any base ref
    const all = this.listReferences(settingId);
    const baseAny = all.find((r) => r.variant === null);
    return baseAny ?? all[0] ?? null;
  }

  setReferenceImage(refId: string, imagePath: string, seed?: number): void {
    const updates: Record<string, unknown> = {
      imagePath,
      status: 'ready',
    };
    if (seed !== undefined) updates.seed = seed;
    this.db.update(settingReferences).set(updates).where(eq(settingReferences.id, refId)).run();
  }

  setReferenceStatus(refId: string, status: SettingReference['status']): void {
    this.db.update(settingReferences).set({ status }).where(eq(settingReferences.id, refId)).run();
  }

  deleteReference(refId: string): void {
    this.db.delete(settingReferences).where(eq(settingReferences.id, refId)).run();
  }

  /**
   * Ensure base 5-angle references exist for a setting (idempotent).
   * Returns the references (creates pending ones for any missing angles).
   */
  ensureDefaultAngles(settingId: string): SettingReference[] {
    const existing = this.listReferences(settingId);
    const existingAngles = new Set(existing.filter((r) => r.variant === null).map((r) => r.angle));
    for (const angle of DEFAULT_ANGLES) {
      if (!existingAngles.has(angle)) {
        this.createReference({ settingId, angle });
      }
    }
    return this.listReferences(settingId);
  }

  // ─── Aggregate context (RAG-ready) ────────────────────────────────────────

  /**
   * Build the full RAG-ready context for a setting.
   * Includes parent chain (for hierarchical context), all references.
   */
  getContext(settingId: string): SettingContext | null {
    const setting = this.getSetting(settingId);
    if (!setting) return null;
    const parent = setting.parentSettingId ? this.getSetting(setting.parentSettingId) : null;
    const ancestors = this.getAncestors(settingId);
    const references = this.listReferences(settingId);
    return { setting, parent, ancestors, references };
  }
}
