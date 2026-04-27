// IPC handlers for Characters / Versions / Memories.

import { ipcMain } from 'electron';
import log from 'electron-log/main.js';
import { CharacterRepository, type NewCharacterInput, type NewVersionInput, type NewMemoryInput } from '@textvideo/memory';
import { getDb } from '../db.js';

function repo() {
  return new CharacterRepository(getDb());
}

export function registerCharactersIpc() {
  // Characters
  ipcMain.handle('characters:list', (_evt, seriesId: string) => repo().listCharacters(seriesId));
  ipcMain.handle('characters:get', (_evt, id: string) => repo().getCharacter(id));
  ipcMain.handle('characters:create', (_evt, input: NewCharacterInput) => {
    const c = repo().createCharacter(input);
    log.info(`[characters] created ${c.id} ${c.name}`);
    return c;
  });
  ipcMain.handle('characters:update', (_evt, id: string, patch: Partial<NewCharacterInput>) =>
    repo().updateCharacter(id, patch)
  );
  ipcMain.handle('characters:delete', (_evt, id: string) => {
    repo().deleteCharacter(id);
    return { ok: true };
  });
  ipcMain.handle('characters:addAlias', (_evt, id: string, alias: string) => {
    repo().addAlias(id, alias);
    return repo().getCharacter(id);
  });
  ipcMain.handle('characters:setLocked', (_evt, id: string, locked: boolean) => {
    repo().setLocked(id, locked);
    return repo().getCharacter(id);
  });
  ipcMain.handle('characters:resolveMention', (_evt, seriesId: string, mention: string) =>
    repo().resolveMention(seriesId, mention)
  );

  // Versions
  ipcMain.handle('characters:listVersions', (_evt, characterId: string) =>
    repo().listVersions(characterId)
  );
  ipcMain.handle('characters:getActiveVersion', (_evt, characterId: string, chapter: number) =>
    repo().getActiveVersion(characterId, chapter)
  );
  ipcMain.handle('characters:createVersion', (_evt, input: NewVersionInput) => {
    const v = repo().createVersion(input);
    log.info(`[characters] created version ${v.id} (v${v.versionNumber}) for ${input.characterId}`);
    return v;
  });
  ipcMain.handle(
    'characters:setVersionImage',
    (
      _evt,
      versionId: string,
      primaryPath: string,
      allAngles?: Record<string, string>,
      seed?: number
    ) => {
      repo().setVersionReferenceImage(versionId, primaryPath, allAngles, seed);
      return repo().getVersion(versionId);
    }
  );

  // Memories
  ipcMain.handle('characters:listMemories', (_evt, characterId: string, opts?: { upToChapter?: number; minImportance?: number }) =>
    repo().listMemories(characterId, opts)
  );
  ipcMain.handle('characters:getTopMemories', (_evt, characterId: string, currentChapter: number, limit?: number) =>
    repo().getTopMemories(characterId, currentChapter, limit)
  );
  ipcMain.handle('characters:addMemory', (_evt, input: NewMemoryInput) => repo().addMemory(input));
  ipcMain.handle('characters:deleteMemory', (_evt, id: string) => {
    repo().deleteMemory(id);
    return { ok: true };
  });

  // Relationships
  ipcMain.handle(
    'characters:addRelationship',
    (
      _evt,
      fromId: string,
      toId: string,
      relationship: string,
      opts?: { notes?: string; fromChapter?: number; toChapter?: number }
    ) => repo().addRelationship(fromId, toId, relationship, opts)
  );
  ipcMain.handle('characters:listRelationships', (_evt, characterId: string) =>
    repo().listRelationshipsInvolving(characterId)
  );

  // Aggregate
  ipcMain.handle(
    'characters:getContext',
    (_evt, characterId: string, currentChapter: number, opts?: { topK?: number }) =>
      repo().getContext(characterId, currentChapter, opts)
  );
}
