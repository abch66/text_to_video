import { app, BrowserWindow, shell } from 'electron';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import log from 'electron-log/main.js';
import { registerAuthIpc, shutdownAuth } from './ipc/auth.js';
import { registerAnalyzerIpc } from './ipc/analyzer.js';
import { registerSeriesIpc } from './ipc/series.js';
import { registerCharactersIpc } from './ipc/characters.js';
import { registerSettingsIpc } from './ipc/settings.js';
import { registerChaptersIpc } from './ipc/chapters.js';
import { registerAccountsIpc } from './ipc/accounts.js';
import { registerKeyframesIpc } from './ipc/keyframes.js';
import { registerVideosIpc } from './ipc/videos.js';
import { registerPipelineIpc } from './ipc/pipeline.js';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

log.initialize();
log.info('App starting…');

registerAuthIpc();
registerAnalyzerIpc();
registerSeriesIpc();
registerCharactersIpc();
registerSettingsIpc();
registerChaptersIpc();
registerAccountsIpc();
registerKeyframesIpc();
registerVideosIpc();
registerPipelineIpc();

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    title: 'TextVideo',
    show: false,
    backgroundColor: '#0b0f19',
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  win.on('ready-to-show', () => win.show());

  win.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return win;
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  await shutdownAuth();
});
