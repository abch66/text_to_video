import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export function runMigrations(dbPath: string) {
  const sqlite = new Database(dbPath);
  const db = drizzle(sqlite);
  migrate(db, { migrationsFolder: join(__dirname, '..', 'drizzle') });
  sqlite.close();
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const dbPath = process.argv[2] ?? './dev.db';
  console.log(`Running migrations on ${dbPath}`);
  runMigrations(dbPath);
  console.log('Done.');
}
