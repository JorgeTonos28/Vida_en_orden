import { check, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const homeWorkspaces = sqliteTable("home_workspaces", {
  userId: text("user_id").primaryKey(),
  budgetLimit: text("budget_limit"),
  sortMode: text("sort_mode").notNull().default("manual"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const homeUserPreferences = sqliteTable("home_user_preferences", {
  userId: text("user_id").primaryKey(),
  taskOrganizationJson: text("task_organization_json").notNull().default("{}"),
  updatedAt: text("updated_at").notNull(),
});

export const homeTasks = sqliteTable("home_tasks", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  parentId: text("parent_id"),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  priority: text("priority").notNull().default("P"),
  effort: text("effort").notNull().default("media"),
  owner: text("owner").notNull().default(""),
  areaId: text("area_id"),
  projectId: text("project_id"),
  startDate: text("start_date").notNull().default(""),
  scheduledDate: text("scheduled_date").notNull().default(""),
  scheduledStartTime: text("scheduled_start_time").notNull().default(""),
  scheduledEndTime: text("scheduled_end_time").notNull().default(""),
  estimatedExpenseMinor: integer("estimated_expense_minor"),
  expenseCategoryId: text("expense_category_id"),
  expenseConceptId: text("expense_concept_id"),
  financeSpaceId: text("finance_space_id"),
  expenseAdjustmentPending: integer("expense_adjustment_pending").notNull().default(0),
  dueDate: text("due_date").notNull().default(""),
  createdAt: text("created_at"),
  updatedAt: text("updated_at").notNull(),
  completedAt: text("completed_at"),
  done: integer("done").notNull().default(0),
  archived: integer("archived").notNull().default(0),
  estimate: text("estimate"),
  actual: text("actual"),
  tags: text("tags").notNull().default("[]"),
  dependencies: text("dependencies").notNull().default("[]"),
  risk: text("risk").notNull().default(""),
  orderIndex: integer("order_index").notNull().default(0),
});

export const homeNotes = sqliteTable("home_notes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  taskId: text("task_id").notNull(),
  text: text("text").notNull(),
  author: text("author").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const homeMovements = sqliteTable("home_movements", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  taskId: text("task_id").notNull(),
  amount: text("amount").notNull(),
  description: text("description").notNull().default(""),
  date: text("date").notNull(),
  createdAt: text("created_at").notNull(),
});

export const homeAreas = sqliteTable("home_areas", {
  id: text("id").primaryKey(),
  scopeId: text("scope_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull().default("#2463eb"),
  orderIndex: integer("order_index").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const homeProjects = sqliteTable("home_projects", {
  id: text("id").primaryKey(),
  scopeId: text("scope_id").notNull(),
  areaId: text("area_id"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  status: text("status").notNull().default("active"),
  startDate: text("start_date").notNull().default(""),
  targetDate: text("target_date").notNull().default(""),
  budgetMinor: integer("budget_minor"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const calendarEvents = sqliteTable("calendar_events", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  location: text("location").notNull().default(""),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  startTime: text("start_time").notNull().default(""),
  endTime: text("end_time").notNull().default(""),
  allDay: integer("all_day").notNull().default(1),
  timezone: text("timezone").notNull().default("America/Santo_Domingo"),
  status: text("status").notNull().default("scheduled"),
  recurrence: text("recurrence").notNull().default("none"),
  recurrenceUntil: text("recurrence_until").notNull().default(""),
  areaId: text("area_id"),
  projectId: text("project_id"),
  linkedTaskId: text("linked_task_id"),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const financeAccounts = sqliteTable("finance_accounts", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), name: text("name").notNull(),
  type: text("type").notNull(), bankName: text("bank_name").notNull().default(""), currency: text("currency").notNull().default("DOP"),
  bankId: text("bank_id"), holderName: text("holder_name").notNull().default(""), holderIdentification: text("holder_identification").notNull().default(""),
  accountNumber: text("account_number").notNull().default(""), accountType: text("account_type").notNull().default(""),
  safetyBufferMinor: integer("safety_buffer_minor"),
  openingBalanceMinor: integer("opening_balance_minor").notNull().default(0),
  openingBalanceDate: text("opening_balance_date").notNull(), archived: integer("archived").notNull().default(0),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeCategories = sqliteTable("finance_categories", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), name: text("name").notNull(),
  kind: text("kind").notNull().default("expense"), color: text("color").notNull().default("#2463eb"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeBanks = sqliteTable("finance_banks", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), displayName: text("display_name").notNull(),
  normalized: text("normalized").notNull(), active: integer("active").notNull().default(1),
  transferFeesJson: text("transfer_fees_json").notNull().default("{}"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("finance_banks_owner_normalized_unique").on(table.ownerId, table.normalized),
  uniqueIndex("finance_banks_owner_id_unique").on(table.ownerId, table.id),
  index("finance_banks_owner_active_idx").on(table.ownerId, table.active, table.displayName),
  check("finance_banks_active_check", sql`${table.active} IN (0,1)`),
]);

export const financeSpaces = sqliteTable("finance_spaces", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), name: text("name").notNull(),
  safetyBufferMinor: integer("safety_buffer_minor"), active: integer("active").notNull().default(1),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("finance_spaces_owner_name_unique").on(table.ownerId, table.name),
  uniqueIndex("finance_spaces_owner_id_unique").on(table.ownerId, table.id),
  index("finance_spaces_owner_active_idx").on(table.ownerId, table.active, table.name),
  check("finance_spaces_active_check", sql`${table.active} IN (0,1)`),
  check("finance_spaces_buffer_check", sql`${table.safetyBufferMinor} IS NULL OR ${table.safetyBufferMinor} >= 0`),
]);

export const financeSpaceAccounts = sqliteTable("finance_space_accounts", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), spaceId: text("space_id").notNull(),
  accountId: text("account_id").notNull(), createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("finance_space_accounts_owner_account_unique").on(table.ownerId, table.accountId),
  uniqueIndex("finance_space_accounts_owner_space_account_unique").on(table.ownerId, table.spaceId, table.accountId),
  index("finance_space_accounts_owner_space_idx").on(table.ownerId, table.spaceId),
]);

export const financeSpacePreferences = sqliteTable("finance_space_preferences", {
  ownerId: text("owner_id").primaryKey(), defaultSpaceId: text("default_space_id"), selectedSpaceId: text("selected_space_id"), updatedAt: text("updated_at").notNull(),
});

export const financeConcepts = sqliteTable("finance_concepts", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), concept: text("concept").notNull(),
  normalized: text("normalized").notNull(), active: integer("active").notNull().default(1),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeConceptCategories = sqliteTable("finance_concept_categories", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), conceptId: text("concept_id").notNull(),
  categoryId: text("category_id").notNull(), active: integer("active").notNull().default(1),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("finance_concept_categories_owner_concept_category_unique").on(table.ownerId, table.conceptId, table.categoryId),
  index("finance_concept_categories_owner_category_active_idx").on(table.ownerId, table.categoryId, table.active),
  index("finance_concept_categories_owner_concept_idx").on(table.ownerId, table.conceptId),
  check("finance_concept_categories_active_check", sql`${table.active} IN (0, 1)`),
]);

export const financeTransactions = sqliteTable("finance_transactions", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), type: text("type").notNull(),
  accountId: text("account_id").notNull(), destinationAccountId: text("destination_account_id"),
  amountMinor: integer("amount_minor").notNull(), occurredOn: text("occurred_on").notNull(),
  transferMode: text("transfer_mode"), feeMinor: integer("fee_minor").notNull().default(0),
  sourceAccountNameSnapshot: text("source_account_name_snapshot"), sourceBankNameSnapshot: text("source_bank_name_snapshot"), sourceBankIdSnapshot: text("source_bank_id_snapshot"),
  destinationAccountNameSnapshot: text("destination_account_name_snapshot"), destinationBankNameSnapshot: text("destination_bank_name_snapshot"), destinationBankIdSnapshot: text("destination_bank_id_snapshot"),
  transferFeeRateBpsSnapshot: integer("transfer_fee_rate_bps_snapshot"), transferFeeSurchargeMinorSnapshot: integer("transfer_fee_surcharge_minor_snapshot"),
  rechargeTaxMinor: integer("recharge_tax_minor").notNull().default(0),
  paymentMethod: text("payment_method").notNull().default("standard"), counterpartyBank: text("counterparty_bank").notNull().default(""),
  feeCategoryId: text("fee_category_id"), goalId: text("goal_id"),
  goalReservationConsumedMinor: integer("goal_reservation_consumed_minor").notNull().default(0),
  status: text("status").notNull().default("confirmed"), categoryId: text("category_id"), conceptId: text("concept_id"),
  detail: text("detail").notNull().default(""), conceptReviewStatus: text("concept_review_status").notNull().default("pending"),
  distributionRevision: text("distribution_revision").notNull().default(""),
  taskId: text("task_id"), projectId: text("project_id"), description: text("description").notNull().default(""),
  obligationOccurrenceId: text("obligation_occurrence_id"),
  obligationCoverageSnapshot: text("obligation_coverage_snapshot"),
  reservationConsumedMinor: integer("reservation_consumed_minor").notNull().default(0),
  reservationMonth: text("reservation_month").notNull().default(""),
  voidedAt: text("voided_at"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

// Explicit principal links only. Bank transactions remain the source of balances.
export const financeFundFlows = sqliteTable("finance_fund_flows", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  kind: text("kind").notNull(), currency: text("currency").notNull(),
  spaceId: text("space_id").notNull().references(() => financeSpaces.id),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (table) => [
  index("finance_fund_flows_owner_space_idx").on(table.ownerId, table.spaceId),
  check("finance_fund_flows_kind_check", sql`${table.kind} IN ('own_transit','third_party')`),
]);

export const financeFundFlowLinks = sqliteTable("finance_fund_flow_links", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  flowId: text("flow_id").notNull().references(() => financeFundFlows.id),
  transactionId: text("transaction_id").notNull().references(() => financeTransactions.id),
  role: text("role").notNull(), createdAt: text("created_at").notNull(),
}, (table) => [
  uniqueIndex("finance_fund_flow_links_owner_transaction_unique").on(table.ownerId, table.transactionId),
  index("finance_fund_flow_links_owner_flow_idx").on(table.ownerId, table.flowId),
  check("finance_fund_flow_links_role_check", sql`${table.role} IN ('origin','settlement')`),
]);

export const financeTransactionDistributions = sqliteTable("finance_transaction_distributions", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), transactionId: text("transaction_id").notNull().references(() => financeTransactions.id),
  categoryId: text("category_id").notNull().references(() => financeCategories.id), conceptId: text("concept_id").notNull().references(() => financeConcepts.id),
  amountMinor: integer("amount_minor").notNull(), detail: text("detail").notNull().default(""), position: integer("position").notNull().default(0),
  taskId: text("task_id"), projectId: text("project_id"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("finance_transaction_distributions_owner_id_unique").on(table.ownerId, table.id),
  index("finance_transaction_distributions_owner_transaction_position_idx").on(table.ownerId, table.transactionId, table.position),
  index("finance_transaction_distributions_owner_category_concept_idx").on(table.ownerId, table.categoryId, table.conceptId),
  check("finance_transaction_distributions_amount_positive_check", sql`${table.amountMinor} > 0`),
]);

export const financeBudgets = sqliteTable("finance_budgets", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), month: text("month").notNull(),
  categoryId: text("category_id").notNull(), assignedMinor: integer("assigned_minor").notNull().default(0),
  spaceId: text("space_id"),
  concept: text("concept").notNull().default("Asignación base"), allocationDetail: text("allocation_detail").notNull().default(""), conceptId: text("concept_id"), sourceTaskId: text("source_task_id"),
  allocationType: text("allocation_type").notNull().default("base"),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeTaskBudgetAllocations = sqliteTable("finance_task_budget_allocations", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), taskId: text("task_id").notNull(),
  budgetId: text("budget_id").notNull(), amountMinor: integer("amount_minor").notNull(),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
}, (table) => [
  uniqueIndex("finance_task_budget_allocations_owner_task_budget_unique").on(table.ownerId, table.taskId, table.budgetId),
  index("finance_task_budget_allocations_owner_task_idx").on(table.ownerId, table.taskId),
  index("finance_task_budget_allocations_owner_budget_idx").on(table.ownerId, table.budgetId),
  check("finance_task_budget_allocations_amount_nonnegative_check", sql`${table.amountMinor} >= 0`),
]);

export const financeObligations = sqliteTable("finance_obligations", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), title: text("title").notNull(), concept: text("concept").notNull().default(""),
  kind: text("kind").notNull(), expectedAmountMinor: integer("expected_amount_minor").notNull(),
  reservedMinor: integer("reserved_minor").notNull().default(0), accountId: text("account_id"),
  categoryId: text("category_id"), conceptId: text("concept_id"), budgetCoverageScope: text("budget_coverage_scope"), spaceId: text("space_id"), frequency: text("frequency").notNull().default("monthly"),
  coveredByBudget: integer("covered_by_budget").notNull().default(1),
  reserveMonth: text("reserve_month").notNull().default(""),
  incomePaymentMode: text("income_payment_mode").notNull().default("fixed"),
  expensePaymentMode: text("expense_payment_mode").notNull().default("fixed"),
  incomeReliable: integer("income_reliable", { mode: "boolean" }),
  stoppedFromMonth: text("stopped_from_month"),
  nextDueDate: text("next_due_date").notNull(), active: integer("active").notNull().default(1),
  createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeObligationOccurrences = sqliteTable("finance_obligation_occurrences", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), obligationId: text("obligation_id").notNull(),
  dueDate: text("due_date").notNull(), expectedMinor: integer("expected_minor").notNull(),
  paidMinor: integer("paid_minor").notNull().default(0), status: text("status").notNull().default("pending"),
  transactionId: text("transaction_id"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeGoals = sqliteTable("finance_goals", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), title: text("title").notNull(),
  targetMinor: integer("target_minor").notNull(), reservedMinor: integer("reserved_minor").notNull().default(0),
  usedMinor: integer("used_minor").notNull().default(0),
  targetDate: text("target_date").notNull().default(""), priority: text("priority").notNull().default("media"),
  accountId: text("account_id"), categoryId: text("category_id"), spaceId: text("space_id"), coveredByBudget: integer("covered_by_budget").notNull().default(1),
  linkedTaskId: text("linked_task_id"), linkedProjectId: text("linked_project_id"),
  status: text("status").notNull().default("active"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
});

export const financeGoalEntries = sqliteTable("finance_goal_entries", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), goalId: text("goal_id").notNull(),
  amountMinor: integer("amount_minor").notNull(), occurredOn: text("occurred_on").notNull(),
  concept: text("concept").notNull().default(""), note: text("note").notNull().default(""),
  voidedAt: text("voided_at"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull().default(""),
});

export const financeSettings = sqliteTable("finance_settings", {
  ownerId: text("owner_id").primaryKey(), currency: text("currency").notNull().default("DOP"),
  timezone: text("timezone").notNull().default("America/Santo_Domingo"),
  safetyBufferMinor: integer("safety_buffer_minor").notNull().default(0),
  transferSameBankRateBps: integer("transfer_same_bank_rate_bps").notNull().default(0),
  transferAchRateBps: integer("transfer_ach_rate_bps").notNull().default(0),
  transferLbtrSurchargeMinor: integer("transfer_lbtr_surcharge_minor").notNull().default(0),
  transferSameBankFeeMinor: integer("transfer_same_bank_fee_minor").notNull().default(0),
  transferAchFeeMinor: integer("transfer_ach_fee_minor").notNull().default(0),
  transferLbtrFeeMinor: integer("transfer_lbtr_fee_minor").notNull().default(0),
  transferBankFeesJson: text("transfer_bank_fees_json").notNull().default("{}"),
  rechargeTaxRateBps: integer("recharge_tax_rate_bps").notNull().default(20),
  updatedAt: text("updated_at").notNull(),
});

// Shopping catalog and purchase records. Historical purchase rows keep display snapshots so later catalog edits do not rewrite history.
export const shoppingProducts = sqliteTable("shopping_products", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), name:text("name").notNull(), normalized:text("normalized").notNull(),
  categoryId:text("category_id"), notes:text("notes").notNull().default(""), active:integer("active").notNull().default(1),
  createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[
  uniqueIndex("shopping_products_owner_normalized_unique").on(table.ownerId,table.normalized),
  uniqueIndex("shopping_products_owner_id_unique").on(table.ownerId,table.id),
  index("shopping_products_owner_category_idx").on(table.ownerId,table.categoryId,table.active),
  check("shopping_products_active_check",sql`${table.active} IN (0,1)`),
]);
export const shoppingBrands = sqliteTable("shopping_brands", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), name:text("name").notNull(), normalized:text("normalized").notNull(),
  notes:text("notes").notNull().default(""), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_brands_owner_normalized_unique").on(table.ownerId,table.normalized),uniqueIndex("shopping_brands_owner_id_unique").on(table.ownerId,table.id)]);
