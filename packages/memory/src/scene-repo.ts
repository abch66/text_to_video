// SceneRepository: Drizzle wrapper over `scenes_v2`. The orchestrator persists
// one row per scene returned by the LLM analyzer, with character_refs linked
// to the version that was active for the chapter.

import { eq, asc } from 'drizzle-orm';
import { type DB, scenesV2 } from '@textvideo/storage';
import { randomUUID } from 'node:crypto';

export type SceneStatus =
  | 'pending'
  | 'queued'
  | 'generating'
  | 'rendering'
  | 'ready'
  | 'failed';

export interface SceneCharacterRef {
  characterId: string;
  versionId: string | null;
  /** Free-form descriptor: 'speaker' | 'present' | 'mentioned' | etc. */
  role?: string;
}

export interface SceneDialogue {
  characterId: string | null; // null when speaker is unknown / narrator
  characterName: string;
  text: string;
}

export interface SceneEntity {
  id: string;
  chapterId: string;
  orderIndex: number;
  title: string;
  summary: string;
  settingId: string | null;
  settingAngle: string | null;
  settingVariant: string | null;
  characters: SceneCharacterRef[];
  cameraHint: string | null;
  motionHint: string | null;
  shotType: string | null;
  isFlashback: boolean;
  flashbackTargetChapter: number | null;
  narration: string | null;
  dialogues: SceneDialogue[];
  durationHintSec: number;
  keyframeStartPath: string | null;
  keyframeEndPath: string | null;
  videoPath: string | null;
  audioPath: string | null;
  finalScenePath: string | null;
  videoProviderOverride: string | null;
  criticScore: number | null;
  criticPassed: boolean | null;
  criticIssues: string[] | null;
  regenAttempts: number;
  status: SceneStatus;
  errorMessage: string | null;
  createdAt: string;
}

export interface NewSceneInput {
  chapterId: string;
  orderIndex: number;
  title: string;
  summary: string;
  settingId?: string | null;
  settingAngle?: string | null;
  settingVariant?: string | null;
  characters?: SceneCharacterRef[];
  cameraHint?: string | null;
  motionHint?: string | null;
  shotType?: string | null;
  isFlashback?: boolean;
  flashbackTargetChapter?: number | null;
  narration?: string | null;
  dialogues?: SceneDialogue[];
  durationHintSec?: number;
}

function nowIso() {
  return new Date().toISOString();
}

function rowToScene(row: typeof scenesV2.$inferSelect): SceneEntity {
  return {
    id: row.id,
    chapterId: row.chapterId,
    orderIndex: row.orderIndex,
    title: row.title,
    summary: row.summary,
    settingId: row.settingId,
    settingAngle: row.settingAngle,
    settingVariant: row.settingVariant,
    characters: JSON.parse(row.charactersJson) as SceneCharacterRef[],
    cameraHint: row.cameraHint,
    motionHint: row.motionHint,
    shotType: row.shotType,
    isFlashback: Boolean(row.isFlashback),
    flashbackTargetChapter: row.flashbackTargetChapter,
    narration: row.narration,
    dialogues: JSON.parse(row.dialoguesJson) as SceneDialogue[],
    durationHintSec: row.durationHintSec,
    keyframeStartPath: row.keyframeStartPath,
    keyframeEndPath: row.keyframeEndPath,
    videoPath: row.videoPath,
    audioPath: row.audioPath,
    finalScenePath: row.finalScenePath,
    videoProviderOverride: row.videoProviderOverride,
    criticScore: row.criticScore,
    criticPassed: row.criticPassed === null ? null : Boolean(row.criticPassed),
    criticIssues: row.criticIssuesJson ? (JSON.parse(row.criticIssuesJson) as string[]) : null,
    regenAttempts: row.regenAttempts,
    status: row.status as SceneStatus,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt,
  };
}

export class SceneRepository {
  constructor(private db: DB) {}

