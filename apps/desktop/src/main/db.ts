// Singleton DB connection + migrations for the Electron main process.
// Stored in app userData dir; per-series storage override is handled at the series level.

import { app } from 'electron';
import { join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import log from 'electron-log/main.js';
import { openDb, runMigrations, type DB } from '@textvideo/storage';

let cachedDb: DB | null = null;

export function getDb(): DB {
  if (cachedDb) return cachedDb;

  const dataDir = join(app.getPath('userData'), 'data');
  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });
  const dbPath = join(dataDir, 'textvideo.db');

  log.info(`[db] opening ${dbPath}`);
  runMigrations(dbPath);
  cachedDb = openDb(dbPath);
  return cachedDb;
}
