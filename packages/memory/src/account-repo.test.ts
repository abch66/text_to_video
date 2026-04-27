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

const __dirname = dirname(fileURLToPath(import.meta.url));

describe('AccountRepository', () => {
  let tmpDir: string;
  let sqlite: Database.Database;
  let db: DB;
  let repo: AccountRepository;

  beforeAll(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'account-test-'));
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
  });

  it('creates accounts with sensible defaults', () => {
    const a = repo.createAccount({ provider: 'kling', label: 'Kling A' });
    expect(a.id).toMatch(/^acc_/);
    expect(a.provider).toBe('kling');
    expect(a.label).toBe('Kling A');
    expect(a.status).toBe('active');
    expect(a.creditBalance).toBe(0);
    expect(a.tags).toEqual([]);
    expect(a.providerData).toEqual({});
    expect(a.profilePath).toContain('profiles/kling/');
  });

  it('stores provider-specific data + tags as JSON', () => {
    const a = repo.createAccount({
      provider: 'veo3',
      providerData: { workspaceId: 'ws_42', plan: 'pro' },
      tags: ['primary', 'paid'],
    });
    const fetched = repo.getAccount(a.id)!;
    expect(fetched.providerData).toEqual({ workspaceId: 'ws_42', plan: 'pro' });
    expect(fetched.tags).toEqual(['primary', 'paid']);
  });

  it('listAccounts filters by provider', () => {
    repo.createAccount({ provider: 'kling', label: 'K1' });
    repo.createAccount({ provider: 'kling', label: 'K2' });
    repo.createAccount({ provider: 'veo3', label: 'V1' });
    expect(repo.listAccounts('kling').length).toBe(2);
    expect(repo.listAccounts('veo3').length).toBe(1);
    expect(repo.listAccounts().length).toBe(3);
  });

  it('countByProvider returns 0 for empty pool, increments after create', () => {
    expect(repo.countByProvider('kling')).toBe(0);
    repo.createAccount({ provider: 'kling' });
    repo.createAccount({ provider: 'kling' });
    expect(repo.countByProvider('kling')).toBe(2);
    expect(repo.countByProvider('veo3')).toBe(0);
  });

  it('updateAccount patches only the provided fields', () => {
    const a = repo.createAccount({ provider: 'kling', label: 'orig' });
    const updated = repo.updateAccount(a.id, {
      label: 'renamed',
      creditBalance: 1000,
      tags: ['demo'],
    })!;
    expect(updated.label).toBe('renamed');
    expect(updated.creditBalance).toBe(1000);
    expect(updated.tags).toEqual(['demo']);
    expect(updated.email).toBe(a.email); // untouched
  });

  it('setStatus / setCooldown change status correctly', () => {
    const a = repo.createAccount({ provider: 'kling' });
    repo.setCooldown(a.id, Date.now() + 3600_000);
    let after = repo.getAccount(a.id)!;
    expect(after.status).toBe('cooldown');
    expect(after.cooldownUntil).toBeGreaterThan(Date.now());
    repo.setStatus(a.id, 'active');
    after = repo.getAccount(a.id)!;
    expect(after.status).toBe('active');
  });

  it('syncCredits records balance + lastBalanceCheckAt', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 500 });
    expect(a.lastBalanceCheckAt).toBeNull();
    repo.syncCredits(a.id, 950);
    const after = repo.getAccount(a.id)!;
    expect(after.creditBalance).toBe(950);
    expect(after.lastBalanceCheckAt).toBeTruthy();
  });

  it('applyCreditDelta clamps to >= 0 and returns new balance', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 50 });
    expect(repo.applyCreditDelta(a.id, -10)).toBe(40);
    expect(repo.applyCreditDelta(a.id, -100)).toBe(0); // clamps
    expect(repo.applyCreditDelta(a.id, 25)).toBe(25);
    expect(repo.applyCreditDelta('acc_nonexistent', -1)).toBeNull();
  });

  it('recordUsage creates audit row + debits credits + increments totalUsed', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    const usage = repo.recordUsage({
      accountId: a.id,
      operation: 'video_gen',
      itemId: 'scn_1',
      cost: 30,
      durationMs: 2400,
    });
    expect(usage.id).toMatch(/^aulog_/);
    expect(usage.cost).toBe(30);
    const after = repo.getAccount(a.id)!;
    expect(after.totalUsed).toBe(1);
    expect(after.creditBalance).toBe(70);
    expect(after.monthlyCreditsUsed).toBe(30);
    expect(after.lastUsedAt).toBeTruthy();
    const logs = repo.listUsage(a.id);
    expect(logs.length).toBe(1);
    expect(logs[0].operation).toBe('video_gen');
  });

  it('failed usage does not debit credits but still logs + bumps totalUsed', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    repo.recordUsage({
      accountId: a.id,
      operation: 'video_gen',
      cost: 30,
      success: false,
      errorMessage: 'rate limited',
    });
    const after = repo.getAccount(a.id)!;
    expect(after.totalUsed).toBe(1);
    expect(after.creditBalance).toBe(100); // unchanged
    expect(after.monthlyCreditsUsed).toBe(0);
  });

  it('summarize aggregates per-provider counts + totalCredits', () => {
    repo.createAccount({ provider: 'kling', creditBalance: 1000 });
    repo.createAccount({ provider: 'kling', creditBalance: 500 });
    const k3 = repo.createAccount({ provider: 'kling', creditBalance: 800 });
    repo.setStatus(k3.id, 'disabled');
    repo.createAccount({ provider: 'veo3', creditBalance: 200 });
    const sum = repo.summarize();
    const klingSum = sum.find((s) => s.provider === 'kling')!;
    expect(klingSum.total).toBe(3);
    expect(klingSum.active).toBe(2);
    expect(klingSum.disabled).toBe(1);
    expect(klingSum.totalCredits).toBe(2300);
    const veoSum = sum.find((s) => s.provider === 'veo3')!;
    expect(veoSum.total).toBe(1);
  });

  it('deleteAccount removes account + cascades usage log', () => {
    const a = repo.createAccount({ provider: 'kling', creditBalance: 100 });
    repo.recordUsage({ accountId: a.id, operation: 'video_gen', cost: 5 });
    expect(repo.listUsage(a.id).length).toBe(1);
    repo.deleteAccount(a.id);
    expect(repo.getAccount(a.id)).toBeNull();
    expect(repo.listUsage(a.id).length).toBe(0);
  });
});