export const shoppingVariants = sqliteTable("shopping_variants", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), productId:text("product_id").notNull().references(()=>shoppingProducts.id), brandId:text("brand_id").references(()=>shoppingBrands.id),
  name:text("name"), recipient:text("recipient"), attributesJson:text("attributes_json").notNull().default("{}"),
  createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_variants_owner_id_unique").on(table.ownerId,table.id),index("shopping_variants_owner_product_idx").on(table.ownerId,table.productId),index("shopping_variants_owner_brand_idx").on(table.ownerId,table.brandId)]);
export const shoppingPresentations = sqliteTable("shopping_presentations", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), variantId:text("variant_id").notNull().references(()=>shoppingVariants.id),
  name:text("name"), contentQuantity:real("content_quantity"), contentUnit:text("content_unit"), unitsPerPackage:real("units_per_package"), barcode:text("barcode"),
  normalized:text("normalized").notNull(), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_presentations_owner_variant_normalized_unique").on(table.ownerId,table.variantId,table.normalized),uniqueIndex("shopping_presentations_owner_id_unique").on(table.ownerId,table.id),index("shopping_presentations_owner_variant_idx").on(table.ownerId,table.variantId)]);

// App and Finance privacy locks are deliberately separate from MCP write approvals.
// Sessions contain only hashed opaque tokens; registered public keys are never write grants.
export const privacySettings = sqliteTable("privacy_settings", {
  ownerId: text("owner_id").primaryKey(),
  appLockEnabled: integer("app_lock_enabled").notNull().default(0),
  financeLockEnabled: integer("finance_lock_enabled").notNull().default(0),
  appIdleMinutes: integer("app_idle_minutes").notNull().default(5),
  financeIdleMinutes: integer("finance_idle_minutes").notNull().default(5),
  appLockOnBackground: integer("app_lock_on_background").notNull().default(0),
  financeLockOnBackground: integer("finance_lock_on_background").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
}, table => [
  check("privacy_settings_app_enabled_check", sql`${table.appLockEnabled} IN (0,1)`),
  check("privacy_settings_finance_enabled_check", sql`${table.financeLockEnabled} IN (0,1)`),
  check("privacy_settings_app_timeout_check", sql`${table.appIdleMinutes} BETWEEN 1 AND 60`),
  check("privacy_settings_finance_timeout_check", sql`${table.financeIdleMinutes} BETWEEN 1 AND 60`),
  check("privacy_settings_app_background_check", sql`${table.appLockOnBackground} IN (0,1)`),
  check("privacy_settings_finance_background_check", sql`${table.financeLockOnBackground} IN (0,1)`),
]);

