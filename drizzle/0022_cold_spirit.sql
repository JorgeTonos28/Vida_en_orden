CREATE TABLE `privacy_authenticators` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`public_key` text NOT NULL,
	`nickname` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `privacy_authenticators_owner_credential_unique` ON `privacy_authenticators` (`owner_id`,`credential_id`);--> statement-breakpoint
CREATE INDEX `privacy_authenticators_owner_active_idx` ON `privacy_authenticators` (`owner_id`,`revoked_at`);--> statement-breakpoint
CREATE TABLE `privacy_challenges` (
	`challenge` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`device_hash` text NOT NULL,
	`purpose` text NOT NULL,
	`origin` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used` integer DEFAULT 0 NOT NULL,
	CONSTRAINT "privacy_challenges_purpose_check" CHECK("privacy_challenges"."purpose" IN ('unlock_app','unlock_finance','settings','authenticator_add','authenticator_revoke')),
	CONSTRAINT "privacy_challenges_used_check" CHECK("privacy_challenges"."used" IN (0,1)),
	CONSTRAINT "privacy_challenges_expiry_check" CHECK("privacy_challenges"."expires_at" = "privacy_challenges"."created_at" + 120000)
);
--> statement-breakpoint
CREATE INDEX `privacy_challenges_owner_expiry_idx` ON `privacy_challenges` (`owner_id`,`expires_at`);--> statement-breakpoint
CREATE TABLE `privacy_devices` (
	`device_hash` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`app_locked` integer DEFAULT 1 NOT NULL,
	`finance_locked` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	CONSTRAINT "privacy_devices_app_locked_check" CHECK("privacy_devices"."app_locked" IN (0,1)),
	CONSTRAINT "privacy_devices_finance_locked_check" CHECK("privacy_devices"."finance_locked" IN (0,1))
);
--> statement-breakpoint
CREATE INDEX `privacy_devices_owner_idx` ON `privacy_devices` (`owner_id`,`last_seen_at`);--> statement-breakpoint
CREATE TABLE `privacy_sessions` (
	`session_hash` text PRIMARY KEY NOT NULL,
	`challenge` text NOT NULL,
	`owner_id` text NOT NULL,
	`device_hash` text NOT NULL,
	`level` text NOT NULL,
	`parent_session_hash` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`last_activity_at` integer NOT NULL,
	`revoked_at` integer,
	CONSTRAINT "privacy_sessions_level_check" CHECK("privacy_sessions"."level" IN ('app','finance')),
	CONSTRAINT "privacy_sessions_expiry_check" CHECK("privacy_sessions"."expires_at" = "privacy_sessions"."created_at" + 28800000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `privacy_sessions_challenge_unique` ON `privacy_sessions` (`challenge`);--> statement-breakpoint
CREATE INDEX `privacy_sessions_owner_device_level_idx` ON `privacy_sessions` (`owner_id`,`device_hash`,`level`,`expires_at`);--> statement-breakpoint
CREATE TABLE `privacy_settings` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`app_lock_enabled` integer DEFAULT 0 NOT NULL,
	`finance_lock_enabled` integer DEFAULT 0 NOT NULL,
	`app_idle_minutes` integer DEFAULT 5 NOT NULL,
	`finance_idle_minutes` integer DEFAULT 5 NOT NULL,
	`app_lock_on_background` integer DEFAULT 0 NOT NULL,
	`finance_lock_on_background` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "privacy_settings_app_enabled_check" CHECK("privacy_settings"."app_lock_enabled" IN (0,1)),
	CONSTRAINT "privacy_settings_finance_enabled_check" CHECK("privacy_settings"."finance_lock_enabled" IN (0,1)),
	CONSTRAINT "privacy_settings_app_timeout_check" CHECK("privacy_settings"."app_idle_minutes" BETWEEN 1 AND 60),
	CONSTRAINT "privacy_settings_finance_timeout_check" CHECK("privacy_settings"."finance_idle_minutes" BETWEEN 1 AND 60),
	CONSTRAINT "privacy_settings_app_background_check" CHECK("privacy_settings"."app_lock_on_background" IN (0,1)),
	CONSTRAINT "privacy_settings_finance_background_check" CHECK("privacy_settings"."finance_lock_on_background" IN (0,1))
);
