import { contextBridge, ipcRenderer } from 'electron';
import type {
  CharacterEntity,
  CharacterVersion,
  CharacterMemory,
  CharacterRelationship,
  CharacterContext,
  NewCharacterInput,
  NewVersionInput,
  NewMemoryInput,
  SettingEntity,
  SettingReference,
  SettingTreeNode,
  SettingContext,
  NewSettingInput,
  NewReferenceInput,
  FuzzyMatchResult,
  ChapterEntity,
  SceneEntity,
  OrchestratorResult,
  AccountEntity,
  AccountProvider,
  AccountStatus,
  AccountSummary,
  AccountUsageEntry,
  NewAccountInput,
  UpdateAccountInput,
  RecordUsageInput,
  PickAccountOptions,
  PickAccountResult,
} from '@textvideo/memory';
import type { SeriesRecord, CreateSeriesInput } from '../main/ipc/series.js';
import type { AccountCeilingCheck } from '../main/ipc/accounts.js';

export type Provider = 'google' | 'kling' | 'elevenlabs';

export interface LoginStatus {
  phase: 'opening' | 'awaiting_user' | 'detecting' | 'success' | 'failed' | 'cancelled';
  message: string;
}

const api = {
  platform: process.platform,
  version: '0.1.0',

  auth: {
    isLoggedIn: (provider: Provider): Promise<boolean> =>
      ipcRenderer.invoke('auth:isLoggedIn', provider),
    login: (provider: Provider): Promise<void> => ipcRenderer.invoke('auth:login', provider),
    logout: (provider: Provider): Promise<void> => ipcRenderer.invoke('auth:logout', provider),
    onLoginStatus: (provider: Provider, cb: (s: LoginStatus) => void): (() => void) => {
      const channel = `auth:login:status:${provider}`;
      const handler = (_evt: unknown, s: LoginStatus) => cb(s);
      ipcRenderer.on(channel, handler);
      return () => ipcRenderer.removeListener(channel, handler);
    },
  },

  analyzer: {
    analyze: (req: {
      sourceText: string;
      visualMode: 'live_action' | '3d' | '2d';
      styleId: string;
      maxScenes?: number;
    }): Promise<unknown> => ipcRenderer.invoke('analyzer:analyze', req),
    onProgress: (cb: (p: { phase: string; message: string }) => void): (() => void) => {
      const handler = (_evt: unknown, p: { phase: string; message: string }) => cb(p);
      ipcRenderer.on('analyzer:progress', handler);
      return () => ipcRenderer.removeListener('analyzer:progress', handler);
    },
  },

  series: {
    list: (): Promise<SeriesRecord[]> => ipcRenderer.invoke('series:list'),
    get: (id: string): Promise<SeriesRecord | null> => ipcRenderer.invoke('series:get', id),
    create: (input: CreateSeriesInput): Promise<SeriesRecord> =>
      ipcRenderer.invoke('series:create', input),
    update: (id: string, patch: Partial<CreateSeriesInput>): Promise<SeriesRecord | null> =>
      ipcRenderer.invoke('series:update', id, patch),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('series:delete', id),
  },

  characters: {
    list: (seriesId: string): Promise<CharacterEntity[]> =>
      ipcRenderer.invoke('characters:list', seriesId),
    get: (id: string): Promise<CharacterEntity | null> => ipcRenderer.invoke('characters:get', id),
    create: (input: NewCharacterInput): Promise<CharacterEntity> =>
      ipcRenderer.invoke('characters:create', input),
    update: (id: string, patch: Partial<NewCharacterInput>): Promise<CharacterEntity | null> =>
      ipcRenderer.invoke('characters:update', id, patch),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('characters:delete', id),
    addAlias: (id: string, alias: string): Promise<CharacterEntity | null> =>
      ipcRenderer.invoke('characters:addAlias', id, alias),
    setLocked: (id: string, locked: boolean): Promise<CharacterEntity | null> =>
      ipcRenderer.invoke('characters:setLocked', id, locked),
    resolveMention: (seriesId: string, mention: string): Promise<FuzzyMatchResult | null> =>
      ipcRenderer.invoke('characters:resolveMention', seriesId, mention),

    listVersions: (characterId: string): Promise<CharacterVersion[]> =>
      ipcRenderer.invoke('characters:listVersions', characterId),
    getActiveVersion: (characterId: string, chapter: number): Promise<CharacterVersion | null> =>
      ipcRenderer.invoke('characters:getActiveVersion', characterId, chapter),
    createVersion: (input: NewVersionInput): Promise<CharacterVersion> =>
      ipcRenderer.invoke('characters:createVersion', input),
    setVersionImage: (
      versionId: string,
      primaryPath: string,
      allAngles?: Record<string, string>,
      seed?: number
    ): Promise<CharacterVersion | null> =>
      ipcRenderer.invoke('characters:setVersionImage', versionId, primaryPath, allAngles, seed),

    listMemories: (
      characterId: string,
      opts?: { upToChapter?: number; minImportance?: number }
    ): Promise<CharacterMemory[]> => ipcRenderer.invoke('characters:listMemories', characterId, opts),
    getTopMemories: (
      characterId: string,
      currentChapter: number,
      limit?: number
    ): Promise<CharacterMemory[]> =>
      ipcRenderer.invoke('characters:getTopMemories', characterId, currentChapter, limit),
    addMemory: (input: NewMemoryInput): Promise<CharacterMemory> =>
      ipcRenderer.invoke('characters:addMemory', input),
    deleteMemory: (id: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('characters:deleteMemory', id),

    addRelationship: (
      fromId: string,
      toId: string,
      relationship: string,
      opts?: { notes?: string; fromChapter?: number; toChapter?: number }
    ): Promise<CharacterRelationship> =>
      ipcRenderer.invoke('characters:addRelationship', fromId, toId, relationship, opts),
    listRelationships: (characterId: string): Promise<CharacterRelationship[]> =>
      ipcRenderer.invoke('characters:listRelationships', characterId),

    getContext: (
      characterId: string,
      currentChapter: number,
      opts?: { topK?: number }
    ): Promise<CharacterContext | null> =>
      ipcRenderer.invoke('characters:getContext', characterId, currentChapter, opts),
  },

  settings: {
    list: (seriesId: string): Promise<SettingEntity[]> =>
      ipcRenderer.invoke('settings:list', seriesId),
    listRoots: (seriesId: string): Promise<SettingEntity[]> =>
      ipcRenderer.invoke('settings:listRoots', seriesId),
    listChildren: (parentId: string): Promise<SettingEntity[]> =>
      ipcRenderer.invoke('settings:listChildren', parentId),
    tree: (seriesId: string): Promise<SettingTreeNode[]> =>
      ipcRenderer.invoke('settings:tree', seriesId),
    get: (id: string): Promise<SettingEntity | null> => ipcRenderer.invoke('settings:get', id),
    create: (input: NewSettingInput): Promise<SettingEntity> =>
      ipcRenderer.invoke('settings:create', input),
    update: (id: string, patch: Partial<NewSettingInput>): Promise<SettingEntity | null> =>
      ipcRenderer.invoke('settings:update', id, patch),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('settings:delete', id),
    setParent: (
      id: string,
      newParentId: string | null
    ): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke('settings:setParent', id, newParentId),
    resolveMention: (seriesId: string, mention: string): Promise<FuzzyMatchResult | null> =>
      ipcRenderer.invoke('settings:resolveMention', seriesId, mention),

    listReferences: (settingId: string): Promise<SettingReference[]> =>
      ipcRenderer.invoke('settings:listReferences', settingId),
    ensureDefaultAngles: (settingId: string): Promise<SettingReference[]> =>
      ipcRenderer.invoke('settings:ensureDefaultAngles', settingId),
    findReference: (
      settingId: string,
      angle: string,
      variant: string | null
    ): Promise<SettingReference | null> =>
      ipcRenderer.invoke('settings:findReference', settingId, angle, variant),
    pickBestReference: (
      settingId: string,
      angle: string,
      variant: string | null
    ): Promise<SettingReference | null> =>
      ipcRenderer.invoke('settings:pickBestReference', settingId, angle, variant),
    createReference: (input: NewReferenceInput): Promise<SettingReference> =>
      ipcRenderer.invoke('settings:createReference', input),
    setReferenceImage: (
      refId: string,
      imagePath: string,
      seed?: number
    ): Promise<SettingReference | null> =>
      ipcRenderer.invoke('settings:setReferenceImage', refId, imagePath, seed),
    deleteReference: (refId: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('settings:deleteReference', refId),

    getContext: (settingId: string): Promise<SettingContext | null> =>
      ipcRenderer.invoke('settings:getContext', settingId),
  },

  chapters: {
    list: (seriesId: string): Promise<ChapterEntity[]> =>
      ipcRenderer.invoke('chapters:list', seriesId),
    get: (id: string): Promise<ChapterEntity | null> => ipcRenderer.invoke('chapters:get', id),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('chapters:delete', id),
    scenes: (chapterId: string): Promise<SceneEntity[]> =>
      ipcRenderer.invoke('chapters:scenes', chapterId),
    analyze: (input: {
      seriesId: string;
      chapterNumber?: number;
      title?: string;
      rawText: string;
      visualMode: 'live_action' | '3d' | '2d';
      styleId: string;
      maxScenes?: number;
      chapterId?: string;
    }): Promise<{ chapter: ChapterEntity; orchestration: OrchestratorResult }> =>
      ipcRenderer.invoke('chapters:analyze', input),
  },

  accounts: {
    list: (provider?: AccountProvider): Promise<AccountEntity[]> =>
      ipcRenderer.invoke('accounts:list', provider),
    get: (id: string): Promise<AccountEntity | null> => ipcRenderer.invoke('accounts:get', id),
    summarize: (): Promise<AccountSummary[]> => ipcRenderer.invoke('accounts:summarize'),
    checkCeiling: (provider: AccountProvider): Promise<AccountCeilingCheck> =>
      ipcRenderer.invoke('accounts:checkCeiling', provider),
    create: (input: NewAccountInput): Promise<AccountEntity> =>
      ipcRenderer.invoke('accounts:create', input),
    update: (id: string, patch: UpdateAccountInput): Promise<AccountEntity | null> =>
      ipcRenderer.invoke('accounts:update', id, patch),
    delete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke('accounts:delete', id),
    setStatus: (id: string, status: AccountStatus): Promise<AccountEntity | null> =>
      ipcRenderer.invoke('accounts:setStatus', id, status),
    setCooldown: (id: string, untilTimestampMs: number): Promise<AccountEntity | null> =>
      ipcRenderer.invoke('accounts:setCooldown', id, untilTimestampMs),
    syncCredits: (
      id: string,
      balance: number,
      monthlyUsed?: number
    ): Promise<AccountEntity | null> =>
      ipcRenderer.invoke('accounts:syncCredits', id, balance, monthlyUsed),
    applyCreditDelta: (id: string, delta: number): Promise<number | null> =>
      ipcRenderer.invoke('accounts:applyCreditDelta', id, delta),
    listUsage: (id: string, opts?: { limit?: number }): Promise<AccountUsageEntry[]> =>
      ipcRenderer.invoke('accounts:listUsage', id, opts),
    recordUsage: (input: RecordUsageInput): Promise<AccountUsageEntry> =>
      ipcRenderer.invoke('accounts:recordUsage', input),
    pick: (provider: AccountProvider, opts?: PickAccountOptions): Promise<PickAccountResult> =>
      ipcRenderer.invoke('accounts:pick', provider, opts),
  },

  keyframes: {
    renderSettingAngle: (
      refId: string,
      opts?: { mode?: 'stub' | 'web' }
    ): Promise<{ ok: boolean; result?: unknown; ref?: SettingReference; error?: string }> =>
      ipcRenderer.invoke('keyframes:renderSettingAngle', refId, opts ?? {}),
    renderSettingAllAngles: (
      settingId: string,
      opts?: { mode?: 'stub' | 'web' }
    ): Promise<{ ok: boolean; results?: unknown[]; refs?: SettingReference[]; error?: string }> =>
      ipcRenderer.invoke('keyframes:renderSettingAllAngles', settingId, opts ?? {}),
    readImageDataUrl: (imagePath: string): Promise<string> =>
      ipcRenderer.invoke('keyframes:readImageDataUrl', imagePath),
    renderScene: (
      sceneId: string,
      kind: 'start' | 'end' = 'start',
      opts?: { mode?: 'stub' | 'web' }
    ): Promise<{ ok: boolean; result?: unknown; scene?: SceneEntity; error?: string }> =>
      ipcRenderer.invoke('keyframes:renderScene', sceneId, kind, opts ?? {}),
    renderChapterScenes: (
      chapterId: string,
      kind: 'start' | 'end' = 'start',
      opts?: { mode?: 'stub' | 'web' }
    ): Promise<{ ok: boolean; results?: unknown[]; scenes?: SceneEntity[]; error?: string }> =>
      ipcRenderer.invoke('keyframes:renderChapterScenes', chapterId, kind, opts ?? {}),
  },

  videos: {
    renderScene: (
      sceneId: string,
      opts?: {
        mode?: 'stub' | 'web';
        provider?: 'kling' | 'veo3' | 'stub';
        preferAccountId?: string;
        durationSec?: number;
      }
    ): Promise<{ ok: boolean; result?: unknown; scene?: SceneEntity; error?: string }> =>
      ipcRenderer.invoke('videos:renderScene', sceneId, opts ?? {}),
    renderChapter: (
      chapterId: string,
      opts?: {
        mode?: 'stub' | 'web';
        provider?: 'kling' | 'veo3' | 'stub';
        preferAccountId?: string;
        durationSec?: number;
      }
    ): Promise<{ ok: boolean; results?: unknown[]; scenes?: SceneEntity[]; error?: string }> =>
      ipcRenderer.invoke('videos:renderChapter', chapterId, opts ?? {}),
    readDataUrl: (path: string): Promise<string | null> =>
      ipcRenderer.invoke('videos:readDataUrl', path),
    setProviderOverride: (
      sceneId: string,
      provider: 'kling' | 'veo3' | null
    ): Promise<{ ok: boolean; scene?: SceneEntity }> =>
      ipcRenderer.invoke('videos:setProviderOverride', sceneId, provider),
  },

  pipeline: {
    isReady: (): Promise<{ ok: boolean; ffmpegAvailable: boolean; pythonRoot: string }> =>
      ipcRenderer.invoke('pipeline:isReady'),
    render: (
      chapterId: string,
      opts?: {
        mode?: 'stub' | 'web';
        forceRegenerate?: boolean;
        videoProvider?: 'kling' | 'veo3' | 'stub';
        visualMode?: '2d' | '3d' | 'live_action';
        durationSec?: number;
        ttsSignal?: 'silence' | 'sine';
        aspectRatio?: '16:9' | '9:16' | '1:1';
        width?: number;
        fps?: number;
        crossfadeSec?: number;
      }
    ): Promise<{
      ok: boolean;
      runId?: string;
      channel?: string;
      result?: { outputPath: string; scenesRendered: number; scenesFailed: number; totalDurationSecHint: number };
      error?: string;
    }> => ipcRenderer.invoke('pipeline:render', chapterId, opts ?? {}),
    onProgress: (channel: string, cb: (event: unknown) => void): (() => void) => {
      const handler = (_evt: unknown, e: unknown) => cb(e);
      ipcRenderer.on(channel, handler);
      return () => ipcRenderer.removeListener(channel, handler);
    },
  },
};

contextBridge.exposeInMainWorld('api', api);

export type API = typeof api;