export const privacyDevices = sqliteTable("privacy_devices", {
  deviceHash: text("device_hash").primaryKey(),
  ownerId: text("owner_id").notNull(),
  appLocked: integer("app_locked").notNull().default(1),
  financeLocked: integer("finance_locked").notNull().default(1),
  createdAt: integer("created_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
}, table => [
  index("privacy_devices_owner_idx").on(table.ownerId, table.lastSeenAt),
  check("privacy_devices_app_locked_check", sql`${table.appLocked} IN (0,1)`),
  check("privacy_devices_finance_locked_check", sql`${table.financeLocked} IN (0,1)`),
]);

export const privacyChallenges = sqliteTable("privacy_challenges", {
  challenge: text("challenge").primaryKey(),
  ownerId: text("owner_id").notNull(),
  deviceHash: text("device_hash").notNull(),
  purpose: text("purpose").notNull(),
  origin: text("origin").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  used: integer("used").notNull().default(0),
}, table => [
  index("privacy_challenges_owner_expiry_idx").on(table.ownerId, table.expiresAt),
  check("privacy_challenges_purpose_check", sql`${table.purpose} IN ('unlock_app','unlock_finance','settings','authenticator_add','authenticator_revoke')`),
  check("privacy_challenges_used_check", sql`${table.used} IN (0,1)`),
  check("privacy_challenges_expiry_check", sql`${table.expiresAt} = ${table.createdAt} + 120000`),
]);

export const privacySessions = sqliteTable("privacy_sessions", {
  sessionHash: text("session_hash").primaryKey(),
  challenge: text("challenge").notNull().unique(),
  ownerId: text("owner_id").notNull(),
  deviceHash: text("device_hash").notNull(),
  level: text("level").notNull(),
  parentSessionHash: text("parent_session_hash"),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
  lastActivityAt: integer("last_activity_at").notNull(),
  revokedAt: integer("revoked_at"),
}, table => [
  index("privacy_sessions_owner_device_level_idx").on(table.ownerId, table.deviceHash, table.level, table.expiresAt),
  check("privacy_sessions_level_check", sql`${table.level} IN ('app','finance')`),
  check("privacy_sessions_expiry_check", sql`${table.expiresAt} = ${table.createdAt} + 28800000`),
]);

export const privacyAuthenticators = sqliteTable("privacy_authenticators", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  credentialId: text("credential_id").notNull(),
  publicKey: text("public_key").notNull(),
  signCount: integer("sign_count").notNull().default(0),
  nickname: text("nickname").notNull(),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
  revokedAt: integer("revoked_at"),
}, table => [
  uniqueIndex("privacy_authenticators_owner_credential_unique").on(table.ownerId, table.credentialId),
  index("privacy_authenticators_owner_active_idx").on(table.ownerId, table.revokedAt),
]);
export const privacyRecoveryCodes = sqliteTable("privacy_recovery_codes", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  codeHash: text("code_hash").notNull(),
  createdAt: integer("created_at").notNull(),
  usedAt: integer("used_at"),
}, table => [
  uniqueIndex("privacy_recovery_codes_owner_hash_unique").on(table.ownerId, table.codeHash),
  index("privacy_recovery_codes_owner_used_idx").on(table.ownerId, table.usedAt),
]);
export const privacyRecoveryGenerations = sqliteTable("privacy_recovery_generations", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  challenge: text("challenge").notNull(),
  generatedAt: integer("generated_at").notNull(),
}, table => [
  uniqueIndex("privacy_recovery_generations_challenge_unique").on(table.challenge),
  index("privacy_recovery_generations_owner_idx").on(table.ownerId, table.generatedAt),
]);
export const shoppingTerms = sqliteTable("shopping_terms", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), kind:text("kind").notNull(), term:text("term").notNull(), normalized:text("normalized").notNull(),
  createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_terms_owner_kind_normalized_unique").on(table.ownerId,table.kind,table.normalized),uniqueIndex("shopping_terms_owner_id_unique").on(table.ownerId,table.id),check("shopping_terms_kind_check",sql`${table.kind} IN ('tag','alias','preference')`)]);
