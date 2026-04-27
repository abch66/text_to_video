// AccountPool: pick logic for routing operations to the best available
// account in the pool. Handles cooldown expiry, sticky-session preference,
// minimum credit gating, and least-recently-used round-robin.

import type {
  AccountEntity,
  AccountProvider,
  PickAccountOptions,
  PickAccountResult,
} from './account-types.js';
import { AccountRepository } from './account-repo.js';

export class AccountPool {
  constructor(private repo: AccountRepository) {}

  /**
   * Pick the best account for `provider`. Selection rules (in order):
   * 1. If `preferAccountId` matches an eligible account → return it.
   * 2. Drop accounts whose status is `disabled` / `expired` / `banned`.
   * 3. Promote accounts whose `cooldownUntil` <= now back to `active`.
   * 4. Drop accounts with `creditBalance < minCredits` (default 1).
   * 5. Among the rest, pick the least-recently-used (oldest `lastUsedAt`,
   *    nulls first). Tiebreak: highest `creditBalance`.
   */
  pickAccount(
    provider: AccountProvider,
    opts: PickAccountOptions = {}
  ): PickAccountResult {
    const now = opts.now ?? Date.now();
    const minCredits = opts.minCredits ?? 1;
    const all = this.repo.listAccounts(provider);
    if (all.length === 0) return { ok: false, reason: 'no_account_for_provider' };

    // Auto-expire cooldown.
    for (const a of all) {
      if (
        a.status === 'cooldown' &&
        a.cooldownUntil !== null &&
        a.cooldownUntil <= now
      ) {
        this.repo.setStatus(a.id, 'active');
        a.status = 'active';
        a.cooldownUntil = null;
      }
    }

    const usable = all.filter((a) => a.status === 'active' || a.status === 'cooldown');
    if (usable.length === 0) return { ok: false, reason: 'all_disabled' };

    // Filter out cooldown that hasn't expired yet.
    const ready = usable.filter(
      (a) => a.status === 'active' || (a.cooldownUntil !== null && a.cooldownUntil <= now)
    );
    if (ready.length === 0) return { ok: false, reason: 'all_in_cooldown' };

    const withCredits = ready.filter((a) => a.creditBalance >= minCredits);
    if (withCredits.length === 0) return { ok: false, reason: 'insufficient_credits' };

    if (opts.preferAccountId) {
      const preferred = withCredits.find((a) => a.id === opts.preferAccountId);
      if (preferred) return { ok: true, account: preferred };
    }

    const sorted = [...withCredits].sort(compareForRoundRobin);
    return { ok: true, account: sorted[0]! };
  }

  /**
   * Convenience: pick + record usage in one call. Caller should still
   * `applyCreditDelta` separately if the actual cost differs from the
   * estimate, or call this with the post-hoc cost.
   */
  pickAndRecord(
    provider: AccountProvider,
    opts: PickAccountOptions & {
      operation: import('./account-types.js').AccountOperation;
      itemId?: string;
      cost?: number;
      durationMs?: number;
    }
  ): PickAccountResult {
    const picked = this.pickAccount(provider, opts);
    if (!picked.ok) return picked;
    this.repo.recordUsage({
      accountId: picked.account.id,
      operation: opts.operation,
      itemId: opts.itemId,
      cost: opts.cost,
      durationMs: opts.durationMs,
      success: true,
    });
    return { ok: true, account: this.repo.getAccount(picked.account.id) ?? picked.account };
  }
}

function compareForRoundRobin(a: AccountEntity, b: AccountEntity): number {
  // Nulls first (never used → highest priority).
  if (a.lastUsedAt === null && b.lastUsedAt !== null) return -1;
  if (a.lastUsedAt !== null && b.lastUsedAt === null) return 1;
  if (a.lastUsedAt !== b.lastUsedAt) {
    return (a.lastUsedAt ?? '').localeCompare(b.lastUsedAt ?? '');
  }
  return b.creditBalance - a.creditBalance;
}
