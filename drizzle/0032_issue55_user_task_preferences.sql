CREATE TABLE `home_user_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`task_organization_json` text DEFAULT '{}' NOT NULL,
	`updated_at` text NOT NULL
);
