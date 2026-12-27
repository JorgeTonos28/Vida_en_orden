// Fixed server-owned schema; never selected by model-supplied SQL.
export const BUSINESS_TABLES = [
  {
    "name": "audit_log",
    "columns": [
      "id",
      "owner_id",
      "entity_type",
      "entity_id",
      "action",
      "metadata",
      "occurred_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "calendar_events",
    "columns": [
      "id",
      "owner_id",
      "title",
      "description",
      "location",
      "start_date",
      "end_date",
      "start_time",
      "end_time",
      "all_day",
      "timezone",
      "status",
      "recurrence",
      "recurrence_until",
      "area_id",
      "project_id",
      "linked_task_id",
      "notes",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_accounts",
    "columns": [
      "id",
      "owner_id",
      "name",
      "type",
      "currency",
      "opening_balance_minor",
      "opening_balance_date",
      "archived",
      "created_at",
      "updated_at",
      "bank_name",
      "bank_id",
      "holder_name",
      "holder_identification",
      "account_number",
      "account_type",
      "safety_buffer_minor"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_banks",
    "columns": ["id", "owner_id", "display_name", "normalized", "active", "transfer_fees_json", "created_at", "updated_at"],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_budgets",
    "columns": [
      "id",
      "owner_id",
      "month",
      "category_id",
      "assigned_minor",
      "created_at",
      "updated_at",
      "concept",
      "allocation_type",
      "concept_id",
      "source_task_id",
      "space_id",
      "allocation_detail"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_categories",
    "columns": [
      "id",
      "owner_id",
      "name",
      "kind",
      "color",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_concept_categories",
    "columns": ["id", "owner_id", "concept_id", "category_id", "active", "created_at", "updated_at"],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_concepts",
    "columns": [
      "id",
      "owner_id",
      "concept",
      "normalized",
      "created_at",
      "updated_at",
      "active"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_goal_entries",
    "columns": [
      "id",
      "owner_id",
      "goal_id",
      "amount_minor",
      "occurred_on",
      "note",
      "created_at",
      "concept",
      "voided_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_goals",
    "columns": [
      "id",
      "owner_id",
      "title",
      "target_minor",
      "reserved_minor",
      "target_date",
      "priority",
      "account_id",
      "linked_task_id",
      "linked_project_id",
      "status",
      "created_at",
      "updated_at",
      "category_id",
      "covered_by_budget",
      "used_minor",
      "space_id"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_obligation_occurrences",
    "columns": [
      "id",
      "owner_id",
      "obligation_id",
      "due_date",
      "expected_minor",
      "paid_minor",
      "status",
      "transaction_id",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_obligations",
    "columns": [
      "id",
      "owner_id",
      "title",
      "kind",
      "expected_amount_minor",
      "reserved_minor",
      "account_id",
      "category_id",
      "concept_id",
      "budget_coverage_scope",
      "frequency",
      "next_due_date",
      "active",
      "created_at",
      "updated_at",
      "covered_by_budget",
      "reserve_month",
      "concept",
      "income_payment_mode",
      "expense_payment_mode",
      "stopped_from_month",
      "income_reliable",
      "space_id"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_settings",
    "columns": [
      "owner_id",
      "currency",
      "timezone",
      "safety_buffer_minor",
      "updated_at",
      "transfer_same_bank_fee_minor",
      "transfer_ach_fee_minor",
      "transfer_lbtr_fee_minor",
      "transfer_bank_fees_json",
      "transfer_same_bank_rate_bps",
      "transfer_ach_rate_bps",
      "transfer_lbtr_surcharge_minor",
      "recharge_tax_rate_bps"
    ],
    "primaryKey": "owner_id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_space_accounts",
    "columns": ["id", "owner_id", "space_id", "account_id", "created_at"],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_space_preferences",
    "columns": ["owner_id", "default_space_id", "selected_space_id", "updated_at"],
    "primaryKey": "owner_id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_spaces",
    "columns": ["id", "owner_id", "name", "safety_buffer_minor", "active", "created_at", "updated_at"],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_fund_flows",
    "columns": ["id", "owner_id", "kind", "currency", "space_id", "created_at", "updated_at"],
    "primaryKey": "id", "scopeColumn": "owner_id", "shared": false
  },
  {
    "name": "finance_fund_flow_links",
    "columns": ["id", "owner_id", "flow_id", "transaction_id", "role", "created_at"],
    "primaryKey": "id", "scopeColumn": "owner_id", "shared": false
  },
  {
    "name": "finance_transactions",
    "columns": [
      "id",
      "owner_id",
      "type",
      "account_id",
      "destination_account_id",
      "amount_minor",
      "occurred_on",
      "status",
      "category_id",
      "task_id",
      "project_id",
      "description",
      "voided_at",
      "created_at",
      "updated_at",
      "obligation_occurrence_id",
      "reservation_consumed_minor",
      "reservation_month",
      "transfer_mode",
      "fee_minor",
      "payment_method",
      "counterparty_bank",
      "fee_category_id",
      "goal_id",
      "goal_reservation_consumed_minor",
      "recharge_tax_minor",
      "concept_id",
      "detail",
      "concept_review_status",
      "distribution_revision",
      "source_account_name_snapshot",
      "source_bank_name_snapshot",
      "source_bank_id_snapshot",
      "destination_account_name_snapshot",
      "destination_bank_name_snapshot",
      "destination_bank_id_snapshot",
      "transfer_fee_rate_bps_snapshot",
      "transfer_fee_surcharge_minor_snapshot",
      "obligation_coverage_snapshot"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "finance_transaction_distributions",
    "columns": [
      "id",
      "owner_id",
      "transaction_id",
      "category_id",
      "concept_id",
      "amount_minor",
      "detail",
      "position",
      "task_id",
      "project_id",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "home_areas",
    "columns": [
      "id",
      "scope_id",
      "name",
      "color",
      "order_index",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "scope_id",
    "shared": true
  },
  {
    "name": "home_movements",
    "columns": [
      "id",
      "user_id",
      "task_id",
      "amount",
      "description",
      "date",
      "created_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "user_id",
    "shared": true
  },
  {
    "name": "home_notes",
    "columns": [
      "id",
      "user_id",
      "task_id",
      "text",
      "author",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "user_id",
    "shared": true
  },
  {
    "name": "home_projects",
    "columns": [
      "id",
      "scope_id",
      "area_id",
      "name",
      "description",
      "status",
      "start_date",
      "target_date",
      "budget_minor",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "scope_id",
    "shared": true
  },
  {
    "name": "home_tasks",
    "columns": [
      "id",
      "user_id",
      "parent_id",
      "title",
      "description",
      "priority",
      "effort",
      "owner",
      "due_date",
      "created_at",
      "updated_at",
      "completed_at",
      "done",
      "archived",
      "estimate",
      "actual",
      "tags",
      "dependencies",
      "risk",
      "order_index",
      "start_date",
      "scheduled_date",
      "area_id",
      "project_id",
      "scheduled_start_time",
      "scheduled_end_time",
      "estimated_expense_minor",
      "expense_category_id",
      "expense_concept_id",
      "expense_adjustment_pending",
      "finance_space_id"
    ],
    "primaryKey": "id",
    "scopeColumn": "user_id",
    "shared": true
  },
  {
    "name": "finance_task_budget_allocations",
    "columns": ["id", "owner_id", "task_id", "budget_id", "amount_minor", "created_at", "updated_at"],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "home_workspaces",
    "columns": [
      "user_id",
      "budget_limit",
      "sort_mode",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "user_id",
    "scopeColumn": "user_id",
    "shared": true
  },

  {
    "name": "shopping_products",
    "columns": [
      "id",
      "owner_id",
      "name",
      "normalized",
      "category_id",
      "notes",
      "active",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_brands",
    "columns": [
      "id",
      "owner_id",
      "name",
      "normalized",
      "notes",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_variants",
    "columns": [
      "id",
      "owner_id",
      "product_id",
      "brand_id",
      "name",
      "recipient",
      "attributes_json",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_presentations",
    "columns": [
      "id",
      "owner_id",
      "variant_id",
      "name",
      "content_quantity",
      "content_unit",
      "units_per_package",
      "barcode",
      "normalized",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_terms",
    "columns": [
      "id",
      "owner_id",
      "kind",
      "term",
      "normalized",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_term_links",
    "columns": [
      "id",
      "owner_id",
      "term_id",
      "entity_type",
      "entity_id",
      "created_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_categories",
    "columns": [
      "id",
      "owner_id",
      "name",
      "normalized",
      "active",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_establishments",
    "columns": [
      "id",
      "owner_id",
      "name",
      "kind",
      "normalized",
      "active",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_branches",
    "columns": [
      "id",
      "owner_id",
      "establishment_code",
      "name",
      "address",
      "opening_hours_json",
      "special_hours_json",
      "notes",
      "confirmation_status",
      "source",
      "active",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_tax_rules",
    "columns": [
      "id",
      "owner_id",
      "target_type",
      "target_id",
      "treatment",
      "rate_bps",
      "confirmed",
      "effective_from",
      "effective_to",
      "source",
      "notes",
      "created_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_price_observations",
    "columns": [
      "id",
      "owner_id",
      "presentation_id",
      "establishment_code",
      "branch_id",
      "observed_at",
      "shelf_price_minor",
      "currency",
      "tax_treatment",
      "tax_rate_bps",
      "tax_minor",
      "discount_minor",
      "total_minor",
      "promotion",
      "conditions",
      "source",
      "status",
      "valid_until",
      "created_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_lists",
    "columns": [
      "id",
      "owner_id",
      "name",
      "status",
      "is_template",
      "planned_for",
      "last_used_at",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_list_items",
    "columns": [
      "id",
      "owner_id",
      "list_id",
      "product_id",
      "variant_id",
      "presentation_id",
      "requested_name",
      "planned_quantity",
      "unit",
      "establishment_code",
      "branch_id",
      "status",
      "note",
      "order_index",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_sessions",
    "columns": [
      "id",
      "owner_id",
      "list_id",
      "status",
      "establishment_code",
      "branch_id",
      "started_at",
      "completed_at",
      "notes",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_aisles",
    "columns": [
      "id",
      "owner_id",
      "branch_id",
      "name",
      "order_index",
      "notes",
      "active",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_locations",
    "columns": [
      "id",
      "owner_id",
      "entity_type",
      "entity_id",
      "branch_id",
      "aisle_id",
      "notes",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_session_items",
    "columns": [
      "id",
      "owner_id",
      "session_id",
      "list_item_id",
      "product_id",
      "variant_id",
      "presentation_id",
      "requested_name",
      "observed_text",
      "product_snapshot",
      "brand_snapshot",
      "variant_snapshot",
      "recipient_snapshot",
      "presentation_snapshot",
      "planned_quantity",
      "purchased_quantity",
      "unit",
      "status",
      "establishment_code",
      "branch_id",
      "aisle_id",
      "shelf_price_minor",
      "currency",
      "tax_treatment",
      "tax_rate_bps",
      "tax_minor",
      "discount_minor",
      "total_estimate_minor",
      "actual_subtotal_minor",
      "actual_discount_minor",
      "actual_tax_minor",
      "actual_total_minor",
      "note",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_receipts",
    "columns": [
      "id",
      "owner_id",
      "session_id",
      "establishment_code",
      "branch_id",
      "invoice_id",
      "fingerprint",
      "fingerprint_strength",
      "status",
      "occurred_on",
      "currency",
      "subtotal_minor",
      "discount_minor",
      "tax_minor",
      "total_minor",
      "paid_total_minor",
      "source_name",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_receipt_lines",
    "columns": [
      "id",
      "owner_id",
      "receipt_id",
      "session_item_id",
      "line_number",
      "source_text",
      "candidate_product_ids_json",
      "confidence",
      "matched_product_id",
      "matched_variant_id",
      "matched_presentation_id",
      "resolution",
      "quantity",
      "unit_price_minor",
      "subtotal_minor",
      "discount_minor",
      "tax_minor",
      "total_minor",
      "created_at",
      "updated_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_finance_links",
    "columns": [
      "id",
      "owner_id",
      "receipt_id",
      "transaction_id",
      "amount_minor",
      "created_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  },
  {
    "name": "shopping_import_batches",
    "columns": [
      "id",
      "owner_id",
      "source_key",
      "input_hash",
      "added_count",
      "matched_count",
      "duplicate_count",
      "created_at"
    ],
    "primaryKey": "id",
    "scopeColumn": "owner_id",
    "shared": false
  }
] as const;
export type BusinessTable = (typeof BUSINESS_TABLES)[number];
export type BusinessTableName = BusinessTable["name"];
