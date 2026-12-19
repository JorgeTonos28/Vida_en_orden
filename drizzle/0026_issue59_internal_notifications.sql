CREATE TABLE `notification_budget_threshold_states` (
	`owner_id` text NOT NULL,
	`period_key` text NOT NULL,
	`category_id` text NOT NULL,
	`concept_id` text DEFAULT '' NOT NULL,
	`threshold_pct` integer NOT NULL,
	`last_percent` integer NOT NULL,
	`triggered_at` integer,
	`updated_at` integer NOT NULL,
	CONSTRAINT "notification_budget_threshold_percent_check" CHECK("notification_budget_threshold_states"."threshold_pct" BETWEEN 1 AND 300 AND "notification_budget_threshold_states"."last_percent" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_budget_threshold_state_unique` ON `notification_budget_threshold_states` (`owner_id`,`period_key`,`category_id`,`concept_id`,`threshold_pct`);--> statement-breakpoint
CREATE INDEX `notification_budget_threshold_state_owner_idx` ON `notification_budget_threshold_states` (`owner_id`,`period_key`);--> statement-breakpoint
CREATE TABLE `notification_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`rule_key` text NOT NULL,
	`scope_type` text NOT NULL,
	`scope_key` text NOT NULL,
	`module` text NOT NULL,
	`notice_type` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`occurrence_key` text,
	`period_key` text,
	`anchor` text NOT NULL,
	`offset_minutes` integer DEFAULT 0 NOT NULL,
	`alert_time` text,
	`internal_mode` text DEFAULT 'inherit' NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`condition_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "notification_rules_scope_check" CHECK("notification_rules"."scope_type" IN ('default','module','record','occurrence','period')),
	CONSTRAINT "notification_rules_internal_check" CHECK("notification_rules"."internal_mode" IN ('inherit','on','off')),
	CONSTRAINT "notification_rules_enabled_check" CHECK("notification_rules"."enabled" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_rules_owner_rule_unique` ON `notification_rules` (`owner_id`,`rule_key`);--> statement-breakpoint
CREATE INDEX `notification_rules_owner_scope_idx` ON `notification_rules` (`owner_id`,`scope_type`,`scope_key`);--> statement-breakpoint
CREATE INDEX `notification_rules_owner_entity_idx` ON `notification_rules` (`owner_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `notification_settings` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`internal_enabled` integer DEFAULT 1 NOT NULL,
	`timezone` text DEFAULT 'America/Santo_Domingo' NOT NULL,
	`all_day_alert_time` text DEFAULT '09:00' NOT NULL,
	`quiet_start` text,
	`quiet_end` text,
	`daily_summary_enabled` integer DEFAULT 0 NOT NULL,
	`daily_summary_time` text DEFAULT '08:00' NOT NULL,
	`weekly_summary_enabled` integer DEFAULT 0 NOT NULL,
	`weekly_summary_weekday` integer DEFAULT 1 NOT NULL,
	`weekly_summary_time` text DEFAULT '08:00' NOT NULL,
	`activated_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "notification_settings_internal_check" CHECK("notification_settings"."internal_enabled" IN (0,1)),
	CONSTRAINT "notification_settings_summary_check" CHECK("notification_settings"."daily_summary_enabled" IN (0,1) AND "notification_settings"."weekly_summary_enabled" IN (0,1)),
	CONSTRAINT "notification_settings_weekday_check" CHECK("notification_settings"."weekly_summary_weekday" BETWEEN 1 AND 7)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`event_key` text NOT NULL,
	`module` text NOT NULL,
	`notice_type` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`occurrence_key` text DEFAULT '' NOT NULL,
	`rule_key` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`scheduled_at` integer NOT NULL,
	`generated_at` integer NOT NULL,
	`read_at` integer,
	`cancelled_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_owner_event_unique` ON `notifications` (`owner_id`,`event_key`);--> statement-breakpoint
CREATE INDEX `notifications_owner_history_idx` ON `notifications` (`owner_id`,`cancelled_at`,`read_at`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `notifications_owner_entity_idx` ON `notifications` (`owner_id`,`entity_type`,`entity_id`);--> statement-breakpoint
ALTER TABLE `shopping_lists` ADD `planned_for` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_shopping_lists` ADD `planned_for` text;
