import { sqliteTable, text, integer, real, blob, index } from 'drizzle-orm/sqlite-core';

// ============================================================================
// V1 SCHEMA (legacy — kept for backward compat with M2 demo)
// ============================================================================

// projects (legacy: 1 project = 1 short story)
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  sourceText: text('source_text').notNull(),
  visualMode: text('visual_mode').notNull().default('live_action'),
  style: text('style').notNull().default('cinematic'),
  aspectRatio: text('aspect_ratio').notNull().default('16:9'),
  languageHint: text('language_hint').notNull().default('vi'),
  status: text('status').notNull().default('draft'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// story_bibles (legacy: 1-1 with project)
export const storyBibles = sqliteTable('story_bibles', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  bibleJson: text('bible_json').notNull(),
  createdAt: text('created_at').notNull(),
});

// jobs (persist queue)
export const jobs = sqliteTable('jobs', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  stage: text('stage').notNull(),
  itemId: text('item_id').notNull(),
  status: text('status').notNull().default('pending'),
  attempt: integer('attempt').notNull().default(0),
  payloadJson: text('payload_json'),
  errorMessage: text('error_message'),
  startedAt: text('started_at'),
  finishedAt: text('finished_at'),
  createdAt: text('created_at').notNull(),
});

// assets (generic)
export const assets = sqliteTable('assets', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  ownerId: text('owner_id'),
  path: text('path').notNull(),
  provider: text('provider'),
  metadataJson: text('metadata_json'),
  createdAt: text('created_at').notNull(),
});

// ============================================================================
// V2 SCHEMA (multi-chapter Series → Arc → Chapter → Episode hierarchy)
// ============================================================================

