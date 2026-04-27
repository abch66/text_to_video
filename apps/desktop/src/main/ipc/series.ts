// IPC handlers for Series CRUD.

import { ipcMain } from 'electron';
import { eq, asc } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import log from 'electron-log/main.js';
import { series } from '@textvideo/storage';
import { getDb } from '../db.js';

export interface SeriesRecord {
  id: string;
  name: string;
  description: string | null;
  visualMode: string;
  style: string;
  aspectRatio: string;
  languageHint: string;
  episodeMode: string;
  episodeChapterCount: number;
  defaultVideoProvider: string;
  fallbackProviderChain: string[];
  allowMixedProviders: boolean;
  worldMeta: Record<string, unknown> | null;
  status: string;
  storagePathOverride: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSeriesInput {
  name: string;
  description?: string;
  visualMode?: string;
  style?: string;
  aspectRatio?: string;
  languageHint?: string;
  episodeMode?: string;
  episodeChapterCount?: number;
  defaultVideoProvider?: string;
  fallbackProviderChain?: string[];
  allowMixedProviders?: boolean;
  storagePathOverride?: string;
}

function nowIso() {
  return new Date().toISOString();
}

function rowToSeries(row: typeof series.$inferSelect): SeriesRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visualMode: row.visualMode,
    style: row.style,
    aspectRatio: row.aspectRatio,
    languageHint: row.languageHint,
    episodeMode: row.episodeMode,
    episodeChapterCount: row.episodeChapterCount,
    defaultVideoProvider: row.defaultVideoProvider,
    fallbackProviderChain: JSON.parse(row.fallbackProviderChain) as string[],
    allowMixedProviders: Boolean(row.allowMixedProviders),
    worldMeta: row.worldMeta ? (JSON.parse(row.worldMeta) as Record<string, unknown>) : null,
    status: row.status,
    storagePathOverride: row.storagePathOverride,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function registerSeriesIpc() {
  ipcMain.handle('series:list', () => {
    const db = getDb();
    const rows = db.select().from(series).orderBy(asc(series.name)).all();
    return rows.map(rowToSeries);
  });

  ipcMain.handle('series:get', (_evt, id: string) => {
    const db = getDb();
    const rows = db.select().from(series).where(eq(series.id, id)).all();
    return rows[0] ? rowToSeries(rows[0]) : null;
  });

  ipcMain.handle('series:create', (_evt, input: CreateSeriesInput) => {
    const db = getDb();
    const id = `series_${randomUUID()}`;
    const now = nowIso();
    db.insert(series)
      .values({
        id,
        name: input.name,
        description: input.description ?? null,
        visualMode: input.visualMode ?? '2d',
        style: input.style ?? 'anime_modern',
        aspectRatio: input.aspectRatio ?? '16:9',
        languageHint: input.languageHint ?? 'vi',
        episodeMode: input.episodeMode ?? 'one_chapter',
        episodeChapterCount: input.episodeChapterCount ?? 1,
        defaultVideoProvider: input.defaultVideoProvider ?? 'kling-1.5-std',
        fallbackProviderChain: JSON.stringify(input.fallbackProviderChain ?? []),
        allowMixedProviders: input.allowMixedProviders ?? false,
        storagePathOverride: input.storagePathOverride ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    log.info(`[series] created ${id} ${input.name}`);
    const rows = db.select().from(series).where(eq(series.id, id)).all();
    return rowToSeries(rows[0]!);
  });

  ipcMain.handle('series:update', (_evt, id: string, patch: Partial<CreateSeriesInput>) => {
    const db = getDb();
    const updates: Record<string, unknown> = { updatedAt: nowIso() };
    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.description !== undefined) updates.description = patch.description;
    if (patch.visualMode !== undefined) updates.visualMode = patch.visualMode;
    if (patch.style !== undefined) updates.style = patch.style;
    if (patch.aspectRatio !== undefined) updates.aspectRatio = patch.aspectRatio;
    if (patch.languageHint !== undefined) updates.languageHint = patch.languageHint;
    if (patch.episodeMode !== undefined) updates.episodeMode = patch.episodeMode;
    if (patch.episodeChapterCount !== undefined) updates.episodeChapterCount = patch.episodeChapterCount;
    if (patch.defaultVideoProvider !== undefined) updates.defaultVideoProvider = patch.defaultVideoProvider;
    if (patch.fallbackProviderChain !== undefined) {
      updates.fallbackProviderChain = JSON.stringify(patch.fallbackProviderChain);
    }
    if (patch.allowMixedProviders !== undefined) updates.allowMixedProviders = patch.allowMixedProviders;
    if (patch.storagePathOverride !== undefined) updates.storagePathOverride = patch.storagePathOverride;
    db.update(series).set(updates).where(eq(series.id, id)).run();
    const rows = db.select().from(series).where(eq(series.id, id)).all();
    return rows[0] ? rowToSeries(rows[0]) : null;
  });

  ipcMain.handle('series:delete', (_evt, id: string) => {
    const db = getDb();
    db.delete(series).where(eq(series.id, id)).run();
    log.info(`[series] deleted ${id}`);
    return { ok: true };
  });
}
