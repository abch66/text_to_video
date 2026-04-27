import { ipcMain, app } from 'electron';
import { join } from 'node:path';
import log from 'electron-log/main.js';
import { PlaywrightSessionManager } from '@textvideo/auth';
import { LlmAnalyzer } from '@textvideo/llm-analyzer';
import type { VisualMode } from '@textvideo/core';

interface AnalyzeRequest {
  sourceText: string;
  visualMode: VisualMode;
  styleId: string;
  maxScenes?: number;
}

let sharedSessionManager: PlaywrightSessionManager | null = null;
function getSessionManager(): PlaywrightSessionManager {
  if (!sharedSessionManager) {
    const profileBasePath = join(app.getPath('userData'), 'profiles');
    sharedSessionManager = new PlaywrightSessionManager({ profileBasePath });
  }
  return sharedSessionManager;
}

export function registerAnalyzerIpc() {
  ipcMain.handle('analyzer:analyze', async (evt, req: AnalyzeRequest) => {
    log.info('[analyzer] start', {
      length: req.sourceText.length,
      visualMode: req.visualMode,
      styleId: req.styleId,
    });

    const analyzer = new LlmAnalyzer(getSessionManager());
    const send = (channel: string, payload: unknown) => evt.sender.send(channel, payload);

    try {
      const result = await analyzer.analyze({
        sourceText: req.sourceText,
        visualMode: req.visualMode,
        styleId: req.styleId,
        ...(req.maxScenes !== undefined ? { maxScenes: req.maxScenes } : {}),
        onProgress: (p) => send('analyzer:progress', p),
      });
      log.info('[analyzer] done', {
        characters: result.storyBible.characters.length,
        scenes: result.scenes.length,
      });
      return result;
    } catch (e) {
      log.error('[analyzer] failed', e);
      throw e;
    }
  });
}
