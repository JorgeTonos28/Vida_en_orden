CREATE TABLE `finance_fund_flow_links` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`flow_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`flow_id`) REFERENCES `finance_fund_flows`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_fund_flow_links_role_check" CHECK("finance_fund_flow_links"."role" IN ('origin','settlement'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_fund_flow_links_owner_transaction_unique` ON `finance_fund_flow_links` (`owner_id`,`transaction_id`);--> statement-breakpoint
CREATE INDEX `finance_fund_flow_links_owner_flow_idx` ON `finance_fund_flow_links` (`owner_id`,`flow_id`);--> statement-breakpoint
CREATE TABLE `finance_fund_flows` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`currency` text NOT NULL,
	`space_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `finance_spaces`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "finance_fund_flows_kind_check" CHECK("finance_fund_flows"."kind" IN ('own_transit','third_party'))
);
--> statement-breakpoint
CREATE INDEX `finance_fund_flows_owner_space_idx` ON `finance_fund_flows` (`owner_id`,`space_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_fund_flow_links` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`flow_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`),
	CONSTRAINT "mcp_stage_finance_fund_flow_links_role_check" CHECK("mcp_stage_finance_fund_flow_links"."role" IN ('origin','settlement'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_fund_links_transaction_unique` ON `mcp_stage_finance_fund_flow_links` (`proposal_id`,`owner_id`,`transaction_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_fund_flow_links_partition` ON `mcp_stage_finance_fund_flow_links` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_finance_fund_flows` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`currency` text NOT NULL,
	`space_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`),
	CONSTRAINT "mcp_stage_finance_fund_flows_kind_check" CHECK("mcp_stage_finance_fund_flows"."kind" IN ('own_transit','third_party'))
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_finance_fund_flows_partition` ON `mcp_stage_finance_fund_flows` (`proposal_id`);--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_fund_flows_insert` AFTER INSERT ON `finance_fund_flows` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_fund_flows_update` AFTER UPDATE ON `finance_fund_flows` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_fund_flows_delete` AFTER DELETE ON `finance_fund_flows` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_fund_flow_links_insert` AFTER INSERT ON `finance_fund_flow_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_fund_flow_links_update` AFTER UPDATE ON `finance_fund_flow_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_finance_fund_flow_links_delete` AFTER DELETE ON `finance_fund_flow_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;
