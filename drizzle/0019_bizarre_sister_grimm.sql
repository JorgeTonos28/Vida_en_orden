CREATE TABLE `shopping_aisles` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`name` text NOT NULL,
	`order_index` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_aisles_owner_branch_name_unique` ON `shopping_aisles` (`owner_id`,`branch_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_aisles_owner_id_unique` ON `shopping_aisles` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_aisles_branch_order_idx` ON `shopping_aisles` (`owner_id`,`branch_id`,`order_index`);--> statement-breakpoint
CREATE TABLE `shopping_branches` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`establishment_code` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`opening_hours_json` text,
	`special_hours_json` text,
	`notes` text DEFAULT '' NOT NULL,
	`confirmation_status` text DEFAULT 'unconfirmed' NOT NULL,
	`source` text,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_branches_owner_establishment_name_unique` ON `shopping_branches` (`owner_id`,`establishment_code`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_branches_owner_id_unique` ON `shopping_branches` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_branches_owner_establishment_idx` ON `shopping_branches` (`owner_id`,`establishment_code`,`active`);--> statement-breakpoint
CREATE TABLE `shopping_brands` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_brands_owner_normalized_unique` ON `shopping_brands` (`owner_id`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_brands_owner_id_unique` ON `shopping_brands` (`owner_id`,`id`);--> statement-breakpoint
CREATE TABLE `shopping_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "shopping_categories_active_check" CHECK("shopping_categories"."active" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_categories_owner_normalized_unique` ON `shopping_categories` (`owner_id`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_categories_owner_id_unique` ON `shopping_categories` (`owner_id`,`id`);--> statement-breakpoint
CREATE TABLE `shopping_establishments` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`normalized` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "shopping_establishments_active_check" CHECK("shopping_establishments"."active" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_establishments_owner_normalized_unique` ON `shopping_establishments` (`owner_id`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_establishments_owner_id_unique` ON `shopping_establishments` (`owner_id`,`id`);--> statement-breakpoint
CREATE TABLE `shopping_finance_links` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`receipt_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`receipt_id`) REFERENCES `shopping_receipts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`transaction_id`) REFERENCES `finance_transactions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_finance_links_transaction_unique` ON `shopping_finance_links` (`owner_id`,`transaction_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_finance_links_owner_id_unique` ON `shopping_finance_links` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_finance_links_receipt_idx` ON `shopping_finance_links` (`owner_id`,`receipt_id`);--> statement-breakpoint
CREATE TABLE `shopping_import_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`source_key` text NOT NULL,
	`input_hash` text NOT NULL,
	`added_count` integer NOT NULL,
	`matched_count` integer NOT NULL,
	`duplicate_count` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_import_batches_owner_source_unique` ON `shopping_import_batches` (`owner_id`,`source_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_import_batches_owner_id_unique` ON `shopping_import_batches` (`owner_id`,`id`);--> statement-breakpoint
CREATE TABLE `shopping_list_items` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`list_id` text NOT NULL,
	`product_id` text,
	`variant_id` text,
	`presentation_id` text,
	`requested_name` text NOT NULL,
	`planned_quantity` real,
	`unit` text,
	`establishment_code` text,
	`branch_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`order_index` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `shopping_lists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `shopping_products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `shopping_variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`presentation_id`) REFERENCES `shopping_presentations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_list_items_owner_id_unique` ON `shopping_list_items` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_list_items_list_order_idx` ON `shopping_list_items` (`owner_id`,`list_id`,`order_index`);--> statement-breakpoint
CREATE INDEX `shopping_list_items_product_idx` ON `shopping_list_items` (`owner_id`,`product_id`,`presentation_id`);--> statement-breakpoint
CREATE TABLE `shopping_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`is_template` integer DEFAULT 0 NOT NULL,
	`last_used_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_lists_owner_id_unique` ON `shopping_lists` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_lists_owner_status_idx` ON `shopping_lists` (`owner_id`,`status`,`updated_at`);--> statement-breakpoint
CREATE TABLE `shopping_locations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`aisle_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`aisle_id`) REFERENCES `shopping_aisles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_locations_owner_entity_branch_unique` ON `shopping_locations` (`owner_id`,`entity_type`,`entity_id`,`branch_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_locations_owner_id_unique` ON `shopping_locations` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_locations_branch_aisle_idx` ON `shopping_locations` (`owner_id`,`branch_id`,`aisle_id`);--> statement-breakpoint
CREATE TABLE `shopping_presentations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`variant_id` text NOT NULL,
	`name` text,
	`content_quantity` real,
	`content_unit` text,
	`units_per_package` real,
	`barcode` text,
	`normalized` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`variant_id`) REFERENCES `shopping_variants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_presentations_owner_variant_normalized_unique` ON `shopping_presentations` (`owner_id`,`variant_id`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_presentations_owner_id_unique` ON `shopping_presentations` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_presentations_owner_variant_idx` ON `shopping_presentations` (`owner_id`,`variant_id`);--> statement-breakpoint
CREATE TABLE `shopping_price_observations` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`presentation_id` text NOT NULL,
	`establishment_code` text NOT NULL,
	`branch_id` text,
	`observed_at` text NOT NULL,
	`shelf_price_minor` integer,
	`currency` text DEFAULT 'DOP' NOT NULL,
	`tax_treatment` text,
	`tax_rate_bps` integer,
	`tax_minor` integer,
	`discount_minor` integer,
	`total_minor` integer,
	`promotion` text,
	`conditions` text,
	`source` text DEFAULT 'user_observation' NOT NULL,
	`status` text DEFAULT 'observed' NOT NULL,
	`valid_until` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`presentation_id`) REFERENCES `shopping_presentations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_price_observations_owner_id_unique` ON `shopping_price_observations` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_prices_presentation_store_history_idx` ON `shopping_price_observations` (`owner_id`,`presentation_id`,`establishment_code`,`branch_id`,`observed_at`);--> statement-breakpoint
CREATE TABLE `shopping_products` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`category_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "shopping_products_active_check" CHECK("shopping_products"."active" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_products_owner_normalized_unique` ON `shopping_products` (`owner_id`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_products_owner_id_unique` ON `shopping_products` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_products_owner_category_idx` ON `shopping_products` (`owner_id`,`category_id`,`active`);--> statement-breakpoint
CREATE TABLE `shopping_receipt_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`receipt_id` text NOT NULL,
	`session_item_id` text,
	`line_number` integer NOT NULL,
	`source_text` text NOT NULL,
	`candidate_product_ids_json` text DEFAULT '[]' NOT NULL,
	`confidence` text DEFAULT 'none' NOT NULL,
	`matched_product_id` text,
	`matched_variant_id` text,
	`matched_presentation_id` text,
	`resolution` text DEFAULT 'pending' NOT NULL,
	`quantity` real,
	`unit_price_minor` integer,
	`subtotal_minor` integer,
	`discount_minor` integer,
	`tax_minor` integer,
	`total_minor` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`receipt_id`) REFERENCES `shopping_receipts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`session_item_id`) REFERENCES `shopping_session_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`matched_product_id`) REFERENCES `shopping_products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`matched_variant_id`) REFERENCES `shopping_variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`matched_presentation_id`) REFERENCES `shopping_presentations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_receipt_lines_owner_id_unique` ON `shopping_receipt_lines` (`owner_id`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_receipt_lines_receipt_line_unique` ON `shopping_receipt_lines` (`owner_id`,`receipt_id`,`line_number`);--> statement-breakpoint
CREATE INDEX `shopping_receipt_lines_resolution_idx` ON `shopping_receipt_lines` (`owner_id`,`receipt_id`,`resolution`);--> statement-breakpoint
CREATE TABLE `shopping_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`session_id` text,
	`establishment_code` text,
	`branch_id` text,
	`invoice_id` text,
	`fingerprint` text NOT NULL,
	`fingerprint_strength` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`occurred_on` text,
	`currency` text DEFAULT 'DOP' NOT NULL,
	`subtotal_minor` integer,
	`discount_minor` integer,
	`tax_minor` integer,
	`total_minor` integer,
	`paid_total_minor` integer,
	`source_name` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `shopping_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_receipts_owner_fingerprint_unique` ON `shopping_receipts` (`owner_id`,`fingerprint`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_receipts_owner_id_unique` ON `shopping_receipts` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_receipts_owner_date_idx` ON `shopping_receipts` (`owner_id`,`occurred_on`,`created_at`);--> statement-breakpoint
CREATE TABLE `shopping_session_items` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`session_id` text NOT NULL,
	`list_item_id` text,
	`product_id` text,
	`variant_id` text,
	`presentation_id` text,
	`requested_name` text NOT NULL,
	`observed_text` text,
	`product_snapshot` text,
	`brand_snapshot` text,
	`variant_snapshot` text,
	`recipient_snapshot` text,
	`presentation_snapshot` text,
	`planned_quantity` real,
	`purchased_quantity` real,
	`unit` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`establishment_code` text,
	`branch_id` text,
	`aisle_id` text,
	`shelf_price_minor` integer,
	`currency` text DEFAULT 'DOP' NOT NULL,
	`tax_treatment` text,
	`tax_rate_bps` integer,
	`tax_minor` integer,
	`discount_minor` integer,
	`total_estimate_minor` integer,
	`actual_subtotal_minor` integer,
	`actual_discount_minor` integer,
	`actual_tax_minor` integer,
	`actual_total_minor` integer,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `shopping_sessions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`list_item_id`) REFERENCES `shopping_list_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `shopping_products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `shopping_variants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`presentation_id`) REFERENCES `shopping_presentations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`aisle_id`) REFERENCES `shopping_aisles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_session_items_owner_id_unique` ON `shopping_session_items` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_session_items_session_idx` ON `shopping_session_items` (`owner_id`,`session_id`,`status`);--> statement-breakpoint
CREATE INDEX `shopping_session_items_list_item_idx` ON `shopping_session_items` (`owner_id`,`list_item_id`);--> statement-breakpoint
CREATE TABLE `shopping_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`list_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`establishment_code` text,
	`branch_id` text,
	`started_at` text NOT NULL,
	`completed_at` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `shopping_lists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`branch_id`) REFERENCES `shopping_branches`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_sessions_owner_id_unique` ON `shopping_sessions` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_sessions_owner_status_idx` ON `shopping_sessions` (`owner_id`,`status`,`started_at`);--> statement-breakpoint
CREATE TABLE `shopping_tax_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`treatment` text NOT NULL,
	`rate_bps` integer,
	`confirmed` integer DEFAULT 0 NOT NULL,
	`effective_from` text NOT NULL,
	`effective_to` text,
	`source` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_tax_rules_owner_id_unique` ON `shopping_tax_rules` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_tax_rules_lookup_idx` ON `shopping_tax_rules` (`owner_id`,`target_type`,`target_id`,`effective_from`);--> statement-breakpoint
CREATE TABLE `shopping_term_links` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`term_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`term_id`) REFERENCES `shopping_terms`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_term_links_unique` ON `shopping_term_links` (`owner_id`,`term_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_term_links_owner_id_unique` ON `shopping_term_links` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_term_links_entity_idx` ON `shopping_term_links` (`owner_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `shopping_terms` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`term` text NOT NULL,
	`normalized` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "shopping_terms_kind_check" CHECK("shopping_terms"."kind" IN ('tag','alias','preference'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_terms_owner_kind_normalized_unique` ON `shopping_terms` (`owner_id`,`kind`,`normalized`);--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_terms_owner_id_unique` ON `shopping_terms` (`owner_id`,`id`);--> statement-breakpoint
CREATE TABLE `shopping_variants` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`product_id` text NOT NULL,
	`brand_id` text,
	`name` text,
	`recipient` text,
	`attributes_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `shopping_products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brand_id`) REFERENCES `shopping_brands`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shopping_variants_owner_id_unique` ON `shopping_variants` (`owner_id`,`id`);--> statement-breakpoint
CREATE INDEX `shopping_variants_owner_product_idx` ON `shopping_variants` (`owner_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `shopping_variants_owner_brand_idx` ON `shopping_variants` (`owner_id`,`brand_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_aisles` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`name` text NOT NULL,
	`order_index` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_aisles_owner_branch_name_unique` ON `mcp_stage_shopping_aisles` (`proposal_id`,`owner_id`,`branch_id`,`name`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_aisles_branch_order_idx` ON `mcp_stage_shopping_aisles` (`owner_id`,`branch_id`,`order_index`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_aisles_partition` ON `mcp_stage_shopping_aisles` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_branches` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`establishment_code` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`opening_hours_json` text,
	`special_hours_json` text,
	`notes` text DEFAULT '' NOT NULL,
	`confirmation_status` text DEFAULT 'unconfirmed' NOT NULL,
	`source` text,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_branches_owner_establishment_name_unique` ON `mcp_stage_shopping_branches` (`proposal_id`,`owner_id`,`establishment_code`,`name`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_branches_owner_establishment_idx` ON `mcp_stage_shopping_branches` (`owner_id`,`establishment_code`,`active`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_branches_partition` ON `mcp_stage_shopping_branches` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_brands` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_brands_owner_normalized_unique` ON `mcp_stage_shopping_brands` (`proposal_id`,`owner_id`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_brands_partition` ON `mcp_stage_shopping_brands` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_categories` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_categories_owner_normalized_unique` ON `mcp_stage_shopping_categories` (`proposal_id`,`owner_id`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_categories_partition` ON `mcp_stage_shopping_categories` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_establishments` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`normalized` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_establishments_owner_normalized_unique` ON `mcp_stage_shopping_establishments` (`proposal_id`,`owner_id`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_establishments_partition` ON `mcp_stage_shopping_establishments` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_finance_links` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`receipt_id` text NOT NULL,
	`transaction_id` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_finance_links_transaction_unique` ON `mcp_stage_shopping_finance_links` (`proposal_id`,`owner_id`,`transaction_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_finance_links_receipt_idx` ON `mcp_stage_shopping_finance_links` (`owner_id`,`receipt_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_finance_links_partition` ON `mcp_stage_shopping_finance_links` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_import_batches` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`source_key` text NOT NULL,
	`input_hash` text NOT NULL,
	`added_count` integer NOT NULL,
	`matched_count` integer NOT NULL,
	`duplicate_count` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_import_batches_owner_source_unique` ON `mcp_stage_shopping_import_batches` (`proposal_id`,`owner_id`,`source_key`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_import_batches_partition` ON `mcp_stage_shopping_import_batches` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_list_items` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`list_id` text NOT NULL,
	`product_id` text,
	`variant_id` text,
	`presentation_id` text,
	`requested_name` text NOT NULL,
	`planned_quantity` real,
	`unit` text,
	`establishment_code` text,
	`branch_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`order_index` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_list_items_list_order_idx` ON `mcp_stage_shopping_list_items` (`owner_id`,`list_id`,`order_index`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_list_items_product_idx` ON `mcp_stage_shopping_list_items` (`owner_id`,`product_id`,`presentation_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_list_items_partition` ON `mcp_stage_shopping_list_items` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_lists` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`is_template` integer DEFAULT 0 NOT NULL,
	`last_used_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_lists_owner_status_idx` ON `mcp_stage_shopping_lists` (`owner_id`,`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_lists_partition` ON `mcp_stage_shopping_lists` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_locations` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`aisle_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_locations_owner_entity_branch_unique` ON `mcp_stage_shopping_locations` (`proposal_id`,`owner_id`,`entity_type`,`entity_id`,`branch_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_locations_branch_aisle_idx` ON `mcp_stage_shopping_locations` (`owner_id`,`branch_id`,`aisle_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_locations_partition` ON `mcp_stage_shopping_locations` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_presentations` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`variant_id` text NOT NULL,
	`name` text,
	`content_quantity` real,
	`content_unit` text,
	`units_per_package` real,
	`barcode` text,
	`normalized` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_presentations_owner_variant_normalized_unique` ON `mcp_stage_shopping_presentations` (`proposal_id`,`owner_id`,`variant_id`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_presentations_owner_variant_idx` ON `mcp_stage_shopping_presentations` (`owner_id`,`variant_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_presentations_partition` ON `mcp_stage_shopping_presentations` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_price_observations` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`presentation_id` text NOT NULL,
	`establishment_code` text NOT NULL,
	`branch_id` text,
	`observed_at` text NOT NULL,
	`shelf_price_minor` integer,
	`currency` text DEFAULT 'DOP' NOT NULL,
	`tax_treatment` text,
	`tax_rate_bps` integer,
	`tax_minor` integer,
	`discount_minor` integer,
	`total_minor` integer,
	`promotion` text,
	`conditions` text,
	`source` text DEFAULT 'user_observation' NOT NULL,
	`status` text DEFAULT 'observed' NOT NULL,
	`valid_until` text,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_price_observations_shopping_prices_presentation_store_history_idx` ON `mcp_stage_shopping_price_observations` (`owner_id`,`presentation_id`,`establishment_code`,`branch_id`,`observed_at`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_price_observations_partition` ON `mcp_stage_shopping_price_observations` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_products` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized` text NOT NULL,
	`category_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_products_owner_normalized_unique` ON `mcp_stage_shopping_products` (`proposal_id`,`owner_id`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_products_owner_category_idx` ON `mcp_stage_shopping_products` (`owner_id`,`category_id`,`active`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_products_partition` ON `mcp_stage_shopping_products` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_receipt_lines` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`receipt_id` text NOT NULL,
	`session_item_id` text,
	`line_number` integer NOT NULL,
	`source_text` text NOT NULL,
	`candidate_product_ids_json` text DEFAULT '[]' NOT NULL,
	`confidence` text DEFAULT 'none' NOT NULL,
	`matched_product_id` text,
	`matched_variant_id` text,
	`matched_presentation_id` text,
	`resolution` text DEFAULT 'pending' NOT NULL,
	`quantity` real,
	`unit_price_minor` integer,
	`subtotal_minor` integer,
	`discount_minor` integer,
	`tax_minor` integer,
	`total_minor` integer,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_receipt_lines_receipt_line_unique` ON `mcp_stage_shopping_receipt_lines` (`proposal_id`,`owner_id`,`receipt_id`,`line_number`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_receipt_lines_resolution_idx` ON `mcp_stage_shopping_receipt_lines` (`owner_id`,`receipt_id`,`resolution`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_receipt_lines_partition` ON `mcp_stage_shopping_receipt_lines` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_receipts` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`session_id` text,
	`establishment_code` text,
	`branch_id` text,
	`invoice_id` text,
	`fingerprint` text NOT NULL,
	`fingerprint_strength` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`occurred_on` text,
	`currency` text DEFAULT 'DOP' NOT NULL,
	`subtotal_minor` integer,
	`discount_minor` integer,
	`tax_minor` integer,
	`total_minor` integer,
	`paid_total_minor` integer,
	`source_name` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_receipts_owner_fingerprint_unique` ON `mcp_stage_shopping_receipts` (`proposal_id`,`owner_id`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_receipts_owner_date_idx` ON `mcp_stage_shopping_receipts` (`owner_id`,`occurred_on`,`created_at`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_receipts_partition` ON `mcp_stage_shopping_receipts` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_session_items` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`session_id` text NOT NULL,
	`list_item_id` text,
	`product_id` text,
	`variant_id` text,
	`presentation_id` text,
	`requested_name` text NOT NULL,
	`observed_text` text,
	`product_snapshot` text,
	`brand_snapshot` text,
	`variant_snapshot` text,
	`recipient_snapshot` text,
	`presentation_snapshot` text,
	`planned_quantity` real,
	`purchased_quantity` real,
	`unit` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`establishment_code` text,
	`branch_id` text,
	`aisle_id` text,
	`shelf_price_minor` integer,
	`currency` text DEFAULT 'DOP' NOT NULL,
	`tax_treatment` text,
	`tax_rate_bps` integer,
	`tax_minor` integer,
	`discount_minor` integer,
	`total_estimate_minor` integer,
	`actual_subtotal_minor` integer,
	`actual_discount_minor` integer,
	`actual_tax_minor` integer,
	`actual_total_minor` integer,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_session_items_session_idx` ON `mcp_stage_shopping_session_items` (`owner_id`,`session_id`,`status`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_session_items_list_item_idx` ON `mcp_stage_shopping_session_items` (`owner_id`,`list_item_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_session_items_partition` ON `mcp_stage_shopping_session_items` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_sessions` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`list_id` text,
	`status` text DEFAULT 'active' NOT NULL,
	`establishment_code` text,
	`branch_id` text,
	`started_at` text NOT NULL,
	`completed_at` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_sessions_owner_status_idx` ON `mcp_stage_shopping_sessions` (`owner_id`,`status`,`started_at`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_sessions_partition` ON `mcp_stage_shopping_sessions` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_tax_rules` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`treatment` text NOT NULL,
	`rate_bps` integer,
	`confirmed` integer DEFAULT 0 NOT NULL,
	`effective_from` text NOT NULL,
	`effective_to` text,
	`source` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_tax_rules_owner_target_from_unique` ON `mcp_stage_shopping_tax_rules` (`proposal_id`,`owner_id`,`target_type`,`target_id`,`effective_from`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_tax_rules_lookup_idx` ON `mcp_stage_shopping_tax_rules` (`owner_id`,`target_type`,`target_id`,`effective_from`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_tax_rules_partition` ON `mcp_stage_shopping_tax_rules` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_term_links` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`term_id` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_term_links_unique` ON `mcp_stage_shopping_term_links` (`proposal_id`,`owner_id`,`term_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_term_links_entity_idx` ON `mcp_stage_shopping_term_links` (`owner_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_term_links_partition` ON `mcp_stage_shopping_term_links` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_terms` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`term` text NOT NULL,
	`normalized` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_stage_shopping_terms_owner_kind_normalized_unique` ON `mcp_stage_shopping_terms` (`proposal_id`,`owner_id`,`kind`,`normalized`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_terms_partition` ON `mcp_stage_shopping_terms` (`proposal_id`);--> statement-breakpoint
CREATE TABLE `mcp_stage_shopping_variants` (
	`proposal_id` text NOT NULL,
	`id` text NOT NULL,
	`owner_id` text NOT NULL,
	`product_id` text NOT NULL,
	`brand_id` text,
	`name` text,
	`recipient` text,
	`attributes_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`proposal_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_variants_owner_product_idx` ON `mcp_stage_shopping_variants` (`owner_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_variants_owner_brand_idx` ON `mcp_stage_shopping_variants` (`owner_id`,`brand_id`);--> statement-breakpoint
CREATE INDEX `mcp_stage_shopping_variants_partition` ON `mcp_stage_shopping_variants` (`proposal_id`);
CREATE TRIGGER `mcp_revision_shopping_aisles_insert` AFTER INSERT ON `shopping_aisles` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_aisles_update` AFTER UPDATE ON `shopping_aisles` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_aisles_delete` AFTER DELETE ON `shopping_aisles` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_branches_insert` AFTER INSERT ON `shopping_branches` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_branches_update` AFTER UPDATE ON `shopping_branches` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_branches_delete` AFTER DELETE ON `shopping_branches` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_brands_insert` AFTER INSERT ON `shopping_brands` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_brands_update` AFTER UPDATE ON `shopping_brands` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_brands_delete` AFTER DELETE ON `shopping_brands` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_categories_insert` AFTER INSERT ON `shopping_categories` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_categories_update` AFTER UPDATE ON `shopping_categories` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_categories_delete` AFTER DELETE ON `shopping_categories` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_establishments_insert` AFTER INSERT ON `shopping_establishments` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_establishments_update` AFTER UPDATE ON `shopping_establishments` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_establishments_delete` AFTER DELETE ON `shopping_establishments` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_finance_links_insert` AFTER INSERT ON `shopping_finance_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_finance_links_update` AFTER UPDATE ON `shopping_finance_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_finance_links_delete` AFTER DELETE ON `shopping_finance_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_import_batches_insert` AFTER INSERT ON `shopping_import_batches` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_import_batches_update` AFTER UPDATE ON `shopping_import_batches` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_import_batches_delete` AFTER DELETE ON `shopping_import_batches` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_list_items_insert` AFTER INSERT ON `shopping_list_items` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_list_items_update` AFTER UPDATE ON `shopping_list_items` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_list_items_delete` AFTER DELETE ON `shopping_list_items` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_lists_insert` AFTER INSERT ON `shopping_lists` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_lists_update` AFTER UPDATE ON `shopping_lists` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_lists_delete` AFTER DELETE ON `shopping_lists` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_locations_insert` AFTER INSERT ON `shopping_locations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_locations_update` AFTER UPDATE ON `shopping_locations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_locations_delete` AFTER DELETE ON `shopping_locations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_presentations_insert` AFTER INSERT ON `shopping_presentations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_presentations_update` AFTER UPDATE ON `shopping_presentations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_presentations_delete` AFTER DELETE ON `shopping_presentations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_price_observations_insert` AFTER INSERT ON `shopping_price_observations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_price_observations_update` AFTER UPDATE ON `shopping_price_observations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_price_observations_delete` AFTER DELETE ON `shopping_price_observations` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_products_insert` AFTER INSERT ON `shopping_products` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_products_update` AFTER UPDATE ON `shopping_products` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_products_delete` AFTER DELETE ON `shopping_products` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_receipt_lines_insert` AFTER INSERT ON `shopping_receipt_lines` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_receipt_lines_update` AFTER UPDATE ON `shopping_receipt_lines` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_receipt_lines_delete` AFTER DELETE ON `shopping_receipt_lines` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_receipts_insert` AFTER INSERT ON `shopping_receipts` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_receipts_update` AFTER UPDATE ON `shopping_receipts` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_receipts_delete` AFTER DELETE ON `shopping_receipts` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_session_items_insert` AFTER INSERT ON `shopping_session_items` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_session_items_update` AFTER UPDATE ON `shopping_session_items` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_session_items_delete` AFTER DELETE ON `shopping_session_items` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_sessions_insert` AFTER INSERT ON `shopping_sessions` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_sessions_update` AFTER UPDATE ON `shopping_sessions` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_sessions_delete` AFTER DELETE ON `shopping_sessions` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_tax_rules_insert` AFTER INSERT ON `shopping_tax_rules` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_tax_rules_update` AFTER UPDATE ON `shopping_tax_rules` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_tax_rules_delete` AFTER DELETE ON `shopping_tax_rules` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_term_links_insert` AFTER INSERT ON `shopping_term_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_term_links_update` AFTER UPDATE ON `shopping_term_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_term_links_delete` AFTER DELETE ON `shopping_term_links` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_terms_insert` AFTER INSERT ON `shopping_terms` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_terms_update` AFTER UPDATE ON `shopping_terms` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_terms_delete` AFTER DELETE ON `shopping_terms` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_variants_insert` AFTER INSERT ON `shopping_variants` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_variants_update` AFTER UPDATE ON `shopping_variants` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
CREATE TRIGGER `mcp_revision_shopping_variants_delete` AFTER DELETE ON `shopping_variants` BEGIN UPDATE mcp_installation SET business_revision=business_revision+1 WHERE id=1; END;--> statement-breakpoint
