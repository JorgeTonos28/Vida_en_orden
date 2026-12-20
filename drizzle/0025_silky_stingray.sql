CREATE TABLE `privacy_recovery_generations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`challenge` text NOT NULL,
	`generated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `privacy_recovery_generations_challenge_unique` ON `privacy_recovery_generations` (`challenge`);--> statement-breakpoint
CREATE INDEX `privacy_recovery_generations_owner_idx` ON `privacy_recovery_generations` (`owner_id`,`generated_at`);