export const shoppingTermLinks = sqliteTable("shopping_term_links", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), termId:text("term_id").notNull().references(()=>shoppingTerms.id), entityType:text("entity_type").notNull(), entityId:text("entity_id").notNull(), createdAt:text("created_at").notNull(),
},table=>[uniqueIndex("shopping_term_links_unique").on(table.ownerId,table.termId,table.entityType,table.entityId),uniqueIndex("shopping_term_links_owner_id_unique").on(table.ownerId,table.id),index("shopping_term_links_entity_idx").on(table.ownerId,table.entityType,table.entityId)]);
export const shoppingCategories = sqliteTable("shopping_categories", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), name:text("name").notNull(), normalized:text("normalized").notNull(), active:integer("active").notNull().default(1), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_categories_owner_normalized_unique").on(table.ownerId,table.normalized),uniqueIndex("shopping_categories_owner_id_unique").on(table.ownerId,table.id),check("shopping_categories_active_check",sql`${table.active} IN (0,1)`)]);
export const shoppingEstablishments = sqliteTable("shopping_establishments", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), name:text("name").notNull(), kind:text("kind").notNull(), normalized:text("normalized").notNull(), active:integer("active").notNull().default(1), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_establishments_owner_normalized_unique").on(table.ownerId,table.normalized),uniqueIndex("shopping_establishments_owner_id_unique").on(table.ownerId,table.id),check("shopping_establishments_active_check",sql`${table.active} IN (0,1)`)]);
export const shoppingBranches = sqliteTable("shopping_branches", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), establishmentCode:text("establishment_code").notNull(), name:text("name").notNull(), address:text("address"),
  openingHoursJson:text("opening_hours_json"), specialHoursJson:text("special_hours_json"), notes:text("notes").notNull().default(""), confirmationStatus:text("confirmation_status").notNull().default("unconfirmed"), source:text("source"), active:integer("active").notNull().default(1), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_branches_owner_establishment_name_unique").on(table.ownerId,table.establishmentCode,table.name),uniqueIndex("shopping_branches_owner_id_unique").on(table.ownerId,table.id),index("shopping_branches_owner_establishment_idx").on(table.ownerId,table.establishmentCode,table.active)]);
