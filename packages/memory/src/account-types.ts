// Domain types for the multi-account pool layer.

export type AccountProvider = 'google' | 'kling' | 'veo3' | 'elevenlabs';

export type AccountStatus =
  | 'active'
  | 'cooldown'
  | 'banned'
  | 'expired'
  | 'disabled';

export type AccountOperation =
  | 'analyze'
  | 'image_gen'
  | 'video_gen'
  | 'tts'
  | 'embed'
  | 'other';

export interface AccountEntity {
  id: string;
  provider: AccountProvider;
  email: string | null;
  label: string | null;
  profilePath: string;
  status: AccountStatus;
  cooldownUntil: number | null;
  hasProPlan: boolean | null;
  creditBalance: number;
  monthlyCredits: number;
  monthlyCreditsUsed: number;
  topupCredits: number;
  monthlyResetAt: string | null;
  totalUsed: number;
  lastUsedAt: string | null;
  lastBalanceCheckAt: string | null;
  fingerprintSeed: number;
  userAgentOverride: string | null;
  viewportOverride: string | null;
  timezoneOverride: string | null;
  localeOverride: string | null;
  tags: string[];
  providerData: Record<string, unknown>;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AccountUsageEntry {
  id: string;
  accountId: string;
  usedAt: string;
  operation: AccountOperation;
  itemId: string | null;
  cost: number;
  costUsd: number | null;
  success: boolean;
  errorMessage: string | null;
  durationMs: number | null;
}

// Inputs

export interface NewAccountInput {
  provider: AccountProvider;
  email?: string;
  label?: string;
  profilePath?: string;
  hasProPlan?: boolean;
  creditBalance?: number;
  monthlyCredits?: number;
  topupCredits?: number;
  monthlyResetAt?: string;
  fingerprintSeed?: number;
  userAgentOverride?: string;
  viewportOverride?: string;
  timezoneOverride?: string;
  localeOverride?: string;
  tags?: string[];
  providerData?: Record<string, unknown>;
  notes?: string;
}

export interface UpdateAccountInput {
  email?: string | null;
  label?: string | null;
  status?: AccountStatus;
  hasProPlan?: boolean | null;
  creditBalance?: number;
  monthlyCredits?: number;
  monthlyCreditsUsed?: number;
  topupCredits?: number;
  monthlyResetAt?: string | null;
  fingerprintSeed?: number;
  userAgentOverride?: string | null;
  viewportOverride?: string | null;
  timezoneOverride?: string | null;
  localeOverride?: string | null;
  tags?: string[];
  providerData?: Record<string, unknown>;
  notes?: string | null;
}

export interface RecordUsageInput {
  accountId: string;
  operation: AccountOperation;
  itemId?: string;
  cost?: number;
  costUsd?: number;
  success?: boolean;
  errorMessage?: string;
  durationMs?: number;
}

// Pool config & results

export interface AccountCeilings {
  perProvider: number; // hard ceiling
  softCap: number; // warn threshold
}

export const DEFAULT_CEILINGS: AccountCeilings = {
  perProvider: 10,
  softCap: 20,
};

export interface PickAccountOptions {
  /** Preferred account (sticky session); skipped if not eligible. */
  preferAccountId?: string;
  /** Minimum credit balance required (default 1). */
  minCredits?: number;
  /** "now" timestamp (ms) — injected for tests. */
  now?: number;
}

export type PickAccountReason =
  | 'no_account_for_provider'
  | 'all_in_cooldown'
  | 'all_disabled'
  | 'insufficient_credits';

export type PickAccountResult =
  | { ok: true; account: AccountEntity }
  | { ok: false; reason: PickAccountReason };

export interface AccountSummary {
  provider: AccountProvider;
  total: number;
  active: number;
  cooldown: number;
  disabled: number;
  totalCredits: number;
  totalMonthlyRemaining: number;
}
