CREATE TABLE `account_usage_log` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`used_at` text NOT NULL,
	`operation` text NOT NULL,
	`item_id` text,
	`cost` integer DEFAULT 0 NOT NULL,
	`cost_usd` real,
	`success` integer DEFAULT true NOT NULL,
	`error_message` text,
	`duration_ms` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `usage_log_by_account` ON `account_usage_log` (`account_id`,`used_at`);--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`email` text,
	`label` text,
	`profile_path` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`cooldown_until` integer,
	`has_pro_plan` integer,
	`credit_balance` integer DEFAULT 0 NOT NULL,
	`monthly_credits` integer DEFAULT 0 NOT NULL,
	`monthly_credits_used` integer DEFAULT 0 NOT NULL,
	`topup_credits` integer DEFAULT 0 NOT NULL,
	`monthly_reset_at` text,
	`total_used` integer DEFAULT 0 NOT NULL,
	`last_used_at` text,
	`last_balance_check_at` text,
	`fingerprint_seed` integer DEFAULT 0 NOT NULL,
	`user_agent_override` text,
	`viewport_override` text,
	`timezone_override` text,
	`locale_override` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`provider_data_json` text DEFAULT '{}' NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `accounts_by_provider` ON `accounts` (`provider`,`status`);--> statement-breakpoint
