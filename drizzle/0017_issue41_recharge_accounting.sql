ALTER TABLE `finance_settings` ADD `recharge_tax_rate_bps` integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE `finance_transactions` ADD `recharge_tax_minor` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_settings` ADD `recharge_tax_rate_bps` integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE `mcp_stage_finance_transactions` ADD `recharge_tax_minor` integer DEFAULT 0 NOT NULL;