export const shoppingTaxRules = sqliteTable("shopping_tax_rules", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), targetType:text("target_type").notNull(), targetId:text("target_id").notNull(), treatment:text("treatment").notNull(), rateBps:integer("rate_bps"), confirmed:integer("confirmed").notNull().default(0), effectiveFrom:text("effective_from").notNull(), effectiveTo:text("effective_to"), source:text("source"), notes:text("notes").notNull().default(""), createdAt:text("created_at").notNull(),
},table=>[uniqueIndex("shopping_tax_rules_owner_id_unique").on(table.ownerId,table.id),index("shopping_tax_rules_lookup_idx").on(table.ownerId,table.targetType,table.targetId,table.effectiveFrom)]);
export const shoppingPriceObservations = sqliteTable("shopping_price_observations", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), presentationId:text("presentation_id").notNull().references(()=>shoppingPresentations.id), establishmentCode:text("establishment_code").notNull(), branchId:text("branch_id").references(()=>shoppingBranches.id),
  observedAt:text("observed_at").notNull(), shelfPriceMinor:integer("shelf_price_minor"), currency:text("currency").notNull().default("DOP"), taxTreatment:text("tax_treatment"), taxRateBps:integer("tax_rate_bps"), taxMinor:integer("tax_minor"), discountMinor:integer("discount_minor"), totalMinor:integer("total_minor"), promotion:text("promotion"), conditions:text("conditions"), source:text("source").notNull().default("user_observation"), status:text("status").notNull().default("observed"), validUntil:text("valid_until"), createdAt:text("created_at").notNull(),
},table=>[uniqueIndex("shopping_price_observations_owner_id_unique").on(table.ownerId,table.id),index("shopping_prices_presentation_store_history_idx").on(table.ownerId,table.presentationId,table.establishmentCode,table.branchId,table.observedAt)]);
export const shoppingLists = sqliteTable("shopping_lists", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), name:text("name").notNull(), status:text("status").notNull().default("draft"), isTemplate:integer("is_template").notNull().default(0), plannedFor:text("planned_for"), lastUsedAt:text("last_used_at"), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_lists_owner_id_unique").on(table.ownerId,table.id),index("shopping_lists_owner_status_idx").on(table.ownerId,table.status,table.updatedAt)]);
export const shoppingListItems = sqliteTable("shopping_list_items", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), listId:text("list_id").notNull().references(()=>shoppingLists.id), productId:text("product_id").references(()=>shoppingProducts.id), variantId:text("variant_id").references(()=>shoppingVariants.id), presentationId:text("presentation_id").references(()=>shoppingPresentations.id),
  requestedName:text("requested_name").notNull(), plannedQuantity:real("planned_quantity"), unit:text("unit"), establishmentCode:text("establishment_code"), branchId:text("branch_id").references(()=>shoppingBranches.id), status:text("status").notNull().default("pending"), note:text("note").notNull().default(""), orderIndex:integer("order_index").notNull().default(0), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_list_items_owner_id_unique").on(table.ownerId,table.id),index("shopping_list_items_list_order_idx").on(table.ownerId,table.listId,table.orderIndex),index("shopping_list_items_product_idx").on(table.ownerId,table.productId,table.presentationId)]);
