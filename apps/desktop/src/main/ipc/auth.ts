import { ipcMain, app } from 'electron';
import { join } from 'node:path';
import log from 'electron-log/main.js';
import { PlaywrightSessionManager, PROVIDERS } from '@textvideo/auth';
import type { Provider } from '@textvideo/auth';

let manager: PlaywrightSessionManager | null = null;

function getManager(): PlaywrightSessionManager {
  if (!manager) {
    const profileBasePath = join(app.getPath('userData'), 'profiles');
    manager = new PlaywrightSessionManager({ profileBasePath });
    log.info('[auth] PlaywrightSessionManager initialized at', profileBasePath);
  }
  return manager;
}

function isValidProvider(p: unknown): p is Provider {
  return typeof p === 'string' && (PROVIDERS as readonly string[]).includes(p);
}

export function registerAuthIpc() {
  ipcMain.handle('auth:isLoggedIn', async (_evt, provider: unknown) => {
    if (!isValidProvider(provider)) throw new Error('Invalid provider');
    return getManager().isLoggedIn(provider);
  });

  ipcMain.handle('auth:login', async (evt, provider: unknown) => {
    if (!isValidProvider(provider)) throw new Error('Invalid provider');
    await getManager().login(provider, (status) => {
      evt.sender.send(`auth:login:status:${provider}`, status);
    });
  });

  ipcMain.handle('auth:logout', async (_evt, provider: unknown) => {
    if (!isValidProvider(provider)) throw new Error('Invalid provider');
    await getManager().logout(provider);
  });
}

export async function shutdownAuth() {
  if (manager) {
    await manager.closeAll();
    manager = null;
  }
}
