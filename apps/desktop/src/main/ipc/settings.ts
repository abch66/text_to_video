// IPC handlers for Settings (backgrounds) + References.

import { ipcMain } from 'electron';
import log from 'electron-log/main.js';
import { SettingRepository, type NewSettingInput, type NewReferenceInput } from '@textvideo/memory';
import { getDb } from '../db.js';

function repo() {
  return new SettingRepository(getDb());
}

export function registerSettingsIpc() {
  // Settings CRUD
  ipcMain.handle('settings:list', (_evt, seriesId: string) => repo().listSettings(seriesId));
  ipcMain.handle('settings:listRoots', (_evt, seriesId: string) => repo().listRootSettings(seriesId));
  ipcMain.handle('settings:listChildren', (_evt, parentId: string) => repo().listChildren(parentId));
  ipcMain.handle('settings:tree', (_evt, seriesId: string) => repo().buildTree(seriesId));
  ipcMain.handle('settings:get', (_evt, id: string) => repo().getSetting(id));
  ipcMain.handle('settings:create', (_evt, input: NewSettingInput) => {
    const s = repo().createSetting(input);
    log.info(`[settings] created ${s.id} ${s.name}`);
    return s;
  });
  ipcMain.handle('settings:update', (_evt, id: string, patch: Partial<NewSettingInput>) =>
    repo().updateSetting(id, patch)
  );
  ipcMain.handle('settings:delete', (_evt, id: string) => {
    repo().deleteSetting(id);
    return { ok: true };
  });
  ipcMain.handle('settings:setParent', (_evt, id: string, newParentId: string | null) =>
    repo().setParent(id, newParentId)
  );
  ipcMain.handle('settings:resolveMention', (_evt, seriesId: string, mention: string) =>
    repo().resolveMention(seriesId, mention)
  );

  // References (5 angles + atmosphere variants)
  ipcMain.handle('settings:listReferences', (_evt, settingId: string) => repo().listReferences(settingId));
  ipcMain.handle('settings:ensureDefaultAngles', (_evt, settingId: string) =>
    repo().ensureDefaultAngles(settingId)
  );
  ipcMain.handle(
    'settings:findReference',
    (_evt, settingId: string, angle: string, variant: string | null) =>
      repo().findReference(settingId, angle, variant)
  );
  ipcMain.handle(
    'settings:pickBestReference',
    (_evt, settingId: string, angle: string, variant: string | null) =>
      repo().pickBestReference(settingId, angle, variant)
  );
  ipcMain.handle('settings:createReference', (_evt, input: NewReferenceInput) =>
    repo().createReference(input)
  );
  ipcMain.handle(
    'settings:setReferenceImage',
    (_evt, refId: string, imagePath: string, seed?: number) => {
      repo().setReferenceImage(refId, imagePath, seed);
      return repo().getReference(refId);
    }
  );
  ipcMain.handle('settings:deleteReference', (_evt, refId: string) => {
    repo().deleteReference(refId);
    return { ok: true };
  });

  // Aggregate
  ipcMain.handle('settings:getContext', (_evt, settingId: string) => repo().getContext(settingId));
}
