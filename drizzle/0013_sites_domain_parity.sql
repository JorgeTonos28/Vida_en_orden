ALTER TABLE `finance_obligations` ADD `income_payment_mode` text DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_obligations` ADD `expense_payment_mode` text DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_obligations` ADD `stopped_from_month` text;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_obligations` ADD `income_payment_mode` text DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_obligations` ADD `expense_payment_mode` text DEFAULT 'fixed' NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_obligations` ADD `stopped_from_month` text;