  create(input: NewSceneInput): SceneEntity {
    const id = `scn_${randomUUID()}`;
    const now = nowIso();
    this.db
      .insert(scenesV2)
      .values({
        id,
        chapterId: input.chapterId,
        orderIndex: input.orderIndex,
        title: input.title,
        summary: input.summary,
        settingId: input.settingId ?? null,
        settingAngle: input.settingAngle ?? null,
        settingVariant: input.settingVariant ?? null,
        charactersJson: JSON.stringify(input.characters ?? []),
        cameraHint: input.cameraHint ?? null,
        motionHint: input.motionHint ?? null,
        shotType: input.shotType ?? null,
        isFlashback: input.isFlashback ?? false,
        flashbackTargetChapter: input.flashbackTargetChapter ?? null,
        narration: input.narration ?? null,
        dialoguesJson: JSON.stringify(input.dialogues ?? []),
        durationHintSec: input.durationHintSec ?? 8,
        createdAt: now,
      })
      .run();
    return this.get(id)!;
  }

  get(id: string): SceneEntity | null {
    const rows = this.db.select().from(scenesV2).where(eq(scenesV2.id, id)).all();
    return rows[0] ? rowToScene(rows[0]) : null;
  }

  listByChapter(chapterId: string): SceneEntity[] {
    const rows = this.db
      .select()
      .from(scenesV2)
      .where(eq(scenesV2.chapterId, chapterId))
      .orderBy(asc(scenesV2.orderIndex))
      .all();
    return rows.map(rowToScene);
  }

  /**
   * Wipe scenes for a chapter (used when re-analyzing). Cascading FKs would
   * also delete provider_jobs etc., but we keep the orchestrator idempotent
   * by clearing only this chapter's scenes.
   */
  deleteByChapter(chapterId: string): number {
    const res = this.db.delete(scenesV2).where(eq(scenesV2.chapterId, chapterId)).run();
    return res.changes;
  }

  setStatus(id: string, status: SceneStatus, errorMessage?: string | null): void {
    this.db
      .update(scenesV2)
      .set({ status, errorMessage: errorMessage ?? null })
      .where(eq(scenesV2.id, id))
      .run();
  }

  setKeyframe(
    id: string,
    kind: 'start' | 'end',
    imagePath: string,
  ): void {
    const col = kind === 'start' ? { keyframeStartPath: imagePath } : { keyframeEndPath: imagePath };
    this.db.update(scenesV2).set(col).where(eq(scenesV2.id, id)).run();
  }

  setCritic(
    id: string,
    verdict: { score: number; passed: boolean; issues: string[] },
  ): void {
    this.db
      .update(scenesV2)
      .set({
        criticScore: verdict.score,
        criticPassed: verdict.passed,
        criticIssuesJson: JSON.stringify(verdict.issues),
      })
      .where(eq(scenesV2.id, id))
      .run();
  }

  setVideo(id: string, videoPath: string): void {
    this.db.update(scenesV2).set({ videoPath }).where(eq(scenesV2.id, id)).run();
  }

  setAudio(id: string, audioPath: string): void {
    this.db.update(scenesV2).set({ audioPath }).where(eq(scenesV2.id, id)).run();
  }

  setFinal(id: string, finalScenePath: string): void {
    this.db.update(scenesV2).set({ finalScenePath }).where(eq(scenesV2.id, id)).run();
  }

  setVideoProviderOverride(id: string, provider: string | null): void {
    this.db
      .update(scenesV2)
      .set({ videoProviderOverride: provider })
      .where(eq(scenesV2.id, id))
      .run();
  }

  incrementRegenAttempts(id: string): void {
    const cur = this.get(id);
    if (!cur) return;
    this.db
      .update(scenesV2)
      .set({ regenAttempts: cur.regenAttempts + 1 })
      .where(eq(scenesV2.id, id))
      .run();
  }
}