// series — 1 bộ truyện (50-5000 chương)
export const series = sqliteTable('series', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  // visual defaults
  visualMode: text('visual_mode').notNull().default('2d'), // '2d' | '3d' | 'live_action'
  style: text('style').notNull().default('anime_modern'),
  aspectRatio: text('aspect_ratio').notNull().default('16:9'),
  languageHint: text('language_hint').notNull().default('vi'),
  // episode mode
  episodeMode: text('episode_mode').notNull().default('one_chapter'), // 'one_chapter' | 'n_chapters' | 'custom'
  episodeChapterCount: integer('episode_chapter_count').notNull().default(1),
  // provider preferences
  defaultVideoProvider: text('default_video_provider').notNull().default('kling-1.5-std'),
  fallbackProviderChain: text('fallback_provider_chain').notNull().default('[]'), // JSON array
  allowMixedProviders: integer('allow_mixed_providers', { mode: 'boolean' }).notNull().default(false),
  // bible (lightweight world meta — full doc in series_bibles below)
  worldMeta: text('world_meta'), // JSON: {realm, magic_system, factions...}
  // status
  status: text('status').notNull().default('active'), // active | archived | deleted
  storagePathOverride: text('storage_path_override'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// series_bibles — Series Bible (1-1 với series, populated khi setup wizard)
export const seriesBibles = sqliteTable('series_bibles', {
  id: text('id').primaryKey(),
  seriesId: text('series_id')
    .notNull()
    .references(() => series.id, { onDelete: 'cascade' }),
  version: integer('version').notNull().default(1),
  bibleJson: text('bible_json').notNull(), // {worldMeta, themes, motifs, ...}
  createdAt: text('created_at').notNull(),
});

// arcs — cluster of chapters
export const arcs = sqliteTable('arcs', {
  id: text('id').primaryKey(),
  seriesId: text('series_id')
    .notNull()
    .references(() => series.id, { onDelete: 'cascade' }),
  arcNumber: integer('arc_number').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  chapterStart: integer('chapter_start').notNull(),
  chapterEnd: integer('chapter_end'), // null = open
  // arc-level overrides
  visualModeOverride: text('visual_mode_override'),
  styleOverride: text('style_override'),
  videoProviderOverride: text('video_provider_override'),
  episodeModeOverride: text('episode_mode_override'),
  episodeChapterCountOverride: integer('episode_chapter_count_override'),
  // bible
  arcBibleJson: text('arc_bible_json'), // {goals, antagonist, locations}
  status: text('status').notNull().default('active'),
  createdAt: text('created_at').notNull(),
});

// chapters — individual chapter with raw text
export const chapters = sqliteTable('chapters', {
  id: text('id').primaryKey(),
  seriesId: text('series_id')
    .notNull()
    .references(() => series.id, { onDelete: 'cascade' }),
  arcId: text('arc_id').references(() => arcs.id, { onDelete: 'set null' }),
  chapterNumber: integer('chapter_number').notNull(),
  title: text('title').notNull(),
  rawText: text('raw_text').notNull(),
  // analysis output
  chapterBibleJson: text('chapter_bible_json'), // {synopsis, characters_in, settings_in, motifs}
  status: text('status').notNull().default('imported'), // imported | analyzing | analyzed | rendering | rendered | failed
  // renderer
  episodeId: text('episode_id'), // FK to episodes (nullable, points to assigned episode)
  videoProviderOverride: text('video_provider_override'),
  errorMessage: text('error_message'),
  importedAt: text('imported_at').notNull(),
  analyzedAt: text('analyzed_at'),
  renderedAt: text('rendered_at'),
}, (t) => ({
  byNumber: index('chapters_by_number').on(t.seriesId, t.chapterNumber),
  byStatus: index('chapters_by_status').on(t.seriesId, t.status),
}));

// episodes — render output unit (1+ chapters merged into 1 video)
export const episodes = sqliteTable('episodes', {
  id: text('id').primaryKey(),
  seriesId: text('series_id')
    .notNull()
    .references(() => series.id, { onDelete: 'cascade' }),
  arcId: text('arc_id').references(() => arcs.id, { onDelete: 'set null' }),
  episodeNumber: integer('episode_number').notNull(),
  title: text('title').notNull(),
  chapterIdsJson: text('chapter_ids_json').notNull().default('[]'), // JSON array of chapter IDs
  // output
  outputPath: text('output_path'),
  durationSec: integer('duration_sec'),
  thumbnailPath: text('thumbnail_path'),
  status: text('status').notNull().default('pending'), // pending | rendering | rendered | failed
  // metadata
  videoProvider: text('video_provider'),
  totalCostUsd: real('total_cost_usd'),
  totalCreditsUsed: integer('total_credits_used'),
  createdAt: text('created_at').notNull(),
  renderedAt: text('rendered_at'),
});

// arc_compilations — long-form video compiled from N episodes (ffmpeg concat free)
export const arcCompilations = sqliteTable('arc_compilations', {
  id: text('id').primaryKey(),
  arcId: text('arc_id')
    .notNull()
    .references(() => arcs.id, { onDelete: 'cascade' }),
  outputPath: text('output_path'),
  durationSec: integer('duration_sec'),
  episodeCount: integer('episode_count').notNull(),
  hasRecap: integer('has_recap', { mode: 'boolean' }).notNull().default(false),
  hasFadeTransitions: integer('has_fade_transitions', { mode: 'boolean' }).notNull().default(true),
  hasSubtitleOverlay: integer('has_subtitle_overlay', { mode: 'boolean' }).notNull().default(true),
  configJson: text('config_json'),
  status: text('status').notNull().default('pending'),
  createdAt: text('created_at').notNull(),
  compiledAt: text('compiled_at'),
});

// ============================================================================
// CHARACTER MEMORY (V2) — entity persists across chapters with versioning
// ============================================================================

// charactersV2 — entity gốc, 1 record/character/series
export const charactersV2 = sqliteTable('characters_v2', {
  id: text('id').primaryKey(),
  seriesId: text('series_id')
    .notNull()
    .references(() => series.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  aliases: text('aliases').notNull().default('[]'), // JSON array
  role: text('role').notNull(), // protagonist | antagonist | supporting | minor | background
  // active version
  activeVersion: integer('active_version').notNull().default(1),
  // tracking
  firstSeenChapter: integer('first_seen_chapter'),
  lastSeenChapter: integer('last_seen_chapter'),
  // voice (locked across series)
  voiceId: text('voice_id'),
  voiceProvider: text('voice_provider').default('elevenlabs'),
  voiceTraitsJson: text('voice_traits_json').notNull().default('{}'),
  // user controls
  autoVersionDetect: integer('auto_version_detect', { mode: 'boolean' }).notNull().default(true),
  isLocked: integer('is_locked', { mode: 'boolean' }).notNull().default(false),
  // notes
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => ({
  byName: index('characters_v2_by_name').on(t.seriesId, t.name),
}));

// character_versions — appearance timeline per character
export const characterVersions = sqliteTable('character_versions', {
  id: text('id').primaryKey(),
  characterId: text('character_id')
    .notNull()
    .references(() => charactersV2.id, { onDelete: 'cascade' }),
  versionNumber: integer('version_number').notNull(),
  chapterStart: integer('chapter_start').notNull(),
  chapterEnd: integer('chapter_end'), // null = currently active version
  appearanceJson: text('appearance_json').notNull(), // {age, gender, build, hair, eyes, skin, distinctive[], outfit}
  appearanceDiff: text('appearance_diff'), // human-readable summary of change vs prev version
  // generated reference image (5 angles)
  referenceImagePath: text('reference_image_path'), // primary front shot
  referenceImagesJson: text('reference_images_json').default('{}'), // {wide, face, body, side, back}
  referenceSeed: integer('reference_seed'),
  cultivationLevel: text('cultivation_level'), // optional: vd "Luyện Khí kỳ", "Trúc Cơ kỳ"
  status: text('status').notNull().default('pending'), // pending | generating | ready | failed
  createdAt: text('created_at').notNull(),
}, (t) => ({
  byChar: index('character_versions_by_char').on(t.characterId, t.versionNumber),
  byRange: index('character_versions_by_range').on(t.characterId, t.chapterStart, t.chapterEnd),
}));

// character_memories — free-form facts per chapter
export const characterMemories = sqliteTable('character_memories', {
  id: text('id').primaryKey(),
  characterId: text('character_id')
    .notNull()
    .references(() => charactersV2.id, { onDelete: 'cascade' }),
  fact: text('fact').notNull(),
  chapterSeen: integer('chapter_seen').notNull(),
  importance: integer('importance').notNull().default(3), // 1-5
  category: text('category'), // ability | event | relationship | item | location | trauma
  createdAt: text('created_at').notNull(),
}, (t) => ({
  byChar: index('character_memories_by_char').on(t.characterId, t.chapterSeen),
  byImportance: index('character_memories_by_importance').on(t.characterId, t.importance),
}));

// character_relationships — graph edges
export const characterRelationships = sqliteTable('character_relationships', {
  id: text('id').primaryKey(),
  fromCharacterId: text('from_character_id')
    .notNull()
    .references(() => charactersV2.id, { onDelete: 'cascade' }),
  toCharacterId: text('to_character_id')
    .notNull()
    .references(() => charactersV2.id, { onDelete: 'cascade' }),
  relationship: text('relationship').notNull(), // father | son | enemy | disciple | ally | lover | rival
  notes: text('notes'),
  fromChapter: integer('from_chapter'),
  toChapter: integer('to_chapter'), // for relationships that change over time (vd ally → enemy)
  createdAt: text('created_at').notNull(),
});

// ============================================================================
// SETTING MEMORY (V2)
// ============================================================================

// settingsV2 — entity gốc cho bối cảnh, persists across series
export const settingsV2 = sqliteTable('settings_v2', {
  id: text('id').primaryKey(),
  seriesId: text('series_id')
    .notNull()
    .references(() => series.id, { onDelete: 'cascade' }),
  parentSettingId: text('parent_setting_id'), // for hierarchical (Lạc Gia Phủ → Đại sảnh)
  name: text('name').notNull(),
  description: text('description').notNull(),
  // visual properties
  category: text('category'), // residence | combat_arena | wilderness | spiritual | dungeon | other
  atmosphere: text('atmosphere'), // luxurious | dilapidated | mysterious | sacred
  defaultTimeOfDay: text('default_time_of_day'),
  defaultWeather: text('default_weather'),
  // tracking
  firstSeenChapter: integer('first_seen_chapter'),
  lastSeenChapter: integer('last_seen_chapter'),
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => ({
  byName: index('settings_v2_by_name').on(t.seriesId, t.name),
}));

// setting_references — 5 angles + atmosphere variants per setting
export const settingReferences = sqliteTable('setting_references', {
  id: text('id').primaryKey(),
  settingId: text('setting_id')
    .notNull()
    .references(() => settingsV2.id, { onDelete: 'cascade' }),
  angle: text('angle').notNull(), // wide | gate | main_hall | courtyard | night | rooftop | <custom>
  variant: text('variant'), // null | rain | snow | blood_soaked | fire | sunset
  imagePath: text('image_path'),
  prompt: text('prompt'),
  seed: integer('seed'),
  status: text('status').notNull().default('pending'),
  createdAt: text('created_at').notNull(),
}, (t) => ({
  byAngle: index('setting_refs_by_angle').on(t.settingId, t.angle, t.variant),
}));

// ============================================================================
// SCENE V2 (linked to chapter, not project)
// ============================================================================

// scenesV2 — links to chapter + uses character/setting v2
export const scenesV2 = sqliteTable('scenes_v2', {
  id: text('id').primaryKey(),
  chapterId: text('chapter_id')
    .notNull()
    .references(() => chapters.id, { onDelete: 'cascade' }),
  orderIndex: integer('order_index').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  // setting
  settingId: text('setting_id').references(() => settingsV2.id, { onDelete: 'set null' }),
  settingAngle: text('setting_angle'), // which 5-angle to use
  settingVariant: text('setting_variant'), // atmosphere variant
  // characters in this scene (resolved with version)
  charactersJson: text('characters_json').notNull().default('[]'),
  // [{characterId, versionId, role}]
  // metadata
  cameraHint: text('camera_hint'),
  motionHint: text('motion_hint'),
  shotType: text('shot_type'), // wide | medium | close_up | extreme_close_up
  isFlashback: integer('is_flashback', { mode: 'boolean' }).notNull().default(false),
  flashbackTargetChapter: integer('flashback_target_chapter'),
  // narration & dialogue
  narration: text('narration'),
  dialoguesJson: text('dialogues_json').notNull().default('[]'),
  durationHintSec: integer('duration_hint_sec').notNull().default(8),
  // pipeline outputs
  keyframeStartPath: text('keyframe_start_path'),
  keyframeEndPath: text('keyframe_end_path'),
  videoPath: text('video_path'),
  audioPath: text('audio_path'),
  finalScenePath: text('final_scene_path'),
  // critic
  criticScore: real('critic_score'),
  criticPassed: integer('critic_passed', { mode: 'boolean' }),
  criticIssuesJson: text('critic_issues_json'),
  regenAttempts: integer('regen_attempts').notNull().default(0),
  // override
  videoProviderOverride: text('video_provider_override'),
  status: text('status').notNull().default('pending'),
  errorMessage: text('error_message'),
  createdAt: text('created_at').notNull(),
}, (t) => ({
  byChapter: index('scenes_v2_by_chapter').on(t.chapterId, t.orderIndex),
}));

// ============================================================================
// ACCOUNT POOL (V2) — multi-account orchestration
// ============================================================================

export const accounts = sqliteTable('accounts', {
  id: text('id').primaryKey(),
  provider: text('provider').notNull(), // google | kling | veo3 | elevenlabs
  email: text('email'),
  label: text('label'), // user-friendly name
  profilePath: text('profile_path').notNull(), // Playwright user data dir
  // status
  status: text('status').notNull().default('active'), // active | cooldown | banned | expired | disabled
  cooldownUntil: integer('cooldown_until'), // timestamp ms
  // quota / credits
  hasProPlan: integer('has_pro_plan', { mode: 'boolean' }),
  creditBalance: integer('credit_balance').notNull().default(0),
  monthlyCredits: integer('monthly_credits').notNull().default(0),
  monthlyCreditsUsed: integer('monthly_credits_used').notNull().default(0),
  topupCredits: integer('topup_credits').notNull().default(0),
  monthlyResetAt: text('monthly_reset_at'),
  // usage tracking
  totalUsed: integer('total_used').notNull().default(0),
  lastUsedAt: text('last_used_at'),
  lastBalanceCheckAt: text('last_balance_check_at'),
  // fingerprint variation
  fingerprintSeed: integer('fingerprint_seed').notNull().default(0),
  userAgentOverride: text('user_agent_override'),
  viewportOverride: text('viewport_override'), // "1920x1080"
  timezoneOverride: text('timezone_override'),
  localeOverride: text('locale_override'),
  // tags for filter
  tags: text('tags').notNull().default('[]'), // JSON array
  // provider specific
  providerDataJson: text('provider_data_json').notNull().default('{}'),
  // notes
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
}, (t) => ({
  byProvider: index('accounts_by_provider').on(t.provider, t.status),
}));

// account_usage_log — record per use (audit trail)
export const accountUsageLog = sqliteTable('account_usage_log', {
  id: text('id').primaryKey(),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  usedAt: text('used_at').notNull(),
  operation: text('operation').notNull(), // analyze | image_gen | video_gen | tts | embed
  itemId: text('item_id'), // sceneId | chapterId | etc
  cost: integer('cost').notNull().default(0), // credits used
  costUsd: real('cost_usd'),
  success: integer('success', { mode: 'boolean' }).notNull().default(true),
  errorMessage: text('error_message'),
  durationMs: integer('duration_ms'),
}, (t) => ({
  byAccount: index('usage_log_by_account').on(t.accountId, t.usedAt),
}));

// character_account_affinity — sticky session: 1 character → 1 preferred account
export const characterAccountAffinity = sqliteTable('character_account_affinity', {
  characterId: text('character_id')
    .notNull()
    .references(() => charactersV2.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' }),
  assignedAt: text('assigned_at').notNull(),
}, (t) => ({
  pk: index('char_acc_aff_pk').on(t.characterId, t.provider),
}));

// ============================================================================
// EMBEDDINGS (V2) — for sqlite-vec RAG (BLOB for now, virtual tables added later)
// ============================================================================

export const embeddings = sqliteTable('embeddings', {
  id: text('id').primaryKey(),
  ownerType: text('owner_type').notNull(), // character | setting | chapter | memory
  ownerId: text('owner_id').notNull(),
  seriesId: text('series_id').notNull().references(() => series.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  vector: blob('vector', { mode: 'buffer' }).notNull(), // Float32Array as bytes
  dim: integer('dim').notNull().default(384),
  model: text('model').notNull().default('multilingual-e5-small'),
  createdAt: text('created_at').notNull(),
}, (t) => ({
  byOwner: index('embeddings_by_owner').on(t.ownerType, t.ownerId),
  bySeries: index('embeddings_by_series').on(t.seriesId, t.ownerType),
}));

// ============================================================================
// PROVIDER JOBS (V2) — track external jobs across Kling/Veo3
// ============================================================================

export const providerJobs = sqliteTable('provider_jobs', {
  id: text('id').primaryKey(),
  sceneId: text('scene_id').references(() => scenesV2.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  accountId: text('account_id')
    .notNull()
    .references(() => accounts.id),
  externalJobId: text('external_job_id'),
  promptJson: text('prompt_json'),
  status: text('status').notNull().default('pending'),
  outputPath: text('output_path'),
  costCredits: integer('cost_credits'),
  costUsd: real('cost_usd'),
  errorMessage: text('error_message'),
  submittedAt: text('submitted_at').notNull(),
  completedAt: text('completed_at'),
}, (t) => ({
  byScene: index('provider_jobs_by_scene').on(t.sceneId),
  byStatus: index('provider_jobs_by_status').on(t.status),
}));

// ============================================================================
// LEGACY V1 TABLES (kept for backward compat — will deprecate after migration)
// ============================================================================

// characters (v1, project-scoped)
export const characters = sqliteTable('characters', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  aliases: text('aliases').notNull().default('[]'),
  role: text('role').notNull(),
  appearanceJson: text('appearance_json').notNull(),
  voiceTraitsJson: text('voice_traits_json').notNull(),
  seed: integer('seed').notNull(),
  voiceId: text('voice_id'),
  sheetImagePath: text('sheet_image_path'),
  createdAt: text('created_at').notNull(),
});

// settings (v1, project-scoped)
export const settings = sqliteTable('settings', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull(),
  timeOfDay: text('time_of_day'),
  weather: text('weather'),
});

// scenes (v1, project-scoped)
export const scenes = sqliteTable('scenes', {
  id: text('id').primaryKey(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  orderIndex: integer('order_index').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  settingId: text('setting_id').references(() => settings.id),
  characterIdsJson: text('character_ids_json').notNull().default('[]'),
  cameraHint: text('camera_hint'),
  motionHint: text('motion_hint'),
  narration: text('narration'),
  dialoguesJson: text('dialogues_json').notNull().default('[]'),
  durationHintSec: integer('duration_hint_sec').notNull().default(8),
  keyframeStartPath: text('keyframe_start_path'),
  keyframeEndPath: text('keyframe_end_path'),
  videoPath: text('video_path'),
  audioPath: text('audio_path'),
  finalScenePath: text('final_scene_path'),
  status: text('status').notNull().default('pending'),
});
