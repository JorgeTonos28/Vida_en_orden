CREATE TABLE `finance_transaction_distributions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`category_id` text NOT NULL,
	`concept_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`task_id` text,
	`project_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `finance_categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`concept_id`) REFERENCES `finance_concepts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_transaction_distributions_amount_positive_check" CHECK("finance_transaction_distributions"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_transaction_distributions_owner_id_unique` ON `finance_transaction_distributions` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `finance_transaction_distributions_owner_transaction_position_idx` ON `finance_transaction_distributions` (`owner_id`,`transaction_id`,`position`);--> statement-breakpoint
CREATE INDEX `finance_transaction_distributions_owner_category_concept_idx` ON `finance_transaction_distributions` (`owner_id`,`category_id`,`concept_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_transaction_distributions` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`category_id` text NOT NULL,
	`concept_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`task_id` text,
	`project_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_transaction_distributions_partition` ON `mcp_stage_finance_transaction_distributions` (`proposal_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_transaction_distributions_owner_transaction_position_idx` ON `mcp_stage_finance_transaction_distributions` (`owner_id`,`transaction_id`,`position`);
--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_transaction_distributions_insert` AFTER INSERT ON `finance_transaction_distributions` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_transaction_distributions_update` AFTER UPDATE ON `finance_transaction_distributions` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_transaction_distributions_delete` AFTER DELETE ON `finance_transaction_distributions` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