export const shoppingSessions = sqliteTable("shopping_sessions", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), listId:text("list_id").references(()=>shoppingLists.id), status:text("status").notNull().default("active"), establishmentCode:text("establishment_code"), branchId:text("branch_id").references(()=>shoppingBranches.id), startedAt:text("started_at").notNull(), completedAt:text("completed_at"), notes:text("notes").notNull().default(""), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_sessions_owner_id_unique").on(table.ownerId,table.id),index("shopping_sessions_owner_status_idx").on(table.ownerId,table.status,table.startedAt)]);
export const shoppingAisles = sqliteTable("shopping_aisles", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), branchId:text("branch_id").notNull().references(()=>shoppingBranches.id), name:text("name").notNull(), orderIndex:integer("order_index").notNull().default(0), notes:text("notes").notNull().default(""), active:integer("active").notNull().default(1), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_aisles_owner_branch_name_unique").on(table.ownerId,table.branchId,table.name),uniqueIndex("shopping_aisles_owner_id_unique").on(table.ownerId,table.id),index("shopping_aisles_branch_order_idx").on(table.ownerId,table.branchId,table.orderIndex)]);
export const shoppingLocations = sqliteTable("shopping_locations", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), entityType:text("entity_type").notNull(), entityId:text("entity_id").notNull(), branchId:text("branch_id").notNull().references(()=>shoppingBranches.id), aisleId:text("aisle_id").references(()=>shoppingAisles.id), notes:text("notes").notNull().default(""), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_locations_owner_entity_branch_unique").on(table.ownerId,table.entityType,table.entityId,table.branchId),uniqueIndex("shopping_locations_owner_id_unique").on(table.ownerId,table.id),index("shopping_locations_branch_aisle_idx").on(table.ownerId,table.branchId,table.aisleId)]);
export const shoppingSessionItems = sqliteTable("shopping_session_items", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), sessionId:text("session_id").notNull().references(()=>shoppingSessions.id), listItemId:text("list_item_id").references(()=>shoppingListItems.id), productId:text("product_id").references(()=>shoppingProducts.id), variantId:text("variant_id").references(()=>shoppingVariants.id), presentationId:text("presentation_id").references(()=>shoppingPresentations.id),
  requestedName:text("requested_name").notNull(), observedText:text("observed_text"), productSnapshot:text("product_snapshot"), brandSnapshot:text("brand_snapshot"), variantSnapshot:text("variant_snapshot"), recipientSnapshot:text("recipient_snapshot"), presentationSnapshot:text("presentation_snapshot"), plannedQuantity:real("planned_quantity"), purchasedQuantity:real("purchased_quantity"), unit:text("unit"), status:text("status").notNull().default("pending"), establishmentCode:text("establishment_code"), branchId:text("branch_id").references(()=>shoppingBranches.id), aisleId:text("aisle_id").references(()=>shoppingAisles.id),
  shelfPriceMinor:integer("shelf_price_minor"), currency:text("currency").notNull().default("DOP"), taxTreatment:text("tax_treatment"), taxRateBps:integer("tax_rate_bps"), taxMinor:integer("tax_minor"), discountMinor:integer("discount_minor"), totalEstimateMinor:integer("total_estimate_minor"), actualSubtotalMinor:integer("actual_subtotal_minor"), actualDiscountMinor:integer("actual_discount_minor"), actualTaxMinor:integer("actual_tax_minor"), actualTotalMinor:integer("actual_total_minor"), note:text("note").notNull().default(""), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_session_items_owner_id_unique").on(table.ownerId,table.id),index("shopping_session_items_session_idx").on(table.ownerId,table.sessionId,table.status),index("shopping_session_items_list_item_idx").on(table.ownerId,table.listItemId)]);
