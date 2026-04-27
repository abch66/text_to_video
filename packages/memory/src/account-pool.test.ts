import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import * as schema from '@textvideo/storage';
import type { DB } from '@textvideo/storage';
import { AccountRepository } from './account-repo.js';
import { AccountPool } from './account-pool.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('AccountPool', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let repo: AccountRepository;
  let pool: AccountPool;

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'pool-test-'));
    const dbPath = join(tmpDir, 'test.db');
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    db = drizzle(sqlite, { schema });
    migrate(db, {
      migrationsFolder: join(__dirname, '..', '..', 'storage', 'drizzle'),
    });
  });

  afterAll(() => {
    sqlite.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    db.delete(schema.accountUsageLog).run();
    db.delete(schema.accounts).run();
    repo = new AccountRepository(db);
    pool = new AccountPool(repo);
  });

  it('returns no_account_for_provider when pool is empty', () => {
    const r = pool.pickAccount('kling');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('no_account_for_provider');
  });

  it('returns the unique active account when only one exists', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const r = pool.pickAccount('kling');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).toBe(a.id);
  });

  it('round-robin picks least-recently-used account', () => {
    const a1 = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const a2 = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const a3 = repo.createAccount({ provider: 'kling', creditBalance: 100 });

    // a1 used most recently, a2 a bit ago, a3 never. Set lastUsedAt
    // deterministically via raw SQL.
    sqlite.prepare(`UPDATE accounts SET last_used_at = ? WHERE id = ?`).run('2026-04-26T10:00:00Z', a1.id);
    sqlite.prepare(`UPDATE accounts SET last_used_at = ? WHERE id = ?`).run('2026-04-26T08:00:00Z', a2.id);
    // a3 stays null (never used).

    const r = pool.pickAccount('kling');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).toBe(a3.id);
  });

  it('skips accounts with insufficient credits', () => {
    const lowCredits = repo.createAccount({ provider: 'kling', creditBalance: 0 });
    const okCredits = repo.createAccount({ provider: 'kling', creditBalance: 50 });
    const r = pool.pickAccount('kling', { minCredits: 1 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).toBe(okCredits.id);

    repo.updateAccount(okCredits.id, { creditBalance: 0 });
    const r2 = pool.pickAccount('kling', { minCredits: 1 });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.reason).toBe('insufficient_credits');
  });

  it('skips disabled / banned / expired accounts', () => {
    const disabled = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const expired = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const ok = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    repo.setStatus(disabled.id, 'disabled');
    repo.setStatus(expired.id, 'expired');
    const r = pool.pickAccount('kling');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).toBe(ok.id);
  });

  it('treats cooldown as unusable until cooldownUntil <= now', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const future = Date.now() + 3600_000;
    repo.setCooldown(a.id, future);

    let r = pool.pickAccount('kling');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('all_in_cooldown');

    // Simulate time passing: now > cooldownUntil → auto-promotes back to active.
    r = pool.pickAccount('kling', { now: future + 1 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.account.id).toBe(a.id);
      expect(r.account.status).toBe('active');
    }
    // And the row should now be `active` in DB.
    expect(repo.getAccount(a.id)!.status).toBe('active');
  });

  it('honours preferAccountId (sticky session) when eligible', () => {
    const a1 = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const a2 = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const a3 = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    sqlite.prepare(`UPDATE accounts SET last_used_at = ? WHERE id = ?`).run('2026-04-26T08:00:00Z', a3.id);
    // Without preference, round-robin picks a1 or a2 (never used) — let's verify a3 is NOT picked.
    let r = pool.pickAccount('kling');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).not.toBe(a3.id);
    // With preference, a3 wins even though it's most recent.
    r = pool.pickAccount('kling', { preferAccountId: a3.id });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).toBe(a3.id);
  });

  it('preferAccountId is ignored if the account is disabled or out of credits', () => {
    const a1 = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const a2 = repo.createAccount({ provider: 'kling', creditBalance: 0 });
    const r = pool.pickAccount('kling', { preferAccountId: a2.id, minCredits: 1 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.account.id).toBe(a1.id);
  });

  it('pickAndRecord debits credits and bumps totalUsed', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const r = pool.pickAndRecord('kling', { operation: 'video_gen', cost: 30 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.account.id).toBe(a.id);
      expect(r.account.totalUsed).toBe(1);
      expect(r.account.creditBalance).toBe(70);
    }
  });
});