CREATE TABLE `arc_compilations` (
	`id` text PRIMARY KEY NOT NULL,
	`arc_id` text NOT NULL,
	`output_path` text,
	`duration_sec` integer,
	`episode_count` integer NOT NULL,
	`has_recap` integer DEFAULT false NOT NULL,
	`has_fade_transitions` integer DEFAULT true NOT NULL,
	`has_subtitle_overlay` integer DEFAULT true NOT NULL,
	`config_json` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`compiled_at` text,
	FOREIGN KEY (`arc_id`) REFERENCES `arcs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `arcs` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`arc_number` integer NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`chapter_start` integer NOT NULL,
	`chapter_end` integer,
	`visual_mode_override` text,
	`style_override` text,
	`video_provider_override` text,
	`episode_mode_override` text,
	`episode_chapter_count_override` integer,
	`arc_bible_json` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `chapters` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`arc_id` text,
	`chapter_number` integer NOT NULL,
	`title` text NOT NULL,
	`raw_text` text NOT NULL,
	`chapter_bible_json` text,
	`status` text DEFAULT 'imported' NOT NULL,
	`episode_id` text,
	`video_provider_override` text,
	`error_message` text,
	`imported_at` text NOT NULL,
	`analyzed_at` text,
	`rendered_at` text,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`arc_id`) REFERENCES `arcs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `chapters_by_number` ON `chapters` (`series_id`,`chapter_number`);--> statement-breakpoint
CREATE INDEX `chapters_by_status` ON `chapters` (`series_id`,`status`);--> statement-breakpoint
CREATE TABLE `character_account_affinity` (
	`character_id` text NOT NULL,
	`provider` text NOT NULL,
	`account_id` text NOT NULL,
	`assigned_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters_v2`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `char_acc_aff_pk` ON `character_account_affinity` (`character_id`,`provider`);--> statement-breakpoint
CREATE TABLE `character_memories` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`fact` text NOT NULL,
	`chapter_seen` integer NOT NULL,
	`importance` integer DEFAULT 3 NOT NULL,
	`category` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters_v2`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `character_memories_by_char` ON `character_memories` (`character_id`,`chapter_seen`);--> statement-breakpoint
CREATE INDEX `character_memories_by_importance` ON `character_memories` (`character_id`,`importance`);--> statement-breakpoint
CREATE TABLE `character_relationships` (
	`id` text PRIMARY KEY NOT NULL,
	`from_character_id` text NOT NULL,
	`to_character_id` text NOT NULL,
	`relationship` text NOT NULL,
	`notes` text,
	`from_chapter` integer,
	`to_chapter` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`from_character_id`) REFERENCES `characters_v2`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_character_id`) REFERENCES `characters_v2`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `character_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`character_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`chapter_start` integer NOT NULL,
	`chapter_end` integer,
	`appearance_json` text NOT NULL,
	`appearance_diff` text,
	`reference_image_path` text,
	`reference_images_json` text DEFAULT '{}',
	`reference_seed` integer,
	`cultivation_level` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters_v2`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `character_versions_by_char` ON `character_versions` (`character_id`,`version_number`);--> statement-breakpoint
CREATE INDEX `character_versions_by_range` ON `character_versions` (`character_id`,`chapter_start`,`chapter_end`);--> statement-breakpoint
CREATE TABLE `characters_v2` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`name` text NOT NULL,
	`aliases` text DEFAULT '[]' NOT NULL,
	`role` text NOT NULL,
	`active_version` integer DEFAULT 1 NOT NULL,
	`first_seen_chapter` integer,
	`last_seen_chapter` integer,
	`voice_id` text,
	`voice_provider` text DEFAULT 'elevenlabs',
	`voice_traits_json` text DEFAULT '{}' NOT NULL,
	`auto_version_detect` integer DEFAULT true NOT NULL,
	`is_locked` integer DEFAULT false NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `characters_v2_by_name` ON `characters_v2` (`series_id`,`name`);--> statement-breakpoint
CREATE TABLE `embeddings` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`series_id` text NOT NULL,
	`text` text NOT NULL,
	`vector` blob NOT NULL,
	`dim` integer DEFAULT 384 NOT NULL,
	`model` text DEFAULT 'multilingual-e5-small' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `embeddings_by_owner` ON `embeddings` (`owner_type`,`owner_id`);--> statement-breakpoint
CREATE INDEX `embeddings_by_series` ON `embeddings` (`series_id`,`owner_type`);--> statement-breakpoint
CREATE TABLE `episodes` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`arc_id` text,
	`episode_number` integer NOT NULL,
	`title` text NOT NULL,
	`chapter_ids_json` text DEFAULT '[]' NOT NULL,
	`output_path` text,
	`duration_sec` integer,
	`thumbnail_path` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`video_provider` text,
	`total_cost_usd` real,
	`total_credits_used` integer,
	`created_at` text NOT NULL,
	`rendered_at` text,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`arc_id`) REFERENCES `arcs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `provider_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`scene_id` text,
	`provider` text NOT NULL,
	`account_id` text NOT NULL,
	`external_job_id` text,
	`prompt_json` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`output_path` text,
	`cost_credits` integer,
	`cost_usd` real,
	`error_message` text,
	`submitted_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes_v2`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `provider_jobs_by_scene` ON `provider_jobs` (`scene_id`);--> statement-breakpoint
CREATE INDEX `provider_jobs_by_status` ON `provider_jobs` (`status`);--> statement-breakpoint
CREATE TABLE `scenes_v2` (
	`id` text PRIMARY KEY NOT NULL,
	`chapter_id` text NOT NULL,
	`order_index` integer NOT NULL,
	`title` text NOT NULL,
	`summary` text NOT NULL,
	`setting_id` text,
	`setting_angle` text,
	`setting_variant` text,
	`characters_json` text DEFAULT '[]' NOT NULL,
	`camera_hint` text,
	`motion_hint` text,
	`shot_type` text,
	`is_flashback` integer DEFAULT false NOT NULL,
	`flashback_target_chapter` integer,
	`narration` text,
	`dialogues_json` text DEFAULT '[]' NOT NULL,
	`duration_hint_sec` integer DEFAULT 8 NOT NULL,
	`keyframe_start_path` text,
	`keyframe_end_path` text,
	`video_path` text,
	`audio_path` text,
	`final_scene_path` text,
	`critic_score` real,
	`critic_passed` integer,
	`critic_issues_json` text,
	`regen_attempts` integer DEFAULT 0 NOT NULL,
	`video_provider_override` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`error_message` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`setting_id`) REFERENCES `settings_v2`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `scenes_v2_by_chapter` ON `scenes_v2` (`chapter_id`,`order_index`);--> statement-breakpoint
CREATE TABLE `series` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`visual_mode` text DEFAULT '2d' NOT NULL,
	`style` text DEFAULT 'anime_modern' NOT NULL,
	`aspect_ratio` text DEFAULT '16:9' NOT NULL,
	`language_hint` text DEFAULT 'vi' NOT NULL,
	`episode_mode` text DEFAULT 'one_chapter' NOT NULL,
	`episode_chapter_count` integer DEFAULT 1 NOT NULL,
	`default_video_provider` text DEFAULT 'kling-1.5-std' NOT NULL,
	`fallback_provider_chain` text DEFAULT '[]' NOT NULL,
	`allow_mixed_providers` integer DEFAULT false NOT NULL,
	`world_meta` text,
	`status` text DEFAULT 'active' NOT NULL,
	`storage_path_override` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `series_bibles` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`bible_json` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `setting_references` (
	`id` text PRIMARY KEY NOT NULL,
	`setting_id` text NOT NULL,
	`angle` text NOT NULL,
	`variant` text,
	`image_path` text,
	`prompt` text,
	`seed` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`setting_id`) REFERENCES `settings_v2`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `setting_refs_by_angle` ON `setting_references` (`setting_id`,`angle`,`variant`);--> statement-breakpoint
CREATE TABLE `settings_v2` (
	`id` text PRIMARY KEY NOT NULL,
	`series_id` text NOT NULL,
	`parent_setting_id` text,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`category` text,
	`atmosphere` text,
	`default_time_of_day` text,
	`default_weather` text,
	`first_seen_chapter` integer,
	`last_seen_chapter` integer,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`series_id`) REFERENCES `series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `settings_v2_by_name` ON `settings_v2` (`series_id`,`name`);