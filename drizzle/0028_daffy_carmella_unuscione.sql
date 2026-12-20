CREATE TABLE `finance_banks` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`display_name` text NOT NULL,
	`normalized` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`transfer_fees_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "finance_banks_active_check" CHECK("finance_banks"."active" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_banks_owner_normalized_unique` ON `finance_banks` (`owner_id`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_banks_owner_id_unique` ON `finance_banks` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `finance_banks_owner_active_idx` ON `finance_banks` (`owner_id`,`active`,`display_name`);--> statement-breakpoint
CREATE TABLE `finance_space_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`space_id` text NOT NULL,
	`account_id` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_space_accounts_owner_account_unique` ON `finance_space_accounts` (`owner_id`,`account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_space_accounts_owner_space_account_unique` ON `finance_space_accounts` (`owner_id`,`space_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `finance_space_accounts_owner_space_idx` ON `finance_space_accounts` (`owner_id`,`space_id`);--> statement-breakpoint
CREATE TABLE `finance_space_preferences` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`default_space_id` text,
	`selected_space_id` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `finance_spaces` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`safety_buffer_minor` integer,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "finance_spaces_active_check" CHECK("finance_spaces"."active" IN (0,1)),
	CONSTRAINT "finance_spaces_buffer_check" CHECK("finance_spaces"."safety_buffer_minor" IS NULL OR "finance_spaces"."safety_buffer_minor" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_spaces_owner_name_unique` ON `finance_spaces` (`owner_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_spaces_owner_id_unique` ON `finance_spaces` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `finance_spaces_owner_active_idx` ON `finance_spaces` (`owner_id`,`active`,`name`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_banks` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`display_name` text NOT NULL,
	`normalized` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`transfer_fees_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_finance_banks_unique` ON `mcp_stage_finance_banks` (`proposal_id`,`owner_id`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_banks_partition` ON `mcp_stage_finance_banks` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_space_accounts` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`space_id` text NOT NULL,
	`account_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_finance_space_account_unique` ON `mcp_stage_finance_space_accounts` (`proposal_id`,`owner_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_space_accounts_partition` ON `mcp_stage_finance_space_accounts` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_space_preferences` (
	`proposal_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`default_space_id` text,
	`selected_space_id` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `owner_id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_space_preferences_partition` ON `mcp_stage_finance_space_preferences` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_spaces` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`safety_buffer_minor` integer,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_finance_spaces_name_unique` ON `mcp_stage_finance_spaces` (`proposal_id`,`owner_id`,`name`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_spaces_partition` ON `mcp_stage_finance_spaces` (`proposal_id`);--> statement-breakpoint
ALTER TABLE `finance_accounts` ADD `bank_id` text;--> statement-breakpoint
ALTER TABLE `finance_accounts` ADD `holder_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_accounts` ADD `holder_identification` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_accounts` ADD `account_number` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_accounts` ADD `account_type` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_budgets` ADD `space_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_accounts` ADD `bank_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_accounts` ADD `holder_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_accounts` ADD `holder_identification` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_accounts` ADD `account_number` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_accounts` ADD `account_type` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_budgets` ADD `space_id` text;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_banks_insert AFTER INSERT ON finance_banks BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_banks_update AFTER UPDATE ON finance_banks BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_banks_delete AFTER DELETE ON finance_banks BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_space_accounts_insert AFTER INSERT ON finance_space_accounts BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_space_accounts_update AFTER UPDATE ON finance_space_accounts BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_space_accounts_delete AFTER DELETE ON finance_space_accounts BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_space_preferences_insert AFTER INSERT ON finance_space_preferences BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_space_preferences_update AFTER UPDATE ON finance_space_preferences BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_space_preferences_delete AFTER DELETE ON finance_space_preferences BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_spaces_insert AFTER INSERT ON finance_spaces BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_spaces_update AFTER UPDATE ON finance_spaces BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
--> statement-breakpoint
CREATE TRIGGER mcp_revision_finance_spaces_delete AFTER DELETE ON finance_spaces BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
