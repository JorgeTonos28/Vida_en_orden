CREATE TABLE `privacy_recovery_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `privacy_recovery_codes_owner_hash_unique` ON `privacy_recovery_codes` (`owner_id`,`code_hash`);--> statement-breakpoint
CREATE INDEX `privacy_recovery_codes_owner_used_idx` ON `privacy_recovery_codes` (`owner_id`,`used_at`);