export const shoppingReceipts = sqliteTable("shopping_receipts", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), sessionId:text("session_id").references(()=>shoppingSessions.id), establishmentCode:text("establishment_code"), branchId:text("branch_id").references(()=>shoppingBranches.id), invoiceId:text("invoice_id"), fingerprint:text("fingerprint").notNull(), fingerprintStrength:text("fingerprint_strength").notNull(), status:text("status").notNull().default("pending"), occurredOn:text("occurred_on"), currency:text("currency").notNull().default("DOP"), subtotalMinor:integer("subtotal_minor"), discountMinor:integer("discount_minor"), taxMinor:integer("tax_minor"), totalMinor:integer("total_minor"), paidTotalMinor:integer("paid_total_minor"), sourceName:text("source_name"), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_receipts_owner_fingerprint_unique").on(table.ownerId,table.fingerprint),uniqueIndex("shopping_receipts_owner_id_unique").on(table.ownerId,table.id),index("shopping_receipts_owner_date_idx").on(table.ownerId,table.occurredOn,table.createdAt)]);
export const shoppingReceiptLines = sqliteTable("shopping_receipt_lines", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), receiptId:text("receipt_id").notNull().references(()=>shoppingReceipts.id), sessionItemId:text("session_item_id").references(()=>shoppingSessionItems.id), lineNumber:integer("line_number").notNull(), sourceText:text("source_text").notNull(), candidateProductIdsJson:text("candidate_product_ids_json").notNull().default("[]"), confidence:text("confidence").notNull().default("none"), matchedProductId:text("matched_product_id").references(()=>shoppingProducts.id), matchedVariantId:text("matched_variant_id").references(()=>shoppingVariants.id), matchedPresentationId:text("matched_presentation_id").references(()=>shoppingPresentations.id), resolution:text("resolution").notNull().default("pending"), quantity:real("quantity"), unitPriceMinor:integer("unit_price_minor"), subtotalMinor:integer("subtotal_minor"), discountMinor:integer("discount_minor"), taxMinor:integer("tax_minor"), totalMinor:integer("total_minor"), createdAt:text("created_at").notNull(), updatedAt:text("updated_at").notNull(),
},table=>[uniqueIndex("shopping_receipt_lines_owner_id_unique").on(table.ownerId,table.id),uniqueIndex("shopping_receipt_lines_receipt_line_unique").on(table.ownerId,table.receiptId,table.lineNumber),index("shopping_receipt_lines_resolution_idx").on(table.ownerId,table.receiptId,table.resolution)]);
export const shoppingFinanceLinks = sqliteTable("shopping_finance_links", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), receiptId:text("receipt_id").notNull().references(()=>shoppingReceipts.id), transactionId:text("transaction_id").notNull().references(()=>financeTransactions.id), amountMinor:integer("amount_minor").notNull(), createdAt:text("created_at").notNull(),
},table=>[uniqueIndex("shopping_finance_links_transaction_unique").on(table.ownerId,table.transactionId),uniqueIndex("shopping_finance_links_owner_id_unique").on(table.ownerId,table.id),index("shopping_finance_links_receipt_idx").on(table.ownerId,table.receiptId)]);
export const shoppingImportBatches = sqliteTable("shopping_import_batches", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), sourceKey:text("source_key").notNull(), inputHash:text("input_hash").notNull(), addedCount:integer("added_count").notNull(), matchedCount:integer("matched_count").notNull(), duplicateCount:integer("duplicate_count").notNull(), createdAt:text("created_at").notNull(),
},table=>[uniqueIndex("shopping_import_batches_owner_source_unique").on(table.ownerId,table.sourceKey),uniqueIndex("shopping_import_batches_owner_id_unique").on(table.ownerId,table.id)]);

