// IPC handlers for Chapters + the auto-analysis orchestrator.
// Wraps `LlmAnalyzer` (which talks to Gemini) and persists the result via
// `AnalyzerOrchestrator` so character/setting memory accumulates over time.

import { ipcMain, app } from 'electron';
import { join } from 'node:path';
import log from 'electron-log/main.js';
import { PlaywrightSessionManager } from '@textvideo/auth';
import { LlmAnalyzer } from '@textvideo/llm-analyzer';
import {
  AnalyzerOrchestrator,
  ChapterRepository,
  CharacterRepository,
  SceneRepository,
  SettingRepository,
  type ChapterEntity,
  type OrchestratorResult,
  type OrchestratorSceneInput,
} from '@textvideo/memory';
import type { VisualMode } from '@textvideo/core';
import { getDb } from '../db.js';

interface AnalyzeChapterInput {
  seriesId: string;
  chapterNumber?: number; // optional; defaults to maxChapterNumber+1
  title?: string;
  rawText: string;
  visualMode: VisualMode;
  styleId: string;
  maxScenes?: number;
  /** If true, re-ingest into an existing chapter row (idempotent re-run). */
  chapterId?: string;
}

let sharedSessionManager: PlaywrightSessionManager | null = null;
function getSessionManager(): PlaywrightSessionManager {
  if (!sharedSessionManager) {
    const profileBasePath = join(app.getPath('userData'), 'profiles');
    sharedSessionManager = new PlaywrightSessionManager({ profileBasePath });
  }
  return sharedSessionManager;
}

function buildOrchestrator() {
  const db = getDb();
  return new AnalyzerOrchestrator({
    characters: new CharacterRepository(db),
    settings: new SettingRepository(db),
    chapters: new ChapterRepository(db),
    scenes: new SceneRepository(db),
  });
}

export function registerChaptersIpc() {
  ipcMain.handle('chapters:list', (_evt, seriesId: string): ChapterEntity[] => {
    const repo = new ChapterRepository(getDb());
    return repo.list(seriesId);
  });

  ipcMain.handle('chapters:get', (_evt, id: string): ChapterEntity | null => {
    const repo = new ChapterRepository(getDb());
    return repo.get(id);
  });

  ipcMain.handle('chapters:delete', (_evt, id: string): { ok: boolean } => {
    const repo = new ChapterRepository(getDb());
    const ok = repo.delete(id);
    return { ok };
  });

  ipcMain.handle('chapters:scenes', (_evt, chapterId: string) => {
    const repo = new SceneRepository(getDb());
    return repo.listByChapter(chapterId);
  });

  /**
   * One-shot pipeline: run the LLM analyzer, then persist the result.
   * Forwards progress events on `analyzer:progress` so the existing
   * AnalyzePanel listener still works.
   */
  ipcMain.handle(
    'chapters:analyze',
    async (
      evt,
      input: AnalyzeChapterInput
    ): Promise<{ chapter: ChapterEntity; orchestration: OrchestratorResult }> => {
      const db = getDb();
      const chapterRepo = new ChapterRepository(db);

      let chapter: ChapterEntity;
      if (input.chapterId) {
        const existing = chapterRepo.get(input.chapterId);
        if (!existing) throw new Error(`chapter ${input.chapterId} not found`);
        // refresh raw text if user re-analyzes with new content
        chapter =
          chapterRepo.update(existing.id, {
            rawText: input.rawText,
            status: 'analyzing',
            errorMessage: null,
          }) ?? existing;
      } else {
        const number = input.chapterNumber ?? chapterRepo.maxChapterNumber(input.seriesId) + 1;
        const title = input.title?.trim() || `Chương ${number}`;
        chapter = chapterRepo.create({
          seriesId: input.seriesId,
          chapterNumber: number,
          title,
          rawText: input.rawText,
        });
        chapterRepo.update(chapter.id, { status: 'analyzing' });
      }

      log.info('[orchestrator] analyzing', {
        chapterId: chapter.id,
        chapterNumber: chapter.chapterNumber,
        textLength: input.rawText.length,
      });

      const analyzer = new LlmAnalyzer(getSessionManager());
      const send = (channel: string, payload: unknown) => evt.sender.send(channel, payload);

      try {
        const result = await analyzer.analyze({
          sourceText: input.rawText,
          visualMode: input.visualMode,
          styleId: input.styleId,
          ...(input.maxScenes !== undefined ? { maxScenes: input.maxScenes } : {}),
          onProgress: (p) => send('analyzer:progress', p),
        });

        const scenes: OrchestratorSceneInput[] = result.scenes.map((s) => ({
          index: s.index,
          settingName: s.settingName,
          characterNames: s.characterNames,
          summary: s.summary,
          actionDescription: s.actionDescription,
          dialogues: s.dialogues,
          narration: s.narration,
          estimatedDurationSec: s.estimatedDurationSec,
          moodHint: s.moodHint,
        }));

        const orchestration = buildOrchestrator().ingest({
          seriesId: input.seriesId,
          chapterId: chapter.id,
          chapterNumber: chapter.chapterNumber,
          storyBible: result.storyBible,
          scenes,
        });

        const updated = chapterRepo.get(chapter.id)!;
        log.info('[orchestrator] done', {
          chapterId: chapter.id,
          characters: orchestration.characterResolutions.length,
          settings: orchestration.settingResolutions.length,
          scenes: orchestration.scenesPersisted,
        });
        return { chapter: updated, orchestration };
      } catch (e) {
        chapterRepo.update(chapter.id, {
          status: 'failed',
          errorMessage: e instanceof Error ? e.message : String(e),
        });
        log.error('[orchestrator] failed', e);
        throw e;
      }
    }
  );
}
