-- Additive schema for issue #39 (stable concept IDs/details) and #44 (task forecasts).
-- Historical rows deliberately remain unclassified (concept_id NULL, review pending).
ALTER TABLE `finance_concepts` ADD `active` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_concepts` ADD `active` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `home_tasks` ADD `estimated_expense_minor` integer;--> statement-breakpoint
ALTER TABLE `home_tasks` ADD `expense_category_id` text;--> statement-breakpoint
ALTER TABLE `home_tasks` ADD `expense_concept_id` text;--> statement-breakpoint
ALTER TABLE `home_tasks` ADD `expense_adjustment_pending` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_home_tasks` ADD `estimated_expense_minor` integer;--> statement-breakpoint
ALTER TABLE `mcp_stage_home_tasks` ADD `expense_category_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_home_tasks` ADD `expense_concept_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_home_tasks` ADD `expense_adjustment_pending` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `concept_id` text;--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `detail` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `concept_review_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_transactions` ADD `concept_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_transactions` ADD `detail` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_transactions` ADD `concept_review_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_budgets` ADD `concept_id` text;--> statement-breakpoint
ALTER TABLE `finance_budgets` ADD `source_task_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_budgets` ADD `concept_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_budgets` ADD `source_task_id` text;--> statement-breakpoint
CREATE TABLE `finance_concept_categories` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_id` text NOT NULL,
  `concept_id` text NOT NULL,
  `category_id` text NOT NULL,
  `active` integer DEFAULT 1 NOT NULL CHECK (`active` IN (0,1)),
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_concept_categories_owner_concept_category_unique` ON `finance_concept_categories` (`owner_id`,`concept_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `finance_concept_categories_owner_category_active_idx` ON `finance_concept_categories` (`owner_id`,`category_id`,`active`);--> statement-breakpoint
CREATE INDEX `finance_concept_categories_owner_concept_idx` ON `finance_concept_categories` (`owner_id`,`concept_id`);--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_concept_categories_insert` AFTER INSERT ON `finance_concept_categories` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_concept_categories_update` AFTER UPDATE ON `finance_concept_categories` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_concept_categories_delete` AFTER DELETE ON `finance_concept_categories` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_concept_categories` (
  `proposal_id` text NOT NULL,
  `id` text NOT NULL,
  `owner_id` text NOT NULL,
  `concept_id` text NOT NULL,
  `category_id` text NOT NULL,
  `active` integer DEFAULT 1 NOT NULL CHECK (`active` IN (0,1)),
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`proposal_id`,`id`)
);--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_finance_concept_categories_unique` ON `mcp_stage_finance_concept_categories` (`proposal_id`,`owner_id`,`concept_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_concept_categories_partition` ON `mcp_stage_finance_concept_categories` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `finance_task_budget_allocations` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_id` text NOT NULL,
  `task_id` text NOT NULL,
  `budget_id` text NOT NULL,
  `amount_minor` integer NOT NULL CHECK (`amount_minor` >= 0),
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `finance_task_budget_allocations_owner_task_budget_unique` ON `finance_task_budget_allocations` (`owner_id`,`task_id`,`budget_id`);--> statement-breakpoint
CREATE INDEX `finance_task_budget_allocations_owner_task_idx` ON `finance_task_budget_allocations` (`owner_id`,`task_id`);--> statement-breakpoint
CREATE INDEX `finance_task_budget_allocations_owner_budget_idx` ON `finance_task_budget_allocations` (`owner_id`,`budget_id`);--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_task_budget_allocations_insert` AFTER INSERT ON `finance_task_budget_allocations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_task_budget_allocations_update` AFTER UPDATE ON `finance_task_budget_allocations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_task_budget_allocations_delete` AFTER DELETE ON `finance_task_budget_allocations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_task_budget_allocations` (
  `proposal_id` text NOT NULL,
  `id` text NOT NULL,
  `owner_id` text NOT NULL,
  `task_id` text NOT NULL,
  `budget_id` text NOT NULL,
  `amount_minor` integer NOT NULL CHECK (`amount_minor` >= 0),
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  PRIMARY KEY (`proposal_id`,`id`)
);--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_finance_task_budget_allocations_unique` ON `mcp_stage_finance_task_budget_allocations` (`proposal_id`,`owner_id`,`task_id`,`budget_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_task_budget_allocations_partition` ON `mcp_stage_finance_task_budget_allocations` (`proposal_id`);
