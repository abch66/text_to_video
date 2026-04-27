// AccountRepository: Drizzle-backed access to `accounts` + `account_usage_log`.
//
// Sync API (better-sqlite3). Persists multi-provider account pool with credit
// balances, cooldown, fingerprint variation, and per-use audit trail.

import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import { type DB, accounts, accountUsageLog } from '@textvideo/storage';
import { randomUUID } from 'node:crypto';

import type {
  AccountEntity,
  AccountOperation,
  AccountProvider,
  AccountStatus,
  AccountUsageEntry,
  AccountSummary,
  NewAccountInput,
  RecordUsageInput,
  UpdateAccountInput,
} from './account-types.js';

function nowIso(): string {
  return new Date().toISOString();
}

function rowToAccount(row: typeof accounts.$inferSelect): AccountEntity {
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(row.tags) as unknown;
    if (Array.isArray(parsed)) tags = parsed.map((t) => String(t));
  } catch {
    /* keep [] */
  }
  let providerData: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.providerDataJson) as unknown;
    if (parsed && typeof parsed === 'object') {
      providerData = parsed as Record<string, unknown>;
    }
  } catch {
    /* keep {} */
  }
  return {
    id: row.id,
    provider: row.provider as AccountProvider,
    email: row.email,
    label: row.label,
    profilePath: row.profilePath,
    status: row.status as AccountStatus,
    cooldownUntil: row.cooldownUntil,
    hasProPlan: row.hasProPlan === null ? null : Boolean(row.hasProPlan),
    creditBalance: row.creditBalance,
    monthlyCredits: row.monthlyCredits,
    monthlyCreditsUsed: row.monthlyCreditsUsed,
    topupCredits: row.topupCredits,
    monthlyResetAt: row.monthlyResetAt,
    totalUsed: row.totalUsed,
    lastUsedAt: row.lastUsedAt,
    lastBalanceCheckAt: row.lastBalanceCheckAt,
    fingerprintSeed: row.fingerprintSeed,
    userAgentOverride: row.userAgentOverride,
    viewportOverride: row.viewportOverride,
    timezoneOverride: row.timezoneOverride,
    localeOverride: row.localeOverride,
    tags,
    providerData,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function rowToUsage(row: typeof accountUsageLog.$inferSelect): AccountUsageEntry {
  return {
    id: row.id,
    accountId: row.accountId,
    usedAt: row.usedAt,
    operation: row.operation as AccountOperation,
    itemId: row.itemId,
    cost: row.cost,
    costUsd: row.costUsd,
    success: Boolean(row.success),
    errorMessage: row.errorMessage,
    durationMs: row.durationMs,
  };
}

export class AccountRepository {
  constructor(private db: DB) {}

  // ─── CRUD ─────────────────────────────────────────────────────────────────

  createAccount(input: NewAccountInput): AccountEntity {
    const id = `acc_${randomUUID()}`;
    const now = nowIso();
    const profilePath = input.profilePath ?? `profiles/${input.provider}/${id}`;
    this.db
      .insert(accounts)
      .values({
        id,
        provider: input.provider,
        email: input.email ?? null,
        label: input.label ?? null,
        profilePath,
        status: 'active',
        hasProPlan: input.hasProPlan ?? null,
        creditBalance: input.creditBalance ?? 0,
        monthlyCredits: input.monthlyCredits ?? 0,
        monthlyCreditsUsed: 0,
        topupCredits: input.topupCredits ?? 0,
        monthlyResetAt: input.monthlyResetAt ?? null,
        totalUsed: 0,
        fingerprintSeed: input.fingerprintSeed ?? Math.floor(Math.random() * 1_000_000),
        userAgentOverride: input.userAgentOverride ?? null,
        viewportOverride: input.viewportOverride ?? null,
        timezoneOverride: input.timezoneOverride ?? null,
        localeOverride: input.localeOverride ?? null,
        tags: JSON.stringify(input.tags ?? []),
        providerDataJson: JSON.stringify(input.providerData ?? {}),
        notes: input.notes ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return this.getAccount(id)!;
  }

  getAccount(id: string): AccountEntity | null {
    const rows = this.db.select().from(accounts).where(eq(accounts.id, id)).all();
    return rows[0] ? rowToAccount(rows[0]) : null;
  }

  listAccounts(provider?: AccountProvider): AccountEntity[] {
    const q = provider
      ? this.db.select().from(accounts).where(eq(accounts.provider, provider))
      : this.db.select().from(accounts);
    const rows = q.orderBy(asc(accounts.provider), asc(accounts.createdAt)).all();
    return rows.map(rowToAccount);
  }

  countByProvider(provider: AccountProvider): number {
    const rows = this.db
      .select({ c: sql<number>`count(*)` })
      .from(accounts)
      .where(eq(accounts.provider, provider))
      .all();
    return rows[0]?.c ?? 0;
  }

  updateAccount(id: string, patch: UpdateAccountInput): AccountEntity | null {
    const updates: Record<string, unknown> = { updatedAt: nowIso() };
    if (patch.email !== undefined) updates.email = patch.email;
    if (patch.label !== undefined) updates.label = patch.label;
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.hasProPlan !== undefined) updates.hasProPlan = patch.hasProPlan;
    if (patch.creditBalance !== undefined) updates.creditBalance = patch.creditBalance;
    if (patch.monthlyCredits !== undefined) updates.monthlyCredits = patch.monthlyCredits;
    if (patch.monthlyCreditsUsed !== undefined) updates.monthlyCreditsUsed = patch.monthlyCreditsUsed;
    if (patch.topupCredits !== undefined) updates.topupCredits = patch.topupCredits;
    if (patch.monthlyResetAt !== undefined) updates.monthlyResetAt = patch.monthlyResetAt;
    if (patch.fingerprintSeed !== undefined) updates.fingerprintSeed = patch.fingerprintSeed;
    if (patch.userAgentOverride !== undefined) updates.userAgentOverride = patch.userAgentOverride;
    if (patch.viewportOverride !== undefined) updates.viewportOverride = patch.viewportOverride;
    if (patch.timezoneOverride !== undefined) updates.timezoneOverride = patch.timezoneOverride;
    if (patch.localeOverride !== undefined) updates.localeOverride = patch.localeOverride;
    if (patch.tags !== undefined) updates.tags = JSON.stringify(patch.tags);
    if (patch.providerData !== undefined) updates.providerDataJson = JSON.stringify(patch.providerData);
    if (patch.notes !== undefined) updates.notes = patch.notes;

    this.db.update(accounts).set(updates).where(eq(accounts.id, id)).run();
    return this.getAccount(id);
  }

  deleteAccount(id: string): void {
    this.db.delete(accounts).where(eq(accounts.id, id)).run();
  }

  setStatus(id: string, status: AccountStatus): void {
    this.db
      .update(accounts)
      .set({ status, updatedAt: nowIso() })
      .where(eq(accounts.id, id))
      .run();
  }

  setCooldown(id: string, untilTimestampMs: number): void {
    this.db
      .update(accounts)
      .set({ status: 'cooldown', cooldownUntil: untilTimestampMs, updatedAt: nowIso() })
      .where(eq(accounts.id, id))
      .run();
  }

  /**
   * Set credit balance and timestamp the last sync. Used by manual
   * "Đồng bộ" button or future automated balance fetcher.
   */
  syncCredits(id: string, creditBalance: number, monthlyCreditsUsed?: number): void {
    const updates: Record<string, unknown> = {
      creditBalance,
      lastBalanceCheckAt: nowIso(),
      updatedAt: nowIso(),
    };
    if (monthlyCreditsUsed !== undefined) updates.monthlyCreditsUsed = monthlyCreditsUsed;
    this.db.update(accounts).set(updates).where(eq(accounts.id, id)).run();
  }

  /**
   * Atomically debit credits. Negative `delta` reduces balance.
   * Returns the resulting balance, or null if account not found.
   */
  applyCreditDelta(id: string, delta: number): number | null {
    const acc = this.getAccount(id);
    if (!acc) return null;
    const next = Math.max(0, acc.creditBalance + delta);
    this.db
      .update(accounts)
      .set({ creditBalance: next, updatedAt: nowIso() })
      .where(eq(accounts.id, id))
      .run();
    return next;
  }

  // ─── Usage log ────────────────────────────────────────────────────────────

  recordUsage(input: RecordUsageInput): AccountUsageEntry {
    const id = `aulog_${randomUUID()}`;
    const now = nowIso();
    const cost = input.cost ?? 0;
    const success = input.success !== false;
    this.db
      .insert(accountUsageLog)
      .values({
        id,
        accountId: input.accountId,
        usedAt: now,
        operation: input.operation,
        itemId: input.itemId ?? null,
        cost,
        costUsd: input.costUsd ?? null,
        success,
        errorMessage: input.errorMessage ?? null,
        durationMs: input.durationMs ?? null,
      })
      .run();

    // Touch usage stats on the account row.
    const acc = this.getAccount(input.accountId);
    if (acc) {
      const nextUsed = acc.totalUsed + 1;
      const nextMonthly = acc.monthlyCreditsUsed + (success ? cost : 0);
      this.db
        .update(accounts)
        .set({
          totalUsed: nextUsed,
          monthlyCreditsUsed: nextMonthly,
          lastUsedAt: now,
          updatedAt: now,
        })
        .where(eq(accounts.id, input.accountId))
        .run();
      // Debit credits on success.
      if (success && cost > 0) {
        this.applyCreditDelta(input.accountId, -cost);
      }
    }

    return {
      id,
      accountId: input.accountId,
      usedAt: now,
      operation: input.operation,
      itemId: input.itemId ?? null,
      cost,
      costUsd: input.costUsd ?? null,
      success,
      errorMessage: input.errorMessage ?? null,
      durationMs: input.durationMs ?? null,
    };
  }

  listUsage(accountId: string, opts: { limit?: number } = {}): AccountUsageEntry[] {
    const limit = opts.limit ?? 50;
    const rows = this.db
      .select()
      .from(accountUsageLog)
      .where(eq(accountUsageLog.accountId, accountId))
      .orderBy(desc(accountUsageLog.usedAt))
      .limit(limit)
      .all();
    return rows.map(rowToUsage);
  }

  // ─── Aggregation ──────────────────────────────────────────────────────────

  summarize(): AccountSummary[] {
    const all = this.listAccounts();
    const byProvider = new Map<AccountProvider, AccountSummary>();
    for (const a of all) {
      let s = byProvider.get(a.provider);
      if (!s) {
        s = {
          provider: a.provider,
          total: 0,
          active: 0,
          cooldown: 0,
          disabled: 0,
          totalCredits: 0,
          totalMonthlyRemaining: 0,
        };
        byProvider.set(a.provider, s);
      }
      s.total += 1;
      if (a.status === 'active') s.active += 1;
      else if (a.status === 'cooldown') s.cooldown += 1;
      else s.disabled += 1;
      s.totalCredits += a.creditBalance;
      s.totalMonthlyRemaining += Math.max(0, a.monthlyCredits - a.monthlyCreditsUsed);
    }
    return [...byProvider.values()].sort((a, b) => a.provider.localeCompare(b.provider));
  }
}
