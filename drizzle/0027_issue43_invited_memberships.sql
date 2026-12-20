CREATE TABLE `app_access_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`target_user_id` text,
	`invitation_id` text,
	`action` text NOT NULL,
	`occurred_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `app_access_audit_actor_time_idx` ON `app_access_audit` (`actor_user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `app_access_audit_target_time_idx` ON `app_access_audit` (`target_user_id`,`occurred_at`);--> statement-breakpoint
CREATE TABLE `app_user_invites` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`token_hash` text NOT NULL,
	`tenant_id` text NOT NULL,
	`created_by_user_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`accepted_user_id` text,
	`revoked_at` integer,
	CONSTRAINT "app_user_invites_status_check" CHECK( "app_user_invites"."status" IN ('pending','accepted','expired','revoked')),
	CONSTRAINT "app_user_invites_expiry_check" CHECK("app_user_invites"."expires_at" > "app_user_invites"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_user_invites_token_hash_unique` ON `app_user_invites` (`token_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `app_user_invites_tenant_id_unique` ON `app_user_invites` (`tenant_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `app_user_invites_one_pending_email` ON `app_user_invites` (`email`) WHERE "app_user_invites"."status" = 'pending';--> statement-breakpoint
CREATE INDEX `app_user_invites_status_expiry_idx` ON `app_user_invites` (`status`,`expires_at`);--> statement-breakpoint
CREATE TABLE `app_users` (
	`user_id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`tenant_id` text NOT NULL,
	`invitation_id` text NOT NULL,
	`full_name` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`invited_at` integer NOT NULL,
	`activated_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "app_users_status_check" CHECK( "app_users"."status" IN ('active','suspended','revoked'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_users_email_unique` ON `app_users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `app_users_tenant_id_unique` ON `app_users` (`tenant_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `app_users_invitation_id_unique` ON `app_users` (`invitation_id`);--> statement-breakpoint
CREATE INDEX `app_users_status_idx` ON `app_users` (`status`);