// ChapterRepository: thin Drizzle wrapper over the `chapters` table for the
// auto-analysis pipeline. Used by the orchestrator to persist a chapter row
// before extracting characters/settings/scenes.

import { eq, and, asc, desc } from 'drizzle-orm';
import { type DB, chapters } from '@textvideo/storage';
import { randomUUID } from 'node:crypto';

export type ChapterStatus =
  | 'imported'
  | 'analyzing'
  | 'analyzed'
  | 'rendering'
  | 'rendered'
  | 'failed';

export interface ChapterEntity {
  id: string;
  seriesId: string;
  arcId: string | null;
  chapterNumber: number;
  title: string;
  rawText: string;
  chapterBibleJson: string | null;
  status: ChapterStatus;
  episodeId: string | null;
  videoProviderOverride: string | null;
  errorMessage: string | null;
  importedAt: string;
  analyzedAt: string | null;
  renderedAt: string | null;
}

export interface NewChapterInput {
  seriesId: string;
  arcId?: string | null;
  chapterNumber: number;
  title: string;
  rawText: string;
}

function nowIso() {
  return new Date().toISOString();
}

function rowToChapter(row: typeof chapters.$inferSelect): ChapterEntity {
  return {
    id: row.id,
    seriesId: row.seriesId,
    arcId: row.arcId,
    chapterNumber: row.chapterNumber,
    title: row.title,
    rawText: row.rawText,
    chapterBibleJson: row.chapterBibleJson,
    status: row.status as ChapterStatus,
    episodeId: row.episodeId,
    videoProviderOverride: row.videoProviderOverride,
    errorMessage: row.errorMessage,
    importedAt: row.importedAt,
    analyzedAt: row.analyzedAt,
    renderedAt: row.renderedAt,
  };
}

export class ChapterRepository {
  constructor(private db: DB) {}

  create(input: NewChapterInput): ChapterEntity {
    const id = `chap_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(chapters)
      .values({
        id,
        seriesId: input.seriesId,
        arcId: input.arcId ?? null,
        chapterNumber: input.chapterNumber,
        title: input.title,
        rawText: input.rawText,
        status: 'imported',
        importedAt: now,
      })
      .run();
    return this.get(id)!;
  }

  get(id: string): ChapterEntity | null {
    const rows = this.db.select().from(chapters).where(eq(chapters.id, id)).all();
    return rows[0] ? rowToChapter(rows[0]) : null;
  }

  getByNumber(seriesId: string, chapterNumber: number): ChapterEntity | null {
    const rows = this.db
      .select()
      .from(chapters)
      .where(and(eq(chapters.seriesId, seriesId), eq(chapters.chapterNumber, chapterNumber)))
      .all();
    return rows[0] ? rowToChapter(rows[0]) : null;
  }

  list(seriesId: string): ChapterEntity[] {
    const rows = this.db
      .select()
      .from(chapters)
      .where(eq(chapters.seriesId, seriesId))
      .orderBy(asc(chapters.chapterNumber))
      .all();
    return rows.map(rowToChapter);
  }

  /**
   * Returns the highest existing chapter number for a series, or 0 if none.
   * Used by the orchestrator UI to default the next chapter number.
   */
  maxChapterNumber(seriesId: string): number {
    const rows = this.db
      .select({ n: chapters.chapterNumber })
      .from(chapters)
      .where(eq(chapters.seriesId, seriesId))
      .orderBy(desc(chapters.chapterNumber))
      .limit(1)
      .all();
    return rows[0]?.n ?? 0;
  }

  update(
    id: string,
    patch: Partial<{
      title: string;
      rawText: string;
      chapterBibleJson: string | null;
      status: ChapterStatus;
      episodeId: string | null;
      videoProviderOverride: string | null;
      errorMessage: string | null;
    }>
  ): ChapterEntity | null {
    const updates: Record<string, unknown> = {};
    if (patch.title !== undefined) updates.title = patch.title;
    if (patch.rawText !== undefined) updates.rawText = patch.rawText;
    if (patch.chapterBibleJson !== undefined) updates.chapterBibleJson = patch.chapterBibleJson;
    if (patch.status !== undefined) {
      updates.status = patch.status;
      if (patch.status === 'analyzed') updates.analyzedAt = nowIso();
      if (patch.status === 'rendered') updates.renderedAt = nowIso();
    }
    if (patch.episodeId !== undefined) updates.episodeId = patch.episodeId;
    if (patch.videoProviderOverride !== undefined)
      updates.videoProviderOverride = patch.videoProviderOverride;
    if (patch.errorMessage !== undefined) updates.errorMessage = patch.errorMessage;
    if (Object.keys(updates).length === 0) return this.get(id);
    this.db.update(chapters).set(updates).where(eq(chapters.id, id)).run();
    return this.get(id);
  }

  delete(id: string): boolean {
    const res = this.db.delete(chapters).where(eq(chapters.id, id)).run();
    return res.changes > 0;
  }
}
