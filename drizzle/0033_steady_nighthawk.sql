ALTER TABLE `finance_obligations` ADD `concept_id` text;--> statement-breakpoint
ALTER TABLE `finance_obligations` ADD `budget_coverage_scope` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_obligations` ADD `concept_id` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_obligations` ADD `budget_coverage_scope` text;--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `obligation_coverage_snapshot` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_transactions` ADD `obligation_coverage_snapshot` text;