// Internal notification preferences are private application metadata; they never grant MCP write access.
export const notificationSettings = sqliteTable("notification_settings", {
  ownerId:text("owner_id").primaryKey(), internalEnabled:integer("internal_enabled").notNull().default(1),
  timezone:text("timezone").notNull().default("America/Santo_Domingo"), allDayAlertTime:text("all_day_alert_time").notNull().default("09:00"),
  quietStart:text("quiet_start"), quietEnd:text("quiet_end"), dailySummaryEnabled:integer("daily_summary_enabled").notNull().default(0), dailySummaryTime:text("daily_summary_time").notNull().default("08:00"),
  weeklySummaryEnabled:integer("weekly_summary_enabled").notNull().default(0), weeklySummaryWeekday:integer("weekly_summary_weekday").notNull().default(1), weeklySummaryTime:text("weekly_summary_time").notNull().default("08:00"),
  activatedAt:integer("activated_at").notNull(), updatedAt:integer("updated_at").notNull(),
},table=>[
  check("notification_settings_internal_check",sql`${table.internalEnabled} IN (0,1)`),
  check("notification_settings_summary_check",sql`${table.dailySummaryEnabled} IN (0,1) AND ${table.weeklySummaryEnabled} IN (0,1)`),
  check("notification_settings_weekday_check",sql`${table.weeklySummaryWeekday} BETWEEN 1 AND 7`),
]);
export const notificationRules = sqliteTable("notification_rules", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), ruleKey:text("rule_key").notNull(), scopeType:text("scope_type").notNull(), scopeKey:text("scope_key").notNull(),
  module:text("module").notNull(), noticeType:text("notice_type").notNull(), entityType:text("entity_type"), entityId:text("entity_id"), occurrenceKey:text("occurrence_key"), periodKey:text("period_key"),
  anchor:text("anchor").notNull(), offsetMinutes:integer("offset_minutes").notNull().default(0), alertTime:text("alert_time"), internalMode:text("internal_mode").notNull().default("inherit"),
  enabled:integer("enabled").notNull().default(1), conditionJson:text("condition_json").notNull().default("{}"), createdAt:integer("created_at").notNull(), updatedAt:integer("updated_at").notNull(),
},table=>[
  uniqueIndex("notification_rules_owner_rule_unique").on(table.ownerId,table.ruleKey),index("notification_rules_owner_scope_idx").on(table.ownerId,table.scopeType,table.scopeKey),
  index("notification_rules_owner_entity_idx").on(table.ownerId,table.entityType,table.entityId),check("notification_rules_scope_check",sql`${table.scopeType} IN ('default','module','record','occurrence','period')`),
  check("notification_rules_internal_check",sql`${table.internalMode} IN ('inherit','on','off')`),check("notification_rules_enabled_check",sql`${table.enabled} IN (0,1)`),
]);
export const notifications = sqliteTable("notifications", {
  id:text("id").primaryKey(), ownerId:text("owner_id").notNull(), eventKey:text("event_key").notNull(), module:text("module").notNull(), noticeType:text("notice_type").notNull(),
  entityType:text("entity_type").notNull(), entityId:text("entity_id").notNull(), occurrenceKey:text("occurrence_key").notNull().default(""), ruleKey:text("rule_key").notNull(),
  title:text("title").notNull(), body:text("body").notNull().default(""), scheduledAt:integer("scheduled_at").notNull(), generatedAt:integer("generated_at").notNull(), readAt:integer("read_at"), cancelledAt:integer("cancelled_at"),
},table=>[
  uniqueIndex("notifications_owner_event_unique").on(table.ownerId,table.eventKey),index("notifications_owner_history_idx").on(table.ownerId,table.cancelledAt,table.readAt,table.scheduledAt),
  index("notifications_owner_entity_idx").on(table.ownerId,table.entityType,table.entityId),
]);
export const notificationBudgetThresholdStates = sqliteTable("notification_budget_threshold_states", {
  ownerId:text("owner_id").notNull(), periodKey:text("period_key").notNull(), categoryId:text("category_id").notNull(), conceptId:text("concept_id").notNull().default(""), thresholdPct:integer("threshold_pct").notNull(),
  lastPercent:integer("last_percent").notNull(), triggeredAt:integer("triggered_at"), updatedAt:integer("updated_at").notNull(),
},table=>[
  uniqueIndex("notification_budget_threshold_state_unique").on(table.ownerId,table.periodKey,table.categoryId,table.conceptId,table.thresholdPct),index("notification_budget_threshold_state_owner_idx").on(table.ownerId,table.periodKey),
  check("notification_budget_threshold_percent_check",sql`${table.thresholdPct} BETWEEN 1 AND 300 AND ${table.lastPercent} BETWEEN 0 AND 10000`),
]);
export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(), action: text("action").notNull(), metadata: text("metadata").notNull().default("{}"),
  occurredAt: text("occurred_at").notNull(),
},table=>[index("audit_log_seed_context_idx").on(table.ownerId,table.entityType,table.entityId,table.action,table.id)]);

export * from "./mcp-schema.ts";
