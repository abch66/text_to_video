// IPC handlers for the multi-account pool tab.

import { ipcMain } from 'electron';
import log from 'electron-log/main.js';
import {
  AccountRepository,
  AccountPool,
  type AccountEntity,
  type AccountOperation,
  type AccountProvider,
  type AccountSummary,
  type AccountUsageEntry,
  type NewAccountInput,
  type PickAccountOptions,
  type PickAccountResult,
  type RecordUsageInput,
  type UpdateAccountInput,
  DEFAULT_CEILINGS,
} from '@textvideo/memory';
import { getDb } from '../db.js';

function buildRepo(): AccountRepository {
  return new AccountRepository(getDb());
}

function buildPool(repo: AccountRepository): AccountPool {
  return new AccountPool(repo);
}

export interface AccountCeilingCheck {
  ok: boolean;
  count: number;
  hardCeiling: number;
  softCap: number;
  approachingCap: boolean;
}

export function registerAccountsIpc() {
  ipcMain.handle('accounts:list', (_evt, provider?: AccountProvider): AccountEntity[] => {
    return buildRepo().listAccounts(provider);
  });

  ipcMain.handle('accounts:get', (_evt, id: string): AccountEntity | null => {
    return buildRepo().getAccount(id);
  });

  ipcMain.handle('accounts:summarize', (): AccountSummary[] => {
    return buildRepo().summarize();
  });

  ipcMain.handle(
    'accounts:checkCeiling',
    (_evt, provider: AccountProvider): AccountCeilingCheck => {
      const repo = buildRepo();
      const count = repo.countByProvider(provider);
      return {
        ok: count < DEFAULT_CEILINGS.perProvider,
        count,
        hardCeiling: DEFAULT_CEILINGS.perProvider,
        softCap: DEFAULT_CEILINGS.softCap,
        approachingCap: count >= DEFAULT_CEILINGS.perProvider - 1,
      };
    }
  );

  ipcMain.handle('accounts:create', (_evt, input: NewAccountInput): AccountEntity => {
    const repo = buildRepo();
    const count = repo.countByProvider(input.provider);
    if (count >= DEFAULT_CEILINGS.perProvider) {
      throw new Error(
        `Provider ${input.provider} đã đạt giới hạn ${DEFAULT_CEILINGS.perProvider} tài khoản. Xoá bớt trước khi thêm mới.`
      );
    }
    const acc = repo.createAccount(input);
    log.info(`[accounts] created ${acc.id} provider=${acc.provider} label=${acc.label ?? '-'}`);
    return acc;
  });

  ipcMain.handle(
    'accounts:update',
    (_evt, id: string, patch: UpdateAccountInput): AccountEntity | null => {
      return buildRepo().updateAccount(id, patch);
    }
  );

  ipcMain.handle('accounts:delete', (_evt, id: string): { ok: boolean } => {
    buildRepo().deleteAccount(id);
    return { ok: true };
  });

  ipcMain.handle(
    'accounts:setStatus',
    (_evt, id: string, status: AccountEntity['status']): AccountEntity | null => {
      const repo = buildRepo();
      repo.setStatus(id, status);
      return repo.getAccount(id);
    }
  );

  ipcMain.handle(
    'accounts:setCooldown',
    (_evt, id: string, untilTimestampMs: number): AccountEntity | null => {
      const repo = buildRepo();
      repo.setCooldown(id, untilTimestampMs);
      return repo.getAccount(id);
    }
  );

  ipcMain.handle(
    'accounts:syncCredits',
    (_evt, id: string, balance: number, monthlyUsed?: number): AccountEntity | null => {
      const repo = buildRepo();
      repo.syncCredits(id, balance, monthlyUsed);
      const after = repo.getAccount(id);
      if (after) log.info(`[accounts] synced credits ${id} → ${balance}`);
      return after;
    }
  );

  ipcMain.handle(
    'accounts:applyCreditDelta',
    (_evt, id: string, delta: number): number | null => {
      return buildRepo().applyCreditDelta(id, delta);
    }
  );

  ipcMain.handle(
    'accounts:listUsage',
    (_evt, id: string, opts?: { limit?: number }): AccountUsageEntry[] => {
      return buildRepo().listUsage(id, opts ?? {});
    }
  );

  ipcMain.handle('accounts:recordUsage', (_evt, input: RecordUsageInput): AccountUsageEntry => {
    return buildRepo().recordUsage(input);
  });

  ipcMain.handle(
    'accounts:pick',
    (
      _evt,
      provider: AccountProvider,
      opts?: PickAccountOptions
    ): PickAccountResult => {
      const repo = buildRepo();
      const pool = buildPool(repo);
      return pool.pickAccount(provider, opts ?? {});
    }
  );
}
