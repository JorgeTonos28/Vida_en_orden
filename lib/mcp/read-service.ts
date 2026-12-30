import { economicRecordSpace, scopeFinanceState, transactionEconomicSpace } from "../finance-space-attribution.ts";
import { readFundFlowAccounting } from "../domain/fund-flow-read.ts";
import { calculateBudgetOtherIndicators } from "../finance-economic-movements.ts";
import { isCalendarDate } from "../domain/validation.ts";
import { HOUSEHOLD_SCOPE } from "../data-scopes.ts";
import { emptyFinance, type FinanceState, type FinanceTaskBudgetAllocation, type Task } from "../app-types.ts";
import { calculateFinanceAvailabilityAtDate } from "../finance-availability.ts";
import { calculateSafetyBuffer } from "../finance-safety-buffer.ts";
import { readBudgetCoverageScope, readPaymentCoverageSnapshot } from "../budget-coverage.ts";
import {
  calculateAccountBalance,
  calculateCommitments,
  calculateIncomeBudgetRows,
  dateInTimeZone,
} from "../finance-math.ts";
import type { McpIdentity } from "./auth.ts";
import { taskDateRelationIssues, type TaskDateNode } from "../task-date-rules.ts";
import { deriveTaskFinancialSummary, deriveTaskForecasts } from "../task-financial-planning.ts";
import { findDuplicateDistributionLineIndexes } from "../domain/transaction-distribution.ts";
import { comparePackageSavings, fuzzyShoppingScore, normalizeShoppingText, suggestShoppingImport, toComparableQuantity } from "../shopping-catalog.ts";
import { defaultTaskOrganizationConfig, normalizeTaskOrganizationConfig, organizeTaskTree, organizationChildrenMap, type OrganizationMode, type TaskOrganizationConfig } from "../task-organization.ts";

type Row = Record<string, unknown>;
type TaskFinancialSummaryView = ReturnType<typeof deriveTaskFinancialSummary> & {
  classification: ReturnType<typeof deriveTaskFinancialSummary>["classification"] & { categoryName: string | null; conceptName: string | null; financeSpaceName: string | null };
};

function taskDateDiscrepancies(tasks: TaskDateNode[]) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return tasks.flatMap((child) => {
    const parent = child.parentId ? byId.get(child.parentId) : undefined;
    if (!parent) return [];
    return taskDateRelationIssues(parent, child).map((issue) => ({ ...issue, parentId: parent.id, childId: child.id }));
  });
}

export interface ReadPreparedStatement {
  bind(...values: unknown[]): ReadPreparedStatement;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
}

export interface McpReadDatabase {
  prepare(query: string): ReadPreparedStatement;
}

export type PageInput = { limit?: number; cursor?: string };

export interface McpReadService {
  searchShoppingCatalog(input: Record<string, unknown>): Promise<unknown>;
  getShoppingPriceHistory(input: Record<string, unknown>): Promise<unknown>;
  compareShoppingPrices(input: Record<string, unknown>): Promise<unknown>;
  listShoppingListsAndCarts(input: Record<string, unknown>): Promise<unknown>;
  previewShoppingImport(input: Record<string, unknown>): Promise<unknown>;
  findShoppingReceiptCandidates(input: Record<string, unknown>): Promise<unknown>;
  getShoppingReconciliation(input: Record<string, unknown>): Promise<unknown>;
  searchTasks(input: Record<string, unknown>): Promise<unknown>;
  getTask(input: Record<string, unknown>): Promise<unknown>;
  listTaskRelations(input: Record<string, unknown>): Promise<unknown>;
  listAreas(input: Record<string, unknown>): Promise<unknown>;
  getArea(input: Record<string, unknown>): Promise<unknown>;
  listProjects(input: Record<string, unknown>): Promise<unknown>;
  getProject(input: Record<string, unknown>): Promise<unknown>;
  listCalendarEvents(input: Record<string, unknown>): Promise<unknown>;
  getCalendarEvent(input: Record<string, unknown>): Promise<unknown>;
  getAgenda(input: Record<string, unknown>): Promise<unknown>;
  listAccounts(input: Record<string, unknown>): Promise<unknown>;
  getAccount(input: Record<string, unknown>): Promise<unknown>;
  listCategories(input: Record<string, unknown>): Promise<unknown>;
  listConcepts(input: Record<string, unknown>): Promise<unknown>;
  searchTransactions(input: Record<string, unknown>): Promise<unknown>;
  getTransaction(input: Record<string, unknown>): Promise<unknown>;
  getBudget(input: Record<string, unknown>): Promise<unknown>;
  getFinancialDayProjection(input: Record<string, unknown>): Promise<unknown>;
  listBudgetAllocations(input: Record<string, unknown>): Promise<unknown>;
  listObligations(input: Record<string, unknown>): Promise<unknown>;
  getObligation(input: Record<string, unknown>): Promise<unknown>;
  listObligationOccurrences(input: Record<string, unknown>): Promise<unknown>;
  listGoals(input: Record<string, unknown>): Promise<unknown>;
  getGoal(input: Record<string, unknown>): Promise<unknown>;
  listGoalEntries(input: Record<string, unknown>): Promise<unknown>;
  getFinanceReport(input: Record<string, unknown>): Promise<unknown>;
  listAuditLog(input: Record<string, unknown>): Promise<unknown>;
  getConfiguration(input: Record<string, unknown>): Promise<unknown>;
  validateReferences(input: Record<string, unknown>): Promise<unknown>;
  searchAll(input: Record<string, unknown>): Promise<unknown>;
}

export class McpReadError extends Error {
  readonly code: "invalid_input" | "not_found" | "database_unavailable";

  constructor(
    message: string,
    code: "invalid_input" | "not_found" | "database_unavailable" = "invalid_input",
  ) {
    super(message);
    this.name = "McpReadError";
    this.code = code;
  }
}

const HOME_TIME_ZONE = "America/Santo_Domingo";
const today = () => dateInTimeZone(new Date(), HOME_TIME_ZONE);
const MAX_DETAIL_ITEMS = 50;
const MAX_AUDIT_METADATA = 32 * 1024;
const cleanText = (value: unknown) => String(value ?? "").trim();
const optionalId = (value: unknown, label: string) => {
  const result = cleanText(value);
  if (result.length > 160) throw new McpReadError(`${label} es demasiado largo.`);
  return result;
};
const requiredId = (value: unknown, label: string) => {
  const result = optionalId(value, label);
  if (!result) throw new McpReadError(`${label} es obligatorio.`);
  return result;
};
const dateValue = (value: unknown, label: string) => {
  const result = cleanText(value);
  if (result && !isCalendarDate(result)) throw new McpReadError(`${label} debe usar YYYY-MM-DD.`);
  return result;
};
const previousMonth = (month: string) => { const [year, monthNumber] = month.split("-").map(Number); const date = new Date(Date.UTC(year, monthNumber - 2, 1, 12)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`; };
const monthNext = (month: string) => { const [year, monthNumber] = month.split("-").map(Number); const date = new Date(Date.UTC(year, monthNumber, 1, 12)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`; };
const daysInMonth = (month: string) => { const [year, monthNumber] = month.split("-").map(Number); return new Date(Date.UTC(year, monthNumber, 0, 12)).getUTCDate(); };
const nextDate = (value: string) => { const date = new Date(`${value}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + 1); return date.toISOString().slice(0, 10); };
const localMidnightUtc = (value: string) => {
  const [year, month, day] = value.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: HOME_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  let instant = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
    const adjusted = instant + target - represented;
    if (adjusted === instant) break;
    instant = adjusted;
  }
  return new Date(instant).toISOString();
};
const localActivityDate = (value: unknown) => {
  const timestamp = String(value ?? "");
  if (!timestamp) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp;
  const instant = new Date(timestamp);
  return Number.isNaN(instant.getTime()) ? timestamp.slice(0, 10) : dateInTimeZone(instant, HOME_TIME_ZONE);
};
const monthValue = (value: unknown) => {
  const result = cleanText(value) || today().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(result)) throw new McpReadError("El mes debe usar YYYY-MM.");
  return result;
};
const jsonStrings = (value: unknown) => {
  try {
    const parsed = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};
const jsonObject = (value: unknown) => {
  const raw = String(value ?? "{}");
  if (raw.length > MAX_AUDIT_METADATA) return { truncated: true };
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return { raw, malformed: true };
  }
};
const nullableString = (value: unknown) => value == null || value === "" ? null : String(value);
const bool = (value: unknown) => Number(value) === 1;
const countOf = (row: { total?: unknown } | null) => Number(row?.total || 0);

const page = (input: PageInput = {}) => {
  const limit = Math.min(50, Math.max(1, Number.isInteger(input.limit) ? Number(input.limit) : 20));
  let offset = 0;
  if (input.cursor) {
    try {
      const decoded = atob(input.cursor.replace(/-/g, "+").replace(/_/g, "/"));
      if (!/^\d+$/.test(decoded)) throw new Error("invalid");
      offset = Number(decoded);
    } catch {
      throw new McpReadError("El cursor de paginación no es válido.");
    }
  }
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) throw new McpReadError("El cursor de paginación no es válido.");
  return { limit, offset };
};
const encodeCursor = (offset: number) => btoa(String(offset)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const pagination = (offset: number, limit: number, count: number, total: number) => ({ limit, returned: count, total, nextCursor: offset + count < total ? encodeCursor(offset + count) : null });

const mapTask = (row: Row) => ({
  id: String(row.id), parentId: nullableString(row.parent_id), title: String(row.title || ""), description: String(row.description || ""), priority: String(row.priority || "P"), effort: String(row.effort || "media"), owner: String(row.owner || ""), financeSpaceId: nullableString(row.finance_space_id),
  areaId: nullableString(row.area_id), areaName: nullableString(row.area_name), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name), startDate: String(row.start_date || ""), scheduledDate: String(row.scheduled_date || ""), scheduledStartTime: String(row.scheduled_start_time || ""), scheduledEndTime: String(row.scheduled_end_time || ""), dueDate: String(row.due_date || ""), createdAt: nullableString(row.created_at), completedAt: nullableString(row.completed_at), updatedAt: String(row.updated_at || ""), done: bool(row.done), archived: bool(row.archived), estimate: row.estimate == null || row.estimate === "" ? null : Number(row.estimate), estimatedExpenseMinor: row.estimated_expense_minor == null ? null : Number(row.estimated_expense_minor), expenseCategoryId: nullableString(row.expense_category_id), expenseConceptId: nullableString(row.expense_concept_id), expenseAdjustmentPending: bool(row.expense_adjustment_pending), actual: row.actual == null || row.actual === "" ? null : Number(row.actual), order: Number(row.order_index || 0), tags: jsonStrings(row.tags), dependencyIds: jsonStrings(row.dependencies), dependencies: jsonStrings(row.dependencies), risk: String(row.risk || ""),
});
const mapArea = (row: Row) => ({ id: String(row.id), name: String(row.name), color: String(row.color || "#2463eb"), order: Number(row.order_index || 0), projectCount: Number(row.project_count || 0), taskCount: Number(row.task_count || 0), eventCount: Number(row.event_count || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapProject = (row: Row) => ({ id: String(row.id), areaId: nullableString(row.area_id), areaName: nullableString(row.area_name), name: String(row.name), description: String(row.description || ""), status: String(row.status || "active"), startDate: String(row.start_date || ""), targetDate: String(row.target_date || ""), budgetMinor: row.budget_minor == null ? null : Number(row.budget_minor), spentMinor: Number(row.spent_minor || 0), taskCount: Number(row.task_count || 0), eventCount: Number(row.event_count || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapEvent = (row: Row) => ({ id: String(row.id), title: String(row.title), description: String(row.description || ""), location: String(row.location || ""), startDate: String(row.start_date), endDate: String(row.end_date), startTime: String(row.start_time || ""), endTime: String(row.end_time || ""), allDay: bool(row.all_day), timezone: String(row.timezone || "America/Santo_Domingo"), status: String(row.status || "scheduled"), recurrence: String(row.recurrence || "none"), recurrenceUntil: String(row.recurrence_until || ""), areaId: nullableString(row.area_id), areaName: nullableString(row.area_name), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name), linkedTaskId: nullableString(row.linked_task_id), linkedTaskTitle: nullableString(row.task_title), notes: String(row.notes || ""), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapAccount = (row: Row, asOf: string, includeSensitiveDetails = false) => ({ id: String(row.id), name: String(row.name), type: String(row.type), bankName: String(row.bank_name || ""), bankId: nullableString(row.bank_id), currency: String(row.currency || "DOP"), safetyBufferMinor: row.safety_buffer_minor == null ? null : Number(row.safety_buffer_minor), openingBalanceMinor: Number(row.opening_balance_minor || 0), openingBalanceDate: String(row.opening_balance_date), balanceMinor: Number(row.balance_minor || 0), archived: bool(row.archived), ...(includeSensitiveDetails ? { holderName: String(row.holder_name || ""), holderIdentification: String(row.holder_identification || ""), accountNumber: String(row.account_number || ""), accountType: String(row.account_type || "") } : {}), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at), asOfDate: asOf });
const mapCategory = (row: Row) => ({ id: String(row.id), name: String(row.name), kind: String(row.kind || "expense"), color: String(row.color || "#2463eb"), transactionCount: Number(row.transaction_count || 0), budgetCount: Number(row.budget_count || 0), obligationCount: Number(row.obligation_count || 0), goalCount: Number(row.goal_count || 0) });
const mapTransaction = (row: Row) => { const type = String(row.type); const amountMinor = Number(row.amount_minor || 0); const feeMinor = Number(row.fee_minor || 0); const rechargeTaxMinor = Number(row.recharge_tax_minor || 0); return { id: String(row.id), type, accountId: String(row.account_id), accountName: nullableString(row.account_name), accountBankName: nullableString(row.account_bank_name), destinationAccountId: nullableString(row.destination_account_id), destinationAccountName: nullableString(row.destination_account_name), destinationBankName: nullableString(row.destination_bank_name), amountMinor, rechargeTaxMinor, feeMinor, totalDebitMinor: type === "expense" || type === "transfer" ? amountMinor + rechargeTaxMinor + feeMinor : 0, transferMode: nullableString(row.transfer_mode), paymentMethod: String(row.payment_method || "standard"), counterpartyBank: String(row.counterparty_bank || ""), feeCategoryId: nullableString(row.fee_category_id), feeCategoryName: nullableString(row.fee_category_name), categoryId: nullableString(row.category_id), categoryName: nullableString(row.category_name), conceptId: nullableString(row.concept_id), detail: String(row.detail || ""), conceptReviewStatus: String(row.concept_review_status || "pending"), distributionRevision: String(row.distribution_revision || ""), distributions: [], occurredOn: String(row.occurred_on), status: String(row.status), voidedAt: nullableString(row.voided_at), description: String(row.description || ""), taskId: nullableString(row.task_id), taskTitle: nullableString(row.task_title), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name), obligationOccurrenceId: nullableString(row.obligation_occurrence_id), obligationId: nullableString(row.obligation_id), obligationTitle: nullableString(row.obligation_title), goalId: nullableString(row.goal_id), goalTitle: nullableString(row.goal_title), reservationConsumedMinor: Number(row.reservation_consumed_minor || 0), reservationMonth: String(row.reservation_month || ""), goalReservationConsumedMinor: Number(row.goal_reservation_consumed_minor || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at), sourceDirection: type === "income" ? "credit" : type === "expense" || type === "transfer" ? "debit" : "adjustment" }; };
const paymentMode = (value: unknown) => String(value || "fixed") === "variable" ? "variable" : "fixed";
const mapObligation = (row: Row) => ({ id: String(row.id), title: String(row.title), concept: String(row.concept || row.title), conceptId: nullableString(row.concept_id), budgetCoverageScope: readBudgetCoverageScope(row.budget_coverage_scope), kind: String(row.kind), incomePaymentMode: paymentMode(row.income_payment_mode), expensePaymentMode: paymentMode(row.expense_payment_mode), incomeReliable: row.income_reliable == null ? null : bool(row.income_reliable), paymentMode: String(row.kind) === "income" ? paymentMode(row.income_payment_mode) : paymentMode(row.expense_payment_mode), expectedAmountMinor: Number(row.expected_amount_minor || 0), reservedMinor: Number(row.reserved_minor || 0), accountId: nullableString(row.account_id), accountName: nullableString(row.account_name), categoryId: nullableString(row.category_id), categoryName: nullableString(row.category_name), frequency: String(row.frequency || "monthly"), coveredByBudget: bool(row.covered_by_budget), reserveMonth: String(row.reserve_month || ""), nextDueDate: String(row.next_due_date), active: bool(row.active), stoppedFromMonth: nullableString(row.stopped_from_month), status: row.stopped_from_month ? "stopped" : bool(row.active) ? "active" : "inactive", createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapOccurrence = (row: Row) => ({ id: String(row.id), obligationId: String(row.obligation_id), obligationTitle: nullableString(row.obligation_title), kind: nullableString(row.obligation_kind), paymentMode: String(row.obligation_kind) === "income" ? paymentMode(row.income_payment_mode) : paymentMode(row.expense_payment_mode), stoppedFromMonth: nullableString(row.stopped_from_month), dueDate: String(row.due_date), expectedMinor: Number(row.expected_minor || 0), paidMinor: Number(row.paid_minor || 0), remainingMinor: Math.max(0, Number(row.expected_minor || 0) - Number(row.paid_minor || 0)), status: String(row.status), transactionId: nullableString(row.transaction_id), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapGoal = (row: Row) => ({ id: String(row.id), title: String(row.title), targetMinor: Number(row.target_minor || 0), reservedMinor: Number(row.reserved_minor || 0), usedMinor: Number(row.used_minor || 0), targetDate: String(row.target_date || ""), priority: String(row.priority || "media"), status: String(row.status), accountId: nullableString(row.account_id), accountName: nullableString(row.account_name), categoryId: nullableString(row.category_id), categoryName: nullableString(row.category_name), coveredByBudget: bool(row.covered_by_budget), linkedTaskId: nullableString(row.linked_task_id), linkedTaskTitle: nullableString(row.task_title), linkedProjectId: nullableString(row.linked_project_id), linkedProjectName: nullableString(row.project_name), contributionCount: Number(row.contribution_count || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });

const transactionJoins = () => ` FROM finance_transactions t
  LEFT JOIN finance_accounts a ON a.id=t.account_id AND a.owner_id=t.owner_id
  LEFT JOIN finance_accounts d ON d.id=t.destination_account_id AND d.owner_id=t.owner_id
  LEFT JOIN finance_categories c ON c.id=t.category_id AND c.owner_id=t.owner_id
  LEFT JOIN finance_categories fc ON fc.id=t.fee_category_id AND fc.owner_id=t.owner_id
  LEFT JOIN home_tasks ht ON ht.id=t.task_id AND ht.user_id='${HOUSEHOLD_SCOPE}'
  LEFT JOIN home_projects hp ON hp.id=t.project_id AND hp.scope_id='${HOUSEHOLD_SCOPE}'
  LEFT JOIN finance_obligation_occurrences oo ON oo.id=t.obligation_occurrence_id AND oo.owner_id=t.owner_id
  LEFT JOIN finance_obligations ob ON ob.id=oo.obligation_id AND ob.owner_id=t.owner_id
  LEFT JOIN finance_goals g ON g.id=t.goal_id AND g.owner_id=t.owner_id`;
const transactionSelect = `SELECT t.*, a.name account_name, a.bank_name account_bank_name, d.name destination_account_name, d.bank_name destination_bank_name, c.name category_name, fc.name fee_category_name, ht.title task_title, hp.name project_name, oo.obligation_id, ob.title obligation_title, g.title goal_title`;
const assertReadQuery = (sql: string) => { if (!/^\s*SELECT\b/i.test(sql)) throw new McpReadError("La capa MCP de lectura rechazó una consulta no permitida.", "database_unavailable"); return sql; };

export function createMcpReadService(database: McpReadDatabase, identity: McpIdentity, clock?:()=>Date): McpReadService {
  const today = () => dateInTimeZone(clock?.() ?? new Date(), HOME_TIME_ZONE);
  const query = (sql: string) => database.prepare(assertReadQuery(sql));
  const schemaColumns = new Map<string, Promise<boolean>>();
  const hasColumn = (table: string, column: string) => {
    const key = `${table}.${column}`;
    const cached = schemaColumns.get(key);
    if (cached) return cached;
    const promise = database.prepare(`PRAGMA table_info(${table})`).all<Row>().then((result) => result.results.some((row) => String(row.name) === column));
    schemaColumns.set(key, promise);
    return promise;
  };
  const validatedFinanceSpace = async (value: unknown) => {
    const spaceId = optionalId(value, "El espacio financiero");
    if (!spaceId) return null;
    const ready = await Promise.all([
      hasColumn("finance_spaces", "id"),
      hasColumn("finance_space_accounts", "space_id"),
      hasColumn("finance_space_accounts", "account_id"),
    ]).then((items) => items.every(Boolean));
    if (!ready) throw new McpReadError("El filtro por espacio financiero no está disponible en este esquema.", "invalid_input");
    const row = await query("SELECT id FROM finance_spaces WHERE id=? AND owner_id=?").bind(spaceId, ownerId).first<Row>();
    if (!row) throw new McpReadError("Espacio financiero no encontrado.", "not_found");
    return spaceId;
  };
  const attachTransactionDistributions = async <T extends { id: string }>(transactions: T[]) => {
    if (!transactions.length || !(await hasColumn("finance_transaction_distributions", "transaction_id"))) return transactions.map((transaction) => ({ ...transaction, distributions: [] }));
    const ids = transactions.map((transaction) => transaction.id);
    const idsJson = JSON.stringify(ids);
    const rows = await query(`SELECT td.*,c.name category_name,fc.concept concept_name,ht.title task_title,hp.name project_name FROM finance_transaction_distributions td LEFT JOIN finance_categories c ON c.owner_id=td.owner_id AND c.id=td.category_id LEFT JOIN finance_concepts fc ON fc.owner_id=td.owner_id AND fc.id=td.concept_id LEFT JOIN home_tasks ht ON ht.id=td.task_id AND ht.user_id='${HOUSEHOLD_SCOPE}' LEFT JOIN home_projects hp ON hp.id=td.project_id AND hp.scope_id='${HOUSEHOLD_SCOPE}' WHERE td.owner_id=? AND td.transaction_id IN (SELECT value FROM json_each(?)) ORDER BY td.transaction_id,td.position,td.id`).bind(ownerId, idsJson).all<Row>();
    const byTransaction = new Map<string, unknown[]>();
    for (const row of rows.results) {
      const transactionId = String(row.transaction_id);
      const values = byTransaction.get(transactionId) || [];
      values.push({ id: String(row.id), categoryId: String(row.category_id), categoryName: nullableString(row.category_name), conceptId: String(row.concept_id), concept: nullableString(row.concept_name), amountMinor: Number(row.amount_minor), detail: String(row.detail || ""), position: Number(row.position || 0), taskId: nullableString(row.task_id), taskTitle: nullableString(row.task_title), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name) });
      byTransaction.set(transactionId, values);
    }
    return transactions.map((transaction) => ({ ...transaction, distributions: byTransaction.get(transaction.id) || [] }));
  };
  const ownerId = identity.userId;
  const shared = HOUSEHOLD_SCOPE;
  const taskOrganizationConfig = async () => {
    const ready = await hasColumn("home_user_preferences", "task_organization_json");
    if (!ready) return { config: defaultTaskOrganizationConfig(), ready: false };
    const row = await query("SELECT task_organization_json FROM home_user_preferences WHERE user_id=?").bind(ownerId).first<Row>();
    let config: TaskOrganizationConfig;
    try { config = normalizeTaskOrganizationConfig(JSON.parse(String(row?.task_organization_json || "{}"))); } catch { config = defaultTaskOrganizationConfig(); }
    return { config, ready: true };
  };
  const organizationState = async (tasks: ReturnType<typeof mapTask>[]) => {
    const { config, ready } = await taskOrganizationConfig();
    const mode = config.activeMode;
    const profile = config.profiles[mode].find((entry) => entry.id === config.activeProfileId[mode]) || config.profiles[mode][0];
    let tree;
    try { tree = organizeTaskTree({ tasks: tasks as unknown as Task[], profile, mode, today: today(), financialAvailable: true }); }
    catch { throw new McpReadError("La jerarquía de tareas contiene referencias inconsistentes y no se puede ordenar con el perfil guardado.", "database_unavailable"); }
    const flat: Array<{ task: ReturnType<typeof mapTask>; reason: string; metrics: Record<string, unknown> }> = [];
    const visit = (nodes: typeof tree) => { for (const node of nodes) { flat.push({ task: node.task as unknown as ReturnType<typeof mapTask>, reason: node.reason, metrics: node.metrics as unknown as Record<string, unknown> }); visit(node.children); } };
    visit(tree);
    return { config, ready, mode, profile, tree, flat, nodeById: new Map(flat.map((entry) => [entry.task.id, entry])), children: organizationChildrenMap(tree) };
  };
  const taskFinancialSummaries = async (tasks: Task[]) => {
    const summaries = new Map<string, TaskFinancialSummaryView>();
    if (!tasks.length) return summaries;
    const ids = tasks.map((task) => task.id);
    const idsJson = JSON.stringify(ids);
    const [taskFinanceReady, taskSpaceReady, distributionReady, taxReady] = await Promise.all([
      Promise.all(["estimated_expense_minor", "expense_category_id", "expense_concept_id", "expense_adjustment_pending"].map((column) => hasColumn("home_tasks", column))).then((values) => values.every(Boolean)),
      Promise.all([hasColumn("home_tasks", "finance_space_id"), hasColumn("finance_budgets", "space_id")]).then((values) => values.every(Boolean)),
      Promise.all(["owner_id", "transaction_id", "task_id", "amount_minor"].map((column) => hasColumn("finance_transaction_distributions", column))).then((columns) => columns.every(Boolean)),
      hasColumn("finance_transactions", "recharge_tax_minor"),
    ]);
    if (!taskFinanceReady) {
      for (const task of tasks) {
        const value = deriveTaskFinancialSummary({ task, allocations: [], taskSpendMinor: 0, taskSpendByMonth: {}, financeAvailable: false, authorized: true });
        summaries.set(task.id, { ...value, classification: { ...value.classification, categoryName: null, conceptName: null, financeSpaceName: null } });
      }
      return summaries;
    }
    const labelRows = await query(`SELECT t.id task_id,c.name category_name,fc.concept concept_name,${taskSpaceReady ? "s.name" : "NULL"} finance_space_name FROM home_tasks t LEFT JOIN finance_categories c ON c.owner_id=? AND c.id=t.expense_category_id LEFT JOIN finance_concepts fc ON fc.owner_id=? AND fc.id=t.expense_concept_id ${taskSpaceReady ? "LEFT JOIN finance_spaces s ON s.owner_id=? AND s.id=t.finance_space_id" : ""} WHERE t.user_id=? AND t.id IN (SELECT value FROM json_each(?))`).bind(...(taskSpaceReady ? [ownerId, ownerId, ownerId, shared, idsJson] : [ownerId, ownerId, shared, idsJson])).all<Row>();
    const labels = new Map(labelRows.results.map((row) => [String(row.task_id), { categoryName: nullableString(row.category_name), conceptName: nullableString(row.concept_name), financeSpaceName: nullableString(row.finance_space_name) }]));
    const allocationsRows = await query(`SELECT l.id allocation_id,l.task_id,l.budget_id,l.amount_minor,b.month,b.category_id,b.concept_id,b.allocation_type,${taskSpaceReady ? "b.space_id" : "NULL AS space_id"} FROM finance_task_budget_allocations l JOIN finance_budgets b ON b.id=l.budget_id AND b.owner_id=l.owner_id WHERE l.owner_id=? AND l.task_id IN (SELECT value FROM json_each(?)) ORDER BY b.month,l.id`).bind(ownerId, idsJson).all<Row>();
    const allocationsByTask = new Map<string, FinanceTaskBudgetAllocation[]>();
    for (const row of allocationsRows.results) {
      const taskId = String(row.task_id);
      const values = allocationsByTask.get(taskId) || [];
      values.push({ id: String(row.allocation_id), taskId, budgetId: String(row.budget_id), amountMinor: Number(row.amount_minor || 0), month: String(row.month || ""), categoryId: String(row.category_id || ""), conceptId: nullableString(row.concept_id), allocationType: String(row.allocation_type || "base") === "additional" ? "additional" : "base", spaceId: nullableString(row.space_id) });
      allocationsByTask.set(taskId, values);
    }
    const spentByTask = new Map<string, number>();
    const spendByMonth: Record<string, number> = {};
    const tax = taxReady ? "COALESCE(t.recharge_tax_minor,0)" : "0";
    const spendRows = distributionReady
      ? await query(`SELECT task_id,substr(occurred_on,1,7) month,SUM(amount_minor) spent_minor FROM (
          SELECT t.task_id,t.occurred_on,t.amount_minor
          FROM finance_transactions t
          WHERE t.owner_id=? AND t.type='expense' AND t.status='confirmed'
            AND t.task_id IN (SELECT value FROM json_each(?))
            AND NOT EXISTS (SELECT 1 FROM finance_transaction_distributions any_line WHERE any_line.owner_id=t.owner_id AND any_line.transaction_id=t.id)
          UNION ALL
          SELECT d.task_id,t.occurred_on,d.amount_minor
          FROM finance_transaction_distributions d JOIN finance_transactions t ON t.owner_id=d.owner_id AND t.id=d.transaction_id
          WHERE d.owner_id=? AND t.type='expense' AND t.status='confirmed' AND d.task_id IN (SELECT value FROM json_each(?))
          UNION ALL
          SELECT t.task_id,t.occurred_on,${tax} amount_minor
          FROM finance_transactions t
          WHERE t.owner_id=? AND t.type='expense' AND t.status='confirmed' AND t.task_id IN (SELECT value FROM json_each(?)) AND ${tax}>0
        ) WHERE amount_minor>0 GROUP BY task_id,substr(occurred_on,1,7)`)
          .bind(ownerId, idsJson, ownerId, idsJson, ownerId, idsJson).all<Row>()
      : await query(`SELECT t.task_id,substr(t.occurred_on,1,7) month,SUM(t.amount_minor+${tax}) spent_minor
          FROM finance_transactions t
          WHERE t.owner_id=? AND t.type='expense' AND t.status='confirmed' AND t.task_id IN (SELECT value FROM json_each(?))
          GROUP BY t.task_id,substr(t.occurred_on,1,7)`)
          .bind(ownerId, idsJson).all<Row>();
    for (const row of spendRows.results) {
      const taskId = String(row.task_id || ""), amount = Number(row.spent_minor || 0);
      if (!taskId || amount <= 0) continue;
      spentByTask.set(taskId, (spentByTask.get(taskId) || 0) + amount);
      spendByMonth[`${taskId}|${String(row.month || "")}`] = amount;
    }
    for (const task of tasks) {
      const value = deriveTaskFinancialSummary({ task, allocations: allocationsByTask.get(task.id) || [], taskSpendMinor: spentByTask.get(task.id) || 0, taskSpendByMonth: spendByMonth, financeAvailable: true, authorized: true });
      summaries.set(task.id, { ...value, classification: { ...value.classification, ...(labels.get(task.id) || { categoryName: null, conceptName: null, financeSpaceName: null }) } });
    }
    return summaries;
  };
  const searchShoppingCatalog = async (input: Record<string, unknown>) => {
    const text = cleanText(input.query); if (text.length < 1 || text.length > 200) throw new McpReadError("La búsqueda de compras requiere entre 1 y 200 caracteres.");
    const rows = await query("SELECT p.id product_id,p.name product_name,p.category_id,c.name category_name,v.id variant_id,v.name variant_name,v.recipient,v.brand_id,b.name brand_name,pr.id presentation_id,pr.name presentation_name,pr.content_quantity,pr.content_unit,pr.units_per_package FROM shopping_products p LEFT JOIN shopping_categories c ON c.owner_id=p.owner_id AND c.id=p.category_id AND c.active=1 LEFT JOIN shopping_variants v ON v.owner_id=p.owner_id AND v.product_id=p.id LEFT JOIN shopping_brands b ON b.owner_id=v.owner_id AND b.id=v.brand_id LEFT JOIN shopping_presentations pr ON pr.owner_id=v.owner_id AND pr.variant_id=v.id WHERE p.owner_id=? AND p.active=1 ORDER BY p.name LIMIT 1000").bind(ownerId).all<Row>();
    const terms = await query("SELECT t.term,l.entity_type,l.entity_id FROM shopping_terms t JOIN shopping_term_links l ON l.owner_id=t.owner_id AND l.term_id=t.id WHERE t.owner_id=? ORDER BY t.term LIMIT 1500").bind(ownerId).all<Row>();
    const aliases = new Map<string,string[]>(); for (const row of terms.results) { const key=`${row.entity_type}:${row.entity_id}`; aliases.set(key,[...(aliases.get(key)??[]),String(row.term)]); }
    const items = rows.results.map((row) => { const labels=[row.product_name,row.brand_name,row.variant_name,row.recipient,row.presentation_name,...(aliases.get(`product:${row.product_id}`)??[]),...(aliases.get(`brand:${row.brand_id}`)??[]),...(aliases.get(`variant:${row.variant_id}`)??[]),...(aliases.get(`presentation:${row.presentation_id}`)??[])].filter(Boolean).map(String); const score=Math.max(fuzzyShoppingScore(text,labels.join(" ")),0,...labels.map((label)=>fuzzyShoppingScore(text,label))); return { productId:String(row.product_id),productName:String(row.product_name),categoryId:row.category_id==null?null:String(row.category_id),categoryName:row.category_name==null?null:String(row.category_name),brandId:row.brand_id==null?null:String(row.brand_id),brandName:row.brand_name==null?null:String(row.brand_name),variantId:row.variant_id==null?null:String(row.variant_id),variantName:row.variant_name==null?null:String(row.variant_name),recipient:row.recipient==null?null:String(row.recipient),presentationId:row.presentation_id==null?null:String(row.presentation_id),presentationName:row.presentation_name==null?null:String(row.presentation_name),contentQuantity:row.content_quantity==null?null:Number(row.content_quantity),contentUnit:row.content_unit==null?null:String(row.content_unit),unitsPerPackage:row.units_per_package==null?null:Number(row.units_per_package),labels,score}; }).filter((item)=>item.score>=0.3).sort((a,b)=>b.score-a.score).slice(0,25);
    const storeRows=await query("SELECT id,name,kind,normalized FROM shopping_establishments WHERE owner_id=? AND active=1 ORDER BY name").bind(ownerId).all<Row>();
    return {scope:"owner_private",query:text,candidates:items,establishments:[{code:"national",name:"Nacional",kind:"supermarket"},{code:"bravo",name:"Bravo",kind:"supermarket"},...storeRows.results.map((r)=>({code:String(r.normalized),name:String(r.name),kind:String(r.kind)}))],matchPolicy:"Las coincidencias son candidatos; no se vinculan sin confirmación."};
  };
  const getShoppingPriceHistory = async (input: Record<string, unknown>) => {
    const presentationId=requiredId(input.presentation_id,"La presentación");
    const presentation=await query("SELECT pr.id,pr.name presentation_name,pr.content_quantity,pr.content_unit,pr.units_per_package,v.product_id,p.name product_name,v.brand_id,b.name brand_name,v.name variant_name,v.recipient FROM shopping_presentations pr JOIN shopping_variants v ON v.id=pr.variant_id AND v.owner_id=pr.owner_id JOIN shopping_products p ON p.id=v.product_id AND p.owner_id=v.owner_id LEFT JOIN shopping_brands b ON b.id=v.brand_id AND b.owner_id=v.owner_id WHERE pr.id=? AND pr.owner_id=?").bind(presentationId,ownerId).first<Row>();
    if(!presentation)throw new McpReadError("Presentación no encontrada.","not_found");
    const rows=await query("SELECT po.*,br.name branch_name FROM shopping_price_observations po LEFT JOIN shopping_branches br ON br.owner_id=po.owner_id AND br.id=po.branch_id WHERE po.owner_id=? AND po.presentation_id=? ORDER BY po.observed_at DESC,po.created_at DESC LIMIT 100").bind(ownerId,presentationId).all<Row>();
    return {scope:"owner_private",presentation:{id:presentation.id,productName:presentation.product_name,brandName:presentation.brand_name,variantName:presentation.variant_name,recipient:presentation.recipient,name:presentation.presentation_name,contentQuantity:presentation.content_quantity,contentUnit:presentation.content_unit,unitsPerPackage:presentation.units_per_package},items:rows.results.map((row)=>({id:String(row.id),establishmentCode:String(row.establishment_code),branchId:row.branch_id==null?null:String(row.branch_id),branchName:row.branch_name==null?null:String(row.branch_name),observedAt:String(row.observed_at),shelfPriceMinor:row.shelf_price_minor==null?null:Number(row.shelf_price_minor),currency:String(row.currency),taxTreatment:row.tax_treatment==null?null:String(row.tax_treatment),taxRateBps:row.tax_rate_bps==null?null:Number(row.tax_rate_bps),taxMinor:row.tax_minor==null?null:Number(row.tax_minor),discountMinor:row.discount_minor==null?null:Number(row.discount_minor),totalMinor:row.total_minor==null?null:Number(row.total_minor),promotion:String(row.promotion||""),conditions:String(row.conditions||""),source:String(row.source),status:String(row.status),validUntil:row.valid_until==null?null:String(row.valid_until)})),latestByStatus:{confirmed:rows.results.find((row)=>row.status==="confirmed")?.observed_at??null},currency:"DOP"};
  };
  const compareShoppingPrices = async (input: Record<string, unknown>) => {
    const listId=optionalId(input.list_id,"La lista");
    if(listId){
      const list=await query("SELECT id,name,status FROM shopping_lists WHERE id=? AND owner_id=?").bind(listId,ownerId).first<Row>();if(!list)throw new McpReadError("Lista no encontrada.","not_found");
      const planned=await query("SELECT li.id,li.product_id,li.variant_id,li.presentation_id,li.requested_name,li.planned_quantity,li.unit,li.establishment_code,li.branch_id,li.status,p.name product_name FROM shopping_list_items li LEFT JOIN shopping_products p ON p.owner_id=li.owner_id AND p.id=li.product_id WHERE li.owner_id=? AND li.list_id=? AND li.status IN ('pending','partial') ORDER BY li.order_index,li.created_at LIMIT 1000").bind(ownerId,listId).all<Row>();
      const stores=[{code:"national",name:"Nacional"},{code:"bravo",name:"Bravo"},...(await query("SELECT normalized code,name FROM shopping_establishments WHERE owner_id=? AND active=1 ORDER BY name LIMIT 100").bind(ownerId).all<Row>()).results.map((row)=>({code:String(row.code),name:String(row.name)}))];
      const today=new Date().toISOString().slice(0,10),storeTotals=[] as Record<string,unknown>[],lineChoices=new Map<string,Array<{store:string;total:number;current:boolean}>>();
      for(const store of stores){let subtotal=0,knownDiscount=0,knownTax=0,knownTotal=0,knownPrices=0,missingPrice=0,missingQuantity=0,unknownDiscount=0,unknownTax=0,unknownTotal=0,stale=0;const lines=[] as Record<string,unknown>[];
        for(const item of planned.results){const quantity=item.planned_quantity==null?null:Number(item.planned_quantity),presentationId=item.presentation_id==null?null:String(item.presentation_id),assignedStore=item.establishment_code==null?null:String(item.establishment_code),branchId=assignedStore===store.code&&item.branch_id!=null?String(item.branch_id):null;let observation:Row|null=null;
          // A list assigned to one chain can still be compared against another chain, but a
          // branch-specific observation is never generalized to an unidentified competitor branch.
          if(presentationId)observation=await query("SELECT observed_at,valid_until,shelf_price_minor,currency,tax_minor,discount_minor,total_minor,branch_id FROM shopping_price_observations WHERE owner_id=? AND presentation_id=? AND establishment_code=? AND branch_id IS ? AND status='confirmed' ORDER BY observed_at DESC,created_at DESC LIMIT 1").bind(ownerId,presentationId,store.code,branchId).first<Row>();
          if(!observation||quantity===null){if(!observation){missingPrice++;unknownDiscount++;unknownTax++;}else{missingQuantity++;unknownDiscount++;unknownTax++;}unknownTotal++;lines.push({requestedName:String(item.requested_name),productName:item.product_name==null?null:String(item.product_name),presentationId,quantity,priceKnown:!!observation,missingReason:!presentationId?"presentation_unselected":!observation?"no_exact_store_branch_observation":quantity===null?"quantity_unknown":"unknown"});continue;}
          const shelf=observation.shelf_price_minor==null?null:Number(observation.shelf_price_minor),discount=observation.discount_minor==null?null:Number(observation.discount_minor),tax=observation.tax_minor==null?null:Number(observation.tax_minor),total=observation.total_minor==null?null:Number(observation.total_minor),priceSubtotal=shelf===null?null:Math.round(shelf*quantity),discountTotal=discount===null?null:Math.round(discount*quantity),taxTotal=tax===null?null:Math.round(tax*quantity),lineTotal=total===null?null:Math.round(total*quantity),validUntil=observation.valid_until==null||observation.valid_until===""?null:String(observation.valid_until),current=!!validUntil&&validUntil>=today;
          if(priceSubtotal===null)missingPrice++;else{subtotal+=priceSubtotal;knownPrices++;}if(discountTotal===null)unknownDiscount++;else knownDiscount+=discountTotal;if(taxTotal===null)unknownTax++;else knownTax+=taxTotal;if(lineTotal===null)unknownTotal++;else knownTotal+=lineTotal;if(!current)stale++;
          lines.push({requestedName:String(item.requested_name),productName:item.product_name==null?null:String(item.product_name),presentationId,establishmentCode:store.code,branchId,quantity,currency:String(observation.currency),observedAt:String(observation.observed_at),validUntil,priceFreshness:current?"current_by_explicit_validity":"historical_or_validity_unknown",shelfSubtotalMinor:priceSubtotal,discountMinor:discountTotal,taxMinor:taxTotal,totalMinor:lineTotal,taxAndDiscountKnown:lineTotal!==null});
          if(lineTotal!==null){const choices=lineChoices.get(String(item.id))??[];choices.push({store:store.code,total:lineTotal,current});lineChoices.set(String(item.id),choices);}
        }
        const allPrices=planned.results.length>0&&knownPrices===planned.results.length,allTotals=planned.results.length>0&&unknownTotal===0;
        storeTotals.push({establishmentCode:store.code,establishmentName:store.name,lineCount:planned.results.length,knownSubtotalMinor:subtotal,completeShelfSubtotal:allPrices,knownDiscountMinor:knownDiscount,unknownDiscountLines:unknownDiscount,knownTaxMinor:knownTax,unknownTaxLines:unknownTax,totalMinor:allTotals?knownTotal:null,unknownTotalLines:unknownTotal,missingPriceLines:missingPrice,unknownQuantityLines:missingQuantity,staleOrUnverifiedValidityLines:stale,lines});
      }
      let combinationMinor=0,combinationAvailable=planned.results.length>0;const combinationStores=new Set<string>();
      for(const item of planned.results){const choices=(lineChoices.get(String(item.id))??[]).filter((choice)=>choice.current).sort((a,b)=>a.total-b.total);if(!choices.length){combinationAvailable=false;continue;}combinationMinor+=choices[0].total;combinationStores.add(choices[0].store);}
      return{scope:"owner_private",list:{id:String(list.id),name:String(list.name),status:String(list.status)},comparisonBasis:"same explicitly selected presentation and exact branch; no branch price is generalized to a chain",establishments:storeTotals,lowestLineCombination:{totalMinor:combinationAvailable?combinationMinor:null,complete:combinationAvailable,stores:[...combinationStores],requiresExplicitlyValidPriceAndKnownTaxDiscount:true,travelAndTimeCostIncluded:false,stockAvailabilityInferred:false},stalePricesAreHistorical:true,missingDataIsNotEstimatedAsZero:true};
    }
    const productId=optionalId(input.product_id,"El producto"),presentationId=optionalId(input.presentation_id,"La presentación");if(!productId&&!presentationId)throw new McpReadError("Indica un producto, una presentación o una lista para comparar.");
    const predicates=["p.owner_id=?","po.status='confirmed'","(po.valid_until IS NULL OR po.valid_until>=substr(po.observed_at,1,10))"];const bindings:unknown[]=[ownerId];if(productId){predicates.push("p.id=?");bindings.push(productId);}if(presentationId){predicates.push("pr.id=?");bindings.push(presentationId);}
    const rows=await query(`SELECT p.id product_id,p.name product_name,v.id variant_id,v.brand_id,b.name brand_name,v.name variant_name,v.recipient,pr.id presentation_id,pr.name presentation_name,pr.content_quantity,pr.content_unit,pr.units_per_package,po.establishment_code,po.branch_id,br.name branch_name,po.observed_at,po.valid_until,po.shelf_price_minor,po.currency,po.tax_treatment,po.tax_rate_bps,po.tax_minor,po.discount_minor,po.total_minor,po.status FROM shopping_price_observations po JOIN shopping_presentations pr ON pr.id=po.presentation_id AND pr.owner_id=po.owner_id JOIN shopping_variants v ON v.id=pr.variant_id AND v.owner_id=pr.owner_id JOIN shopping_products p ON p.id=v.product_id AND p.owner_id=v.owner_id LEFT JOIN shopping_brands b ON b.id=v.brand_id AND b.owner_id=v.owner_id LEFT JOIN shopping_branches br ON br.id=po.branch_id AND br.owner_id=po.owner_id WHERE ${predicates.join(" AND ")} ORDER BY po.observed_at DESC,po.created_at DESC LIMIT 500`).bind(...bindings).all<Row>();
    const latest=new Map<string,Row>();for(const row of rows.results){const key=`${row.presentation_id}:${row.establishment_code}:${row.branch_id??"unidentified"}`;if(!latest.has(key))latest.set(key,row);}
    const latestRows=[...latest.values()],today=new Date().toISOString().slice(0,10),toValue=(row:Row)=>{const content=row.content_quantity==null?null:Number(row.content_quantity),units=Number(row.units_per_package??1),comparable=content===null?null:toComparableQuantity(content*units,row.content_unit==null?null:String(row.content_unit)),base=row.shelf_price_minor==null?null:Number(row.shelf_price_minor),discount=row.discount_minor==null?null:Number(row.discount_minor),validUntil=row.valid_until==null||row.valid_until===""?null:String(row.valid_until);return{productId:String(row.product_id),productName:String(row.product_name),variantId:String(row.variant_id),brandId:row.brand_id==null?null:String(row.brand_id),brandName:row.brand_name==null?null:String(row.brand_name),variantName:row.variant_name==null?null:String(row.variant_name),recipient:row.recipient==null?null:String(row.recipient),presentationId:String(row.presentation_id),presentationName:row.presentation_name==null?null:String(row.presentation_name),contentQuantity:content,contentUnit:row.content_unit==null?null:String(row.content_unit),unitsPerPackage:units,establishmentCode:String(row.establishment_code),branchId:row.branch_id==null?null:String(row.branch_id),branchName:row.branch_name==null?null:String(row.branch_name),branchSpecific:row.branch_id!=null,observedAt:String(row.observed_at),validUntil,priceFreshness:validUntil&&validUntil>=today?"current_by_explicit_validity":validUntil?"expired":"historical_validity_unknown",shelfPriceMinor:base,discountMinor:discount,totalMinor:row.total_minor==null?null:Number(row.total_minor),taxMinor:row.tax_minor==null?null:Number(row.tax_minor),taxKnown:row.tax_minor!=null,taxTreatment:row.tax_treatment==null?null:String(row.tax_treatment),taxRateBps:row.tax_rate_bps==null?null:Number(row.tax_rate_bps),currency:String(row.currency),comparableQuantity:comparable?.value??null,comparableUnit:comparable?.group??null,shelfUnitPriceMinor:base!==null&&comparable?base/comparable.value:null,discountedUnitPriceMinor:base!==null&&discount!==null&&comparable?(base-discount)/comparable.value:null};};
    const observations=latestRows.map(toValue);
    const datedLatest=new Map<string,Row>();for(const row of rows.results){const key=`${row.presentation_id}:${row.establishment_code}:${row.branch_id??"unidentified"}:${String(row.observed_at).slice(0,10)}`;if(!datedLatest.has(key))datedLatest.set(key,row);}
    const dateRows=[...datedLatest.values()],packageComparisons=comparePackageSavings(dateRows.map((row)=>({productId:String(row.product_id),productName:String(row.product_name),variantId:String(row.variant_id),brandName:row.brand_name==null?null:String(row.brand_name),variantName:row.variant_name==null?null:String(row.variant_name),presentationId:String(row.presentation_id),establishmentCode:String(row.establishment_code),branchId:row.branch_id==null?null:String(row.branch_id),branchName:row.branch_name==null?null:String(row.branch_name),observedAt:String(row.observed_at),currency:String(row.currency),shelfPriceMinor:row.shelf_price_minor==null?null:Number(row.shelf_price_minor),discountMinor:row.discount_minor==null?null:Number(row.discount_minor),contentQuantity:row.content_quantity==null?null:Number(row.content_quantity),contentUnit:row.content_unit==null?null:String(row.content_unit),unitsPerPackage:row.units_per_package==null?null:Number(row.units_per_package)})));
    return {scope:"owner_private",observations,packageComparisons,comparison:{basis:"observaciones confirmadas agrupadas por presentación, establecimiento/sucursal y fecha; costo unitario normalizado solo cuando la unidad coincide",savingsCalculated:packageComparisons.length>0,packageSavingsRequireSameDate:true,packageSavingsRequireKnownDiscounts:true,savingsBeforeTax:true},stalePricesAreNotCurrent:true,validityPolicy:"Solo una vigencia explícita que cubra hoy permite etiquetar una observación como vigente; sin vigencia queda como historial."};
  };
  const listShoppingListsAndCarts = async (input: Record<string, unknown>) => {
    void input;
    const [lists,sessions]=await Promise.all([query("SELECT * FROM shopping_lists WHERE owner_id=? ORDER BY is_template DESC,updated_at DESC LIMIT 100").bind(ownerId).all<Row>(),query("SELECT * FROM shopping_sessions WHERE owner_id=? AND status IN ('active','completed') ORDER BY started_at DESC LIMIT 50").bind(ownerId).all<Row>()]);
    const listIds=lists.results.map((r)=>String(r.id));const listItems=listIds.length?await query(`SELECT li.*,p.name product_name FROM shopping_list_items li LEFT JOIN shopping_products p ON p.owner_id=li.owner_id AND p.id=li.product_id WHERE li.owner_id=? AND li.list_id IN (${listIds.map(()=>"?").join(",")}) ORDER BY li.order_index,li.created_at`).bind(ownerId,...listIds).all<Row>():{results:[] as Row[]};
    const sessionIds=sessions.results.map((r)=>String(r.id));const items=sessionIds.length?await query(`SELECT si.* FROM shopping_session_items si WHERE si.owner_id=? AND si.session_id IN (${sessionIds.map(()=>"?").join(",")}) ORDER BY si.created_at`).bind(ownerId,...sessionIds).all<Row>():{results:[] as Row[]};
    const totals=new Map<string,{count:number;known:number;unknown:number;subtotal:number;tax:number|null;discount:number|null;total:number|null}>();for(const session of sessions.results)totals.set(String(session.id),{count:0,known:0,unknown:0,subtotal:0,tax:0,discount:0,total:0});
    for(const row of items.results){const x=totals.get(String(row.session_id))!;x.count++;if(row.total_estimate_minor==null){x.unknown++;x.total=null;}else{x.known++;if(x.total!==null)x.total+=Number(row.total_estimate_minor);}if(row.shelf_price_minor!=null&&row.planned_quantity!=null)x.subtotal+=Number(row.shelf_price_minor)*Number(row.planned_quantity);if(row.tax_minor==null)x.tax=null;else if(x.tax!==null)x.tax+=Number(row.tax_minor);if(row.discount_minor==null)x.discount=null;else if(x.discount!==null)x.discount+=Number(row.discount_minor);}
    return {scope:"owner_private",lists:lists.results.map((r)=>({id:String(r.id),name:String(r.name),status:String(r.status),isTemplate:Number(r.is_template)===1,plannedFor:r.planned_for==null?null:String(r.planned_for),updatedAt:String(r.updated_at),items:listItems.results.filter((x)=>String(x.list_id)===String(r.id)).map((x)=>({id:String(x.id),productId:x.product_id==null?null:String(x.product_id),productName:x.product_name==null?String(x.requested_name):String(x.product_name),variantId:x.variant_id==null?null:String(x.variant_id),presentationId:x.presentation_id==null?null:String(x.presentation_id),quantity:x.planned_quantity==null?null:Number(x.planned_quantity),unit:x.unit==null?null:String(x.unit),status:String(x.status),establishmentCode:x.establishment_code==null?null:String(x.establishment_code),branchId:x.branch_id==null?null:String(x.branch_id)}))})),sessions:sessions.results.map((r)=>({id:String(r.id),listId:r.list_id==null?null:String(r.list_id),status:String(r.status),establishmentCode:r.establishment_code==null?null:String(r.establishment_code),branchId:r.branch_id==null?null:String(r.branch_id),startedAt:String(r.started_at),totals:totals.get(String(r.id))}))};
  };
  const previewShoppingImport = async (input: Record<string, unknown>) => {
    const items=Array.isArray(input.items)?input.items.slice(0,500):[],existing=await query("SELECT id,name,normalized FROM shopping_products WHERE owner_id=? AND active=1 ORDER BY name LIMIT 5000").bind(ownerId).all<Row>(),existingByName=new Map(existing.results.map((r)=>[String(r.normalized),{id:String(r.id),name:String(r.name)}])),preview:Record<string,unknown>[]=[],proposed=new Map<string,{name:string;sourceIndexes:number[];sourceNames:string[];aliases:Set<string>;preferences:Set<string>;suggestedVariants:Set<string>;sourceNotes:Set<string>;catalogMatch:{id:string;name:string}|null;fromGroup:boolean}>();let duplicates=0,groups=0;
    const addProposal=(name:string,index:number,sourceName:string,details:{aliases?:string[];preferences?:string[];suggestedVariants?:string[];sourceNotes?:string[];fromGroup?:boolean}={})=>{const key=normalizeShoppingText(name),prior=proposed.get(key);if(prior){if(!prior.sourceIndexes.includes(index)){prior.sourceIndexes.push(index);duplicates++;}if(!details.fromGroup)prior.sourceNames.push(sourceName);for(const term of details.aliases??[])prior.aliases.add(term);for(const term of details.preferences??[])prior.preferences.add(term);for(const term of details.suggestedVariants??[])prior.suggestedVariants.add(term);for(const note of details.sourceNotes??[])if(note)prior.sourceNotes.add(note);return{key,duplicateOfIndex:prior.sourceIndexes[0]};}const match=existingByName.get(key)??null;proposed.set(key,{name,sourceIndexes:[index],sourceNames:details.fromGroup?[]:[sourceName],aliases:new Set(details.aliases??[]),preferences:new Set(details.preferences??[]),suggestedVariants:new Set(details.suggestedVariants??[]),sourceNotes:new Set(details.sourceNotes??[]),catalogMatch:match,fromGroup:details.fromGroup===true});return{key,duplicateOfIndex:null};};
    for(const [index,item] of items.entries()){
      const sourceName=String((item as Record<string,unknown>)?.name??"").trim();if(!sourceName||sourceName.length>300)continue;
      const suggestion=suggestShoppingImport(sourceName);
      if(suggestion.groupChildren){groups++;const children=suggestion.groupChildren.map((child)=>{const proposal=addProposal(child.name,index,sourceName,{suggestedVariants:child.suggestedVariants,fromGroup:true});return{name:child.name,suggestedVariants:child.suggestedVariants,decision:proposal.duplicateOfIndex===null?"proposed_child":"possible_duplicate_child",duplicateOfIndex:proposal.duplicateOfIndex};});preview.push({index,sourceName,decision:"group_expansion_requires_review",children,applyExpansion:false});continue;}
      const sourceNotes=/\s[-–—]\s/u.test(sourceName)&&suggestion.sourceNote?[suggestion.sourceNote]:[];const proposal=addProposal(suggestion.proposedName,index,sourceName,{aliases:suggestion.aliases,preferences:suggestion.preferences,suggestedVariants:suggestion.suggestedVariants,sourceNotes});
      const candidate=proposed.get(proposal.key)!;
      preview.push({index,sourceName,proposedName:suggestion.proposedName,decision:proposal.duplicateOfIndex!==null?"possible_duplicate":candidate.catalogMatch?"match":"proposed_add_unclassified",duplicateOfIndex:proposal.duplicateOfIndex,catalogProductId:candidate.catalogMatch?.id??null,aliases:suggestion.aliases,preferences:suggestion.preferences,suggestedVariants:suggestion.suggestedVariants,sourceNote:suggestion.sourceNote,categoryId:null,brand:null,presentation:null,quantity:null,priceMinor:null,taxTreatment:null});
    }
    const proposedProducts=[...proposed.values()].map((candidate)=>({name:candidate.name,sourceIndexes:candidate.sourceIndexes,sourceNames:[...new Set(candidate.sourceNames)],aliases:[...candidate.aliases],preferences:[...candidate.preferences],suggestedVariants:[...candidate.suggestedVariants],sourceNotes:[...candidate.sourceNotes],catalogMatch:candidate.catalogMatch,decision:candidate.catalogMatch?"match":"proposed_add_unclassified",categoryId:null,brand:null,presentation:null,quantity:null,priceMinor:null,taxTreatment:null,includesGroupChildren:candidate.fromGroup}));
    const importItems=proposedProducts.map((item)=>({name:item.name,sourceNames:item.sourceNames,aliases:item.aliases,preferences:item.preferences,notes:item.sourceNotes.join("; "),variants:item.suggestedVariants.map((name)=>({name}))})),manifest=JSON.stringify(importItems),digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(manifest))),manifestHash=[...digest].map((value)=>value.toString(16).padStart(2,"0")).join(""),importBatches=Array.from({length:Math.ceil(importItems.length/10)},(_,index)=>({batchNumber:index+1,batchCount:Math.ceil(importItems.length/10),sourceKey:`shopping-import-${manifestHash.slice(0,20)}-${String(index+1).padStart(2,"0")}`,items:importItems.slice(index*10,(index+1)*10)}));
    return {scope:"owner_private",preview,proposedProducts,importBatches,summary:{sourceCount:preview.length,uniqueProductCandidates:proposedProducts.length,proposedNewProducts:proposedProducts.filter((item)=>item.decision==="proposed_add_unclassified").length,matches:proposedProducts.filter((item)=>item.decision==="match").length,possibleDuplicates:duplicates,groupsRequiringReview:groups,importBatchCount:importBatches.length,importBatchSize:10},safety:{preserveSourceNames:true,unknownValuesRemainNull:true,deduplicationIsOnlyAProposal:true,groupExpansionIsOnlyASuggestion:true,personalReferencesArePreferencesNotBrands:true,requiresHumanReviewAndProposalBeforeWrite:true,eachImportBatchRequiresSeparateProposalApproval:true}};
  };
  const findShoppingReceiptCandidates = async (input: Record<string, unknown>) => {
    const lines=Array.isArray(input.lines)?input.lines.slice(0,100):[];const results=[] as Record<string,unknown>[];
    for(const [index,value] of lines.entries()){
      const line=value as Record<string,unknown>,sourceText=String(line.sourceText??"").trim();if(!sourceText)continue;
      const found=await searchShoppingCatalog({query:sourceText}),candidates=(found as {candidates:Array<Record<string,unknown>>}).candidates;
      const ids=[...new Set(candidates.map((candidate)=>candidate.presentationId).filter((id):id is string=>typeof id==="string"))];
      const historical=ids.length?await query(`SELECT po.observed_at,po.establishment_code,po.branch_id,po.shelf_price_minor,po.currency,po.presentation_id FROM shopping_price_observations po WHERE po.owner_id=? AND po.presentation_id IN (${ids.map(()=>"?").join(",")}) ORDER BY po.observed_at DESC LIMIT 20`).bind(ownerId,...ids).all<Row>():{results:[] as Row[]};
      results.push({lineNumber:index+1,sourceText,quantity:line.quantity??null,unitPriceMinor:line.unitPriceMinor??null,candidates:candidates.slice(0,8),historicalPriceEvidence:historical.results.slice(0,8).map((r)=>({presentationId:String(r.presentation_id),establishmentCode:String(r.establishment_code),branchId:r.branch_id==null?null:String(r.branch_id),observedAt:String(r.observed_at),shelfPriceMinor:r.shelf_price_minor==null?null:Number(r.shelf_price_minor),currency:String(r.currency)})),resolution:"pending_confirmation"});
    }
    const headerTotal=input.headerTotalMinor==null?null:Number(input.headerTotalMinor),headerSubtotal=input.headerSubtotalMinor==null?null:Number(input.headerSubtotalMinor),headerDiscount=input.headerDiscountMinor==null?null:Number(input.headerDiscountMinor),headerTax=input.headerTaxMinor==null?null:Number(input.headerTaxMinor),paidTotal=input.paidTotalMinor==null?null:Number(input.paidTotalMinor),lineSum=results.every((r)=>{const line=lines[Number(r.lineNumber)-1] as Record<string,unknown>;return line.totalMinor!=null;})?results.reduce((sum,r)=>sum+Number((lines[Number(r.lineNumber)-1] as Record<string,unknown>).totalMinor),0):null,lineSubtotal=results.every((r)=>{const line=lines[Number(r.lineNumber)-1] as Record<string,unknown>;return line.subtotalMinor!=null;})?results.reduce((sum,r)=>sum+Number((lines[Number(r.lineNumber)-1] as Record<string,unknown>).subtotalMinor),0):null,lineDiscount=results.every((r)=>{const line=lines[Number(r.lineNumber)-1] as Record<string,unknown>;return line.discountMinor!=null;})?results.reduce((sum,r)=>sum+Number((lines[Number(r.lineNumber)-1] as Record<string,unknown>).discountMinor),0):null,lineTax=results.every((r)=>{const line=lines[Number(r.lineNumber)-1] as Record<string,unknown>;return line.taxMinor!=null;})?results.reduce((sum,r)=>sum+Number((lines[Number(r.lineNumber)-1] as Record<string,unknown>).taxMinor),0):null;
    const headerArithmetic=headerSubtotal!==null&&headerDiscount!==null&&headerTax!==null&&headerTotal!==null?headerSubtotal-headerDiscount+headerTax-headerTotal:null;
    return {scope:"owner_private",lines:results,totals:{lineCount:results.length,headerSubtotalMinor:headerSubtotal,headerDiscountMinor:headerDiscount,headerTaxMinor:headerTax,headerTotalMinor:headerTotal,paidTotalMinor:paidTotal,lineSubtotalMinor:lineSubtotal,lineDiscountMinor:lineDiscount,lineTaxMinor:lineTax,knownLineTotalMinor:lineSum,lineTotalDifferenceMinor:headerTotal!==null&&lineSum!==null?lineSum-headerTotal:null,headerArithmeticDifferenceMinor:headerArithmetic,linesMatchHeader:headerTotal!==null&&lineSum!==null&&Math.abs(lineSum-headerTotal)<=results.length,headerTotalsArithmeticCheck:headerArithmetic===null?"incomplete":Math.abs(headerArithmetic)<=1?"reconciles":"mismatch",readyToPersist:false},warnings:[...(lineSum===null?["Hay líneas sin importe total; la suma de líneas está incompleta."]:[]),...(results.some((r)=>Number((r.candidates as unknown[]).length)>1)?["Hay coincidencias múltiples; requieren confirmación antes de asociarlas."]:[]),...(headerArithmetic!==null&&Math.abs(headerArithmetic)>1?["Subtotal, descuento, impuesto y total del encabezado no concilian."]:[]),...(results.some((r)=>r.resolution!=="pending_confirmation")?["Una propuesta de lectura no reemplaza la confirmación humana."]:[])],imageStored:false,aggregateTaxAllocation:"no se distribuye un impuesto de encabezado a líneas individuales sin desglose confirmado"};
  };
  const getShoppingReconciliation = async (input: Record<string, unknown>) => {
    const receiptId=requiredId(input.receipt_id,"La factura");
    const receipt=await query("SELECT * FROM shopping_receipts WHERE id=? AND owner_id=?").bind(receiptId,ownerId).first<Row>();
    if(!receipt)throw new McpReadError("Factura no encontrada.","not_found");
    const distributionRevisionSelect=await hasColumn("finance_transactions","distribution_revision")?"t.distribution_revision":"'' AS distribution_revision";
    const [lines,links,reconciliationAudit]=await Promise.all([
      query("SELECT * FROM shopping_receipt_lines WHERE receipt_id=? AND owner_id=? ORDER BY line_number").bind(receiptId,ownerId).all<Row>(),
      query(`SELECT l.*,t.amount_minor transaction_amount,t.recharge_tax_minor transaction_tax,t.fee_minor transaction_fee,t.payment_method transaction_payment_method,${distributionRevisionSelect},t.updated_at transaction_updated_at,t.occurred_on,t.status transaction_status,t.type transaction_type,t.description transaction_description FROM shopping_finance_links l JOIN finance_transactions t ON t.id=l.transaction_id AND t.owner_id=l.owner_id WHERE l.receipt_id=? AND l.owner_id=? ORDER BY t.occurred_on,t.created_at`).bind(receiptId,ownerId).all<Row>(),
      query("SELECT metadata FROM audit_log WHERE owner_id=? AND entity_type='shopping_receipt' AND entity_id=? AND action='reconciled' ORDER BY occurred_at DESC LIMIT 1").bind(ownerId,receiptId).first<Row>(),
    ]);
    const lineRows=lines.results,paid=links.results.reduce((sum,row)=>sum+Number(row.amount_minor),0),total=receipt.total_minor==null?null:Number(receipt.total_minor);
    const allLineTotal=lineRows.length>0&&lineRows.every((row)=>row.total_minor!=null),sumLineTotal=allLineTotal?lineRows.reduce((sum,row)=>sum+Number(row.total_minor),0):null;
    const allLineSubtotal=lineRows.length>0&&lineRows.every((row)=>row.subtotal_minor!=null),sumLineSubtotal=allLineSubtotal?lineRows.reduce((sum,row)=>sum+Number(row.subtotal_minor),0):null;
    const allLineDiscount=lineRows.length>0&&lineRows.every((row)=>row.discount_minor!=null),sumLineDiscount=allLineDiscount?lineRows.reduce((sum,row)=>sum+Number(row.discount_minor),0):null;
    const allLineTax=lineRows.length>0&&lineRows.every((row)=>row.tax_minor!=null),sumLineTax=allLineTax?lineRows.reduce((sum,row)=>sum+Number(row.tax_minor),0):null;
    let auditMeta:Record<string,unknown>={};try{auditMeta=JSON.parse(String(reconciliationAudit?.metadata??"{}")) as Record<string,unknown>;}catch{}
    const headerSubtotal=receipt.subtotal_minor==null?null:Number(receipt.subtotal_minor),headerDiscount=receipt.discount_minor==null?null:Number(receipt.discount_minor),headerTax=receipt.tax_minor==null?null:Number(receipt.tax_minor),headerMath=headerSubtotal!==null&&headerDiscount!==null&&headerTax!==null&&total!==null?headerSubtotal-headerDiscount+headerTax-total:null;
    const unresolvedLines=lineRows.filter((row)=>row.resolution!=="confirmed").length;
    const aggregateTaxUnallocated=auditMeta.aggregateTaxUnallocated===true||headerTax!==null&&!allLineTax&&String(receipt.status)==="reconciled";
    const linksRows=links.results;
    let proposalReason="";
    if(String(receipt.status)!=="reconciled")proposalReason="La factura debe estar conciliada.";
    else if(lineRows.length<2)proposalReason="La propuesta requiere al menos dos líneas de factura.";
    else if(lineRows.length>50)proposalReason="La factura excede el máximo de 50 imputaciones por movimiento.";
    else if(aggregateTaxUnallocated)proposalReason="El impuesto agregado no tiene un desglose confirmado por línea.";
    else if(unresolvedLines>0||!allLineTotal)proposalReason="Hay líneas ambiguas o importes de línea sin confirmar.";
    else if(linksRows.length!==1)proposalReason=linksRows.length?"La factura está pagada desde varios movimientos; cada parte requiere revisión independiente.":"La factura no está vinculada a un movimiento bancario.";
    else {
      const link=linksRows[0],amount=Number(link.transaction_amount);
      if(String(link.transaction_type)!=="expense"||String(link.transaction_status)!=="confirmed")proposalReason="El movimiento vinculado no es un gasto vigente confirmado.";
      else if(Number(link.transaction_tax||0)!==0||Number(link.transaction_fee||0)!==0||String(link.transaction_payment_method)==="recharge")proposalReason="El movimiento incluye cargos financieros separados y necesita una conciliación específica.";
      else if(Number(link.amount_minor)!==amount||Number(sumLineTotal)!==amount||total!==amount)proposalReason="Los totales de factura, líneas y débito no coinciden exactamente.";
    }
    const candidate=linksRows.length===1?linksRows[0]:null;
    const distributionProposal={eligible:!proposalReason,reason:proposalReason||null,transactionId:!proposalReason&&candidate?String(candidate.transaction_id):null,transactionUpdatedAt:!proposalReason&&candidate?String(candidate.transaction_updated_at||""):null,distributionRevision:!proposalReason&&candidate?String(candidate.distribution_revision||""):null,bankAmountMinor:!proposalReason&&candidate?Number(candidate.transaction_amount):null,requiresManualFinancialClassification:true,shoppingCategoriesUsedAsBudgetCategories:false,createsFinanceTransaction:false,lines:!proposalReason?lineRows.map((row)=>({sourceLineId:String(row.id),sourceText:String(row.source_text),amountMinor:Number(row.total_minor),categoryId:null,conceptId:null,detail:`Factura ${String(receipt.invoice_id||receiptId)} · ${String(row.source_text)}`})):[]};
    return{scope:"owner_private",receipt:{id:String(receipt.id),status:String(receipt.status),invoiceId:receipt.invoice_id??null,establishmentCode:receipt.establishment_code??null,branchId:receipt.branch_id??null,occurredOn:receipt.occurred_on??null,currency:String(receipt.currency),subtotalMinor:headerSubtotal,discountMinor:headerDiscount,taxMinor:headerTax,totalMinor:total,paidTotalMinor:receipt.paid_total_minor==null?null:Number(receipt.paid_total_minor),fingerprintStrength:String(receipt.fingerprint_strength),sourceName:receipt.source_name??null},lines:lineRows.map((row)=>({id:String(row.id),lineNumber:Number(row.line_number),sourceText:String(row.source_text),resolution:String(row.resolution),confidence:String(row.confidence),candidateProductIds:JSON.parse(String(row.candidate_product_ids_json||"[]")) as string[],matchedProductId:row.matched_product_id??null,matchedVariantId:row.matched_variant_id??null,matchedPresentationId:row.matched_presentation_id??null,quantity:row.quantity==null?null:Number(row.quantity),unitPriceMinor:row.unit_price_minor==null?null:Number(row.unit_price_minor),subtotalMinor:row.subtotal_minor==null?null:Number(row.subtotal_minor),discountMinor:row.discount_minor==null?null:Number(row.discount_minor),taxMinor:row.tax_minor==null?null:Number(row.tax_minor),totalMinor:row.total_minor==null?null:Number(row.total_minor)})),payments:linksRows.map((row)=>({transactionId:String(row.transaction_id),description:String(row.transaction_description??""),amountMinor:Number(row.amount_minor),transactionAmountMinor:Number(row.transaction_amount),occurredOn:String(row.occurred_on),status:String(row.transaction_status),type:String(row.transaction_type)})),distributionProposal,reconciliation:{lineSubtotalMinor:sumLineSubtotal,lineDiscountMinor:sumLineDiscount,lineTaxMinor:sumLineTax,lineTotalMinor:sumLineTotal,lineTotalDifferenceMinor:total!==null&&sumLineTotal!==null?sumLineTotal-total:null,headerArithmeticDifferenceMinor:headerMath,unresolvedLines,aggregateTaxUnallocated,linkedPaidMinor:paid,receiptDeclaredPaidMinor:receipt.paid_total_minor==null?null:Number(receipt.paid_total_minor),receiptTotalMinor:total,unlinkedBillMinor:total===null?null:total-paid,fullyLinked:total!==null&&total===paid,noMovementCreated:true,financeTransactionsCreated:0}};
  };
  const paymentsForOccurrences = async (ids: string[]) => {
    if (!ids.length) return [] as Row[];
    return (await query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND t.obligation_occurrence_id IN (${ids.map(() => "?").join(",")}) ORDER BY t.occurred_on,t.created_at LIMIT 500`).bind(ownerId, ...ids).all<Row>()).results;
  };

  const searchTasks = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput);
    const search = cleanText(input.query);
    if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga.");
    const rows = await query("SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE t.user_id=? ORDER BY t.order_index,t.id").bind(shared, shared, shared).all<Row>();
    const allTasks = rows.results.map(mapTask);
    const organization = await organizationState(allTasks);
    const requestedMode = cleanText(input.organization_mode);
    if (requestedMode && !["active", "strict", "next_actions"].includes(requestedMode)) throw new McpReadError("Modo de organización inválido.");
    const mode = requestedMode === "active" || !requestedMode ? organization.mode : requestedMode as OrganizationMode;
    const profileId = optionalId(input.profile_id, "El perfil");
    const profile = organization.config.profiles[mode].find((entry) => entry.id === (profileId || (mode === organization.mode ? organization.config.activeProfileId[mode] : ""))) || organization.config.profiles[mode][0];
    const ranked = mode === organization.mode && profile.id === organization.profile.id ? organization.flat : (() => {
      const tree = organizeTaskTree({ tasks: allTasks as unknown as Task[], profile, mode, today: today(), financialAvailable: true });
      const values: typeof organization.flat = [];
      const visit = (nodes: typeof tree) => { for (const node of nodes) { values.push({ task: node.task as unknown as ReturnType<typeof mapTask>, reason: node.reason, metrics: node.metrics as unknown as Record<string, unknown> }); visit(node.children); } };
      visit(tree); return values;
    })();
    const status = cleanText(input.status) || profile.filter.status;
    if (!["open", "done", "all", "late"].includes(status)) throw new McpReadError("Estado de tarea inválido.");
    const includeArchived = input.include_archived === true;
    const showCompleted = typeof input.show_completed === "boolean" ? input.show_completed : profile.filter.showCompleted;
    const queryText = search.toLowerCase();
    const requestedArea = optionalId(input.area_id, "El área"), requestedProject = optionalId(input.project_id, "El proyecto"), requestedParent = optionalId(input.parent_id, "La tarea madre");
    const requestedPriority = optionalId(input.priority, "La prioridad"), requestedEffort = optionalId(input.effort, "La complejidad"), owner = cleanText(input.owner);
    if (owner.length > 160) throw new McpReadError("El responsable es demasiado largo.");
    const ranges: Array<[string, "startDate" | "scheduledDate" | "dueDate", "from" | "to", string]> = [["start_from", "startDate", "from", "El inicio"], ["start_to", "startDate", "to", "El inicio"], ["scheduled_from", "scheduledDate", "from", "La fecha programada"], ["scheduled_to", "scheduledDate", "to", "La fecha programada"], ["due_from", "dueDate", "from", "La fecha límite"], ["due_to", "dueDate", "to", "La fecha límite"]];
    const dateFilters = ranges.map(([key, field, direction, label]) => ({ field, direction, value: dateValue(input[key], label) })).filter((entry) => !!entry.value);
    const effectiveContext = new Map<string, { areaId: string | null; projectId: string | null }>();
    const byId = new Map(allTasks.map((task) => [task.id, task]));
    const contextFor = (task: ReturnType<typeof mapTask>) => {
      const cached = effectiveContext.get(task.id);
      if (cached) return cached;
      let context = { areaId: task.areaId, projectId: task.projectId };
      if (task.parentId && (!context.areaId || !context.projectId)) {
        const parent = byId.get(task.parentId);
        if (parent) { const inherited = contextFor(parent); context = { areaId: context.areaId || inherited.areaId, projectId: context.projectId || inherited.projectId }; }
      }
      effectiveContext.set(task.id, context);
      return context;
    };
    const favoritesOnly = typeof input.favorites_only === "boolean" ? input.favorites_only : profile.filter.favoritesOnly;
    if (favoritesOnly && !organization.ready) throw new McpReadError("Los favoritos personales no están disponibles hasta instalar la actualización de preferencias de tareas.");
    const areaIds = requestedArea ? [requestedArea] : profile.filter.areaIds, projectIds = requestedProject ? [requestedProject] : profile.filter.projectIds;
    const filtered = ranked.filter(({ task }) => {
      if (!includeArchived && task.archived) return false;
      if (status === "open" && task.done || status === "done" && !task.done || status === "late" && (task.done || !task.dueDate || task.dueDate >= today())) return false;
      if (status === "all" && !showCompleted && task.done) return false;
      const context = contextFor(task);
      if (areaIds.length && !areaIds.includes(context.areaId || "")) return false;
      if (projectIds.length && !projectIds.includes(context.projectId || "")) return false;
      if (requestedParent && task.parentId !== requestedParent) return false;
      if (requestedPriority && task.priority !== requestedPriority || requestedEffort && task.effort !== requestedEffort) return false;
      if (owner && !task.owner.toLowerCase().includes(owner.toLowerCase())) return false;
      if (dateFilters.some(({ field, direction, value }) => direction === "from" ? task[field] < value : task[field] > value)) return false;
      if (favoritesOnly && !organization.config.favorites.areaIds.includes(context.areaId || "") && !organization.config.favorites.projectIds.includes(context.projectId || "")) return false;
      if (queryText && ![task.title, task.description, task.owner, task.tags.join(" "), task.risk].some((value) => value.toLowerCase().includes(queryText))) return false;
      return true;
    });
    const legacySort = cleanText(input.sort);
    if (legacySort && !["manual", "updated_desc", "scheduled_asc", "due_asc"].includes(legacySort)) throw new McpReadError("Orden de tareas inválido.");
    const ordered = legacySort ? [...filtered].sort((a, b) => {
      if (legacySort === "updated_desc") return b.task.updatedAt.localeCompare(a.task.updatedAt) || a.task.order - b.task.order || a.task.id.localeCompare(b.task.id);
      if (legacySort === "scheduled_asc") return Number(!a.task.scheduledDate) - Number(!b.task.scheduledDate) || a.task.scheduledDate.localeCompare(b.task.scheduledDate) || a.task.scheduledStartTime.localeCompare(b.task.scheduledStartTime) || a.task.order - b.task.order || a.task.id.localeCompare(b.task.id);
      if (legacySort === "due_asc") return Number(!a.task.dueDate) - Number(!b.task.dueDate) || a.task.dueDate.localeCompare(b.task.dueDate) || a.task.order - b.task.order || a.task.id.localeCompare(b.task.id);
      return a.task.order - b.task.order || b.task.updatedAt.localeCompare(a.task.updatedAt) || a.task.id.localeCompare(b.task.id);
    }) : filtered;
    const selected = ordered.slice(offset, offset + limit), items = selected.map(({ task, reason, metrics }, index) => ({ ...task, organization: { mode, profileId: profile.id, rank: offset + index + 1, reason: legacySort ? `Orden explícito solicitado: ${legacySort}.` : reason, metrics: legacySort ? null : metrics, source: legacySort ? "requested_sort" : "saved_profile" } }));
    const summaries = await taskFinancialSummaries(selected.map((entry) => entry.task as unknown as Task));
    return { scope: "shared_household", filters: { query: search, status, includeArchived, areaIds, projectIds, favoritesOnly, organizationMode: mode, profileId: profile.id }, organization: { preferencesAvailable: organization.ready, mode, profileId: profile.id, profileName: profile.name, sort: legacySort || null }, items: items.map((task) => ({ ...task, taskFinancialSummary: summaries.get(task.id) })), page: pagination(offset, limit, items.length, filtered.length) };
  };

  const listTaskRelations = async (input: Record<string, unknown>) => {
    const taskId = requiredId(input.task_id, "La tarea");
    const relation = cleanText(input.relation) || "children";
    if (!["children", "dependencies", "notes", "movements", "hierarchy"].includes(relation)) throw new McpReadError("Relación de tarea inválida.");
    const { limit, offset } = page(input as PageInput);
    const taskRows = await query("SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE t.user_id=? ORDER BY t.order_index,t.id").bind(shared, shared, shared).all<Row>();
    const byId = new Map(taskRows.results.map((row) => [String(row.id), row]));
    const all = taskRows.results.map(mapTask);
    const organization = await organizationState(all);
    const root = byId.get(taskId);
    if (!root) throw new McpReadError("Tarea no encontrada en el espacio compartido.", "not_found");
    if (relation === "hierarchy") {
      const mapped = new Map(all.map((task) => [task.id, task]));
      const withContext = (task: ReturnType<typeof mapTask>) => {
        let cursor = task;
        let area = task.areaId;
        let project = task.projectId;
        const seen = new Set<string>([task.id]);
        while (cursor.parentId && (!area || !project)) {
          if (seen.has(cursor.parentId)) break;
          seen.add(cursor.parentId);
          const parent = mapped.get(cursor.parentId);
          if (!parent) break;
          area ||= parent.areaId;
          project ||= parent.projectId;
          cursor = parent;
        }
        return { ...task, inheritedAreaId: task.areaId ? null : area, inheritedProjectId: task.projectId ? null : project, effectiveAreaId: area, effectiveProjectId: project };
      };
      const ancestors: Array<Record<string, unknown>> = [];
      let parentId = nullableString(root.parent_id);
      const seen = new Set<string>([taskId]);
      while (parentId) {
        if (seen.has(parentId)) break;
        seen.add(parentId);
        const parent = mapped.get(parentId);
        if (!parent) break;
        ancestors.unshift(withContext(parent));
        parentId = parent.parentId;
      }
      const descendants: Array<{ task: ReturnType<typeof mapTask>; depth: number }> = [];
      const queue: Array<{ id: string; depth: number }> = [{ id: taskId, depth: 0 }];
      while (queue.length) {
        const current = queue.shift()!;
        for (const child of organization.children.get(current.id) || []) {
          descendants.push({ task: child as unknown as ReturnType<typeof mapTask>, depth: current.depth + 1 });
          queue.push({ id: child.id, depth: current.depth + 1 });
        }
      }
      const selected = descendants.slice(offset, offset + limit).map(({ task, depth }) => ({ ...withContext(task), depth }));
      const discrepancies = taskDateDiscrepancies(all).filter((issue) => issue.parentId === taskId || issue.childId === taskId);
      return { scope: "shared_household", taskId, relation, ancestors, items: selected, dateDiscrepancies: discrepancies.filter((issue) => issue.parentId === taskId || issue.childId === taskId), page: pagination(offset, limit, selected.length, descendants.length) };
    }
    if (relation === "dependencies") {
      const ids = jsonStrings(root.dependencies);
      const selected = ids.slice(offset, offset + limit);
      const rows = selected.map((id) => byId.get(id)).filter((row): row is Row => !!row);
      const rowsById = new Map(rows.map((row) => [String(row.id), row]));
      const items = selected.map((id) => { const row = rowsById.get(id); return row ? { id, title: String(row.title), done: bool(row.done), archived: bool(row.archived), priority: String(row.priority || "P"), dueDate: String(row.due_date || ""), missing: false } : { id, title: null, done: null, archived: null, priority: null, dueDate: null, missing: true }; });
      return { scope: "shared_household", taskId, relation, items, page: pagination(offset, limit, items.length, ids.length) };
    }
    const table = relation === "children" ? "home_tasks" : relation === "notes" ? "home_notes" : "home_movements";
    const where = relation === "children" ? "parent_id=? AND user_id=?" : "task_id=? AND user_id=?";
    const total = relation === "children" ? (organization.children.get(taskId) || []).length : countOf(await query(`SELECT COUNT(*) total FROM ${table} WHERE ${where}`).bind(taskId, shared).first<{ total: number }>());
    if (relation === "children") {
      const items = (organization.children.get(taskId) || []).slice(offset, offset + limit);
      return { scope: "shared_household", taskId, relation, items, page: pagination(offset, limit, items.length, total) };
    }
    const select = relation === "notes" ? "id,text,author,created_at,updated_at" : "id,amount,description,date,created_at";
    const order = relation === "notes" ? "created_at DESC" : "date DESC,created_at DESC";
    const rows = await query(`SELECT ${select} FROM ${table} WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(taskId, shared, limit, offset).all<Row>();
    const items = rows.results.map((row) => relation === "notes" ? { id: String(row.id), text: String(row.text), author: String(row.author || ""), createdAt: String(row.created_at), updatedAt: String(row.updated_at) } : { id: String(row.id), amount: Number(row.amount || 0), description: String(row.description || ""), date: String(row.date), createdAt: String(row.created_at) });
    return { scope: "shared_household", taskId, relation, items, page: pagination(offset, limit, items.length, total) };
  };

  const getTask = async (input: Record<string, unknown>) => {
    const taskId = requiredId(input.task_id, "La tarea");
    const { limit, offset } = page(input as PageInput);
    const rows = await query("SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE t.user_id=? ORDER BY t.order_index,t.id").bind(shared, shared, shared).all<Row>();
    const tasks = rows.results.map(mapTask);
    const organization = await organizationState(tasks);
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const task = byId.get(taskId);
    if (!task) throw new McpReadError("Tarea no encontrada en el espacio compartido.", "not_found");
    const withContext = (value: ReturnType<typeof mapTask>) => {
      let cursor = value;
      let area = value.areaId;
      let project = value.projectId;
      const seen = new Set<string>([value.id]);
      while (cursor.parentId && (!area || !project)) {
        if (seen.has(cursor.parentId)) break;
        seen.add(cursor.parentId);
        const parent = byId.get(cursor.parentId);
        if (!parent) break;
        area ||= parent.areaId;
        project ||= parent.projectId;
        cursor = parent;
      }
      return { ...value, inheritedAreaId: value.areaId ? null : area, inheritedProjectId: value.projectId ? null : project, effectiveAreaId: area, effectiveProjectId: project };
    };
    const ancestors: Array<Record<string, unknown>> = [];
    let parentId = task.parentId;
    const seen = new Set<string>([taskId]);
    while (parentId) {
      if (seen.has(parentId)) break;
      seen.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      ancestors.unshift(withContext(parent));
      parentId = parent.parentId;
    }
    const directChildren = organization.children.get(taskId) || [];
    const descendants: Array<{ task: ReturnType<typeof mapTask>; depth: number }> = [];
    const queue: Array<{ id: string; depth: number }> = [{ id: taskId, depth: 0 }];
    while (queue.length) {
      const current = queue.shift()!;
      for (const child of organization.children.get(current.id) || []) {
        descendants.push({ task: child as unknown as ReturnType<typeof mapTask>, depth: current.depth + 1 });
        queue.push({ id: child.id, depth: current.depth + 1 });
      }
    }
    const selectedDescendants = descendants.slice(offset, offset + limit).map(({ task: child, depth }) => ({ ...withContext(child), depth }));
    const taskTax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(recharge_tax_minor,0)" : "0";
    const [noteCount, movementCount, financial] = await Promise.all([
      query("SELECT COUNT(*) total FROM home_notes WHERE task_id=? AND user_id=?").bind(taskId, shared).first<{ total: number }>(),
      query("SELECT COUNT(*) total FROM home_movements WHERE task_id=? AND user_id=?").bind(taskId, shared).first<{ total: number }>(),
      query(`SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN type='expense' AND status='confirmed' THEN amount_minor+COALESCE(fee_minor,0)+${taskTax} ELSE 0 END),0) spent_minor,MAX(occurred_on) latest_on FROM finance_transactions WHERE owner_id=? AND task_id=?`).bind(ownerId, taskId).first<Row>(),
    ]);
    const [notesResult, movementResult] = await Promise.all([
      query("SELECT id,text,author,created_at,updated_at FROM home_notes WHERE task_id=? AND user_id=? ORDER BY created_at DESC LIMIT 20 OFFSET 0").bind(taskId, shared).all<Row>(),
      query("SELECT id,amount,description,date,created_at FROM home_movements WHERE task_id=? AND user_id=? ORDER BY date DESC,created_at DESC LIMIT 20 OFFSET 0").bind(taskId, shared).all<Row>(),
    ]);
    const dependencyIds = task.dependencyIds;
    const dependencies = dependencyIds.slice(0, MAX_DETAIL_ITEMS).map((id) => { const value = byId.get(id); return value ? { id, title: value.title, done: value.done, archived: value.archived, missing: false } : { id, title: null, done: null, archived: null, missing: true }; });
    const dateDiscrepancies = taskDateDiscrepancies(tasks).filter((issue) => issue.parentId === taskId || issue.childId === taskId);
    const notes = notesResult.results.map((row) => ({ id: String(row.id), text: String(row.text), author: String(row.author || ""), createdAt: String(row.created_at), updatedAt: String(row.updated_at) }));
    const movements = movementResult.results.map((row) => ({ id: String(row.id), amount: Number(row.amount || 0), description: String(row.description || ""), date: String(row.date), createdAt: String(row.created_at) }));
    const financialSummary = (await taskFinancialSummaries([task])).get(taskId);
    const organizationNode = organization.nodeById.get(taskId);
    return { scope: "shared_household", task: { ...withContext(task), dateDiscrepancies, taskFinancialSummary: financialSummary, organization: organizationNode ? { mode: organization.mode, profileId: organization.profile.id, profileName: organization.profile.name, rank: organization.flat.findIndex((entry) => entry.task.id === taskId) + 1, reason: organizationNode.reason, metrics: organizationNode.metrics } : null }, relationships: { parent: ancestors.at(-1) || null, ancestors, children: directChildren.slice(0, MAX_DETAIL_ITEMS).map((child) => withContext(child as unknown as ReturnType<typeof mapTask>)), descendants: selectedDescendants, dependencies, notes, movements, pagination: { children: pagination(0, MAX_DETAIL_ITEMS, Math.min(directChildren.length, MAX_DETAIL_ITEMS), directChildren.length), descendants: pagination(offset, limit, selectedDescendants.length, descendants.length), dependencies: pagination(0, MAX_DETAIL_ITEMS, dependencies.length, dependencyIds.length), notes: pagination(0, 20, notes.length, countOf(noteCount)), movements: pagination(0, 20, movements.length, countOf(movementCount)) } }, ownerFinancialSummary: { transactionCount: Number(financial?.total || 0), spentMinor: financialSummary?.availability === "available" ? financialSummary.executedMinor : Number(financial?.spent_minor || 0), latestMovementOn: nullableString(financial?.latest_on) } };
  };

  const listAreas = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const search = cleanText(input.query); const clauses = ["a.scope_id=?"]; const bindings: unknown[] = [shared]; if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("(instr(lower(a.name),lower(?))>0 OR instr(lower(a.color),lower(?))>0)"); const like = search; bindings.push(like, like); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM home_areas a WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT a.*,(SELECT COUNT(*) FROM home_projects p WHERE p.scope_id=a.scope_id AND p.area_id=a.id) project_count,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=a.scope_id AND t.area_id=a.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.area_id=a.id) event_count FROM home_areas a WHERE ${where} ORDER BY a.order_index,a.name LIMIT ? OFFSET ?`).bind(ownerId, ...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapArea); return { scope: "shared_household", items, page: pagination(offset, limit, items.length, total) }; };

  const listProjects = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["p.scope_id=?"]; const bindings: unknown[] = [shared]; const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); const like = search; clauses.push("(instr(lower(p.name),lower(?))>0 OR instr(lower(p.description),lower(?))>0)"); bindings.push(like, like); } const areaId = optionalId(input.area_id, "El área"); if (areaId) { clauses.push("p.area_id=?"); bindings.push(areaId); } const status = cleanText(input.status); if (status) { clauses.push("p.status=?"); bindings.push(status); } const startFrom = dateValue(input.start_from, "El inicio"); const startTo = dateValue(input.start_to, "El inicio"); const targetFrom = dateValue(input.target_from, "La fecha objetivo"); const targetTo = dateValue(input.target_to, "La fecha objetivo"); if (startFrom) { clauses.push("p.start_date>=?"); bindings.push(startFrom); } if (startTo) { clauses.push("p.start_date<=?"); bindings.push(startTo); } if (targetFrom) { clauses.push("p.target_date>=?"); bindings.push(targetFrom); } if (targetTo) { clauses.push("p.target_date<=?"); bindings.push(targetTo); } const projectTax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(t.recharge_tax_minor,0)" : "0"; const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM home_projects p WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT p.*,a.name area_name,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=p.scope_id AND t.project_id=p.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.project_id=p.id) event_count,(SELECT COALESCE(SUM(t.amount_minor+${projectTax}),0) FROM finance_transactions t WHERE t.owner_id=? AND t.project_id=p.id AND t.type='expense' AND t.status='confirmed' AND t.occurred_on<=?) spent_minor FROM home_projects p LEFT JOIN home_areas a ON a.id=p.area_id AND a.scope_id=p.scope_id WHERE ${where} ORDER BY CASE WHEN p.status='active' THEN 0 ELSE 1 END,p.name LIMIT ? OFFSET ?`).bind(ownerId, ownerId, today(), ...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapProject); return { scope: "shared_household", items, page: pagination(offset, limit, items.length, total) }; };

  const getArea = async (input: Record<string, unknown>) => { const id = requiredId(input.area_id, "El área"); const row = await query("SELECT a.*,(SELECT COUNT(*) FROM home_projects p WHERE p.scope_id=a.scope_id AND p.area_id=a.id) project_count,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=a.scope_id AND t.area_id=a.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.area_id=a.id) event_count FROM home_areas a WHERE a.id=? AND a.scope_id=?").bind(ownerId, id, shared).first<Row>(); if (!row) throw new McpReadError("Área no encontrada.", "not_found"); const [projects, tasks] = await Promise.all([listProjects({ area_id: id, limit: 50 }), searchTasks({ area_id: id, status: "all", include_archived: true, limit: 50 })]); return { scope: "shared_household", area: mapArea(row), relationships: { projects, tasks } }; };
  const getProject = async (input: Record<string, unknown>) => { const id = requiredId(input.project_id, "El proyecto"); const projectTax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(t.recharge_tax_minor,0)" : "0"; const row = await query(`SELECT p.*,a.name area_name,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=p.scope_id AND t.project_id=p.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.project_id=p.id) event_count,(SELECT COALESCE(SUM(t.amount_minor+${projectTax}),0) FROM finance_transactions t WHERE t.owner_id=? AND t.project_id=p.id AND t.type='expense' AND t.status='confirmed' AND t.occurred_on<=?) spent_minor FROM home_projects p LEFT JOIN home_areas a ON a.id=p.area_id AND a.scope_id=p.scope_id WHERE p.id=? AND p.scope_id=?`).bind(ownerId, ownerId, today(), id, shared).first<Row>(); if (!row) throw new McpReadError("Proyecto no encontrado.", "not_found"); const [tasks, events] = await Promise.all([searchTasks({ project_id: id, status: "all", include_archived: true, limit: 50 }), listCalendarEvents({ project_id: id, limit: 50 })]); return { scope: "shared_household", project: mapProject(row), relationships: { tasks, events } }; };

  const listCalendarEvents = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["e.owner_id=?"]; const bindings: unknown[] = [ownerId]; const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); const like = search; clauses.push("(instr(lower(e.title),lower(?))>0 OR instr(lower(e.description),lower(?))>0 OR instr(lower(e.location),lower(?))>0 OR instr(lower(e.notes),lower(?))>0)"); bindings.push(like, like, like, like); } const dateFrom = dateValue(input.date_from, "La fecha inicial"); const dateTo = dateValue(input.date_to, "La fecha final"); if (dateFrom) { clauses.push("e.end_date>=?"); bindings.push(dateFrom); } if (dateTo) { clauses.push("e.start_date<=?"); bindings.push(dateTo); } if (dateFrom && dateTo && dateFrom > dateTo) throw new McpReadError("La fecha inicial no puede ser posterior a la final."); const areaId = optionalId(input.area_id, "El área"); const projectId = optionalId(input.project_id, "El proyecto"); const taskId = optionalId(input.task_id, "La tarea"); if (areaId) { clauses.push("e.area_id=?"); bindings.push(areaId); } if (projectId) { clauses.push("e.project_id=?"); bindings.push(projectId); } if (taskId) { clauses.push("e.linked_task_id=?"); bindings.push(taskId); } const status = cleanText(input.status); if (status) { clauses.push("e.status=?"); bindings.push(status); } if (input.include_cancelled !== true) clauses.push("e.status!='cancelled'"); const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM calendar_events e WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT e.*,a.name area_name,p.name project_name,t.title task_title FROM calendar_events e LEFT JOIN home_areas a ON a.id=e.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=e.project_id AND p.scope_id=? LEFT JOIN home_tasks t ON t.id=e.linked_task_id AND t.user_id=? WHERE ${where} ORDER BY e.start_date,e.start_time,e.title LIMIT ? OFFSET ?`).bind(shared, shared, shared, ...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapEvent); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };
  const getCalendarEvent = async (input: Record<string, unknown>) => { const id = requiredId(input.event_id, "El evento"); const row = await query("SELECT e.*,a.name area_name,p.name project_name,t.title task_title FROM calendar_events e LEFT JOIN home_areas a ON a.id=e.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=e.project_id AND p.scope_id=? LEFT JOIN home_tasks t ON t.id=e.linked_task_id AND t.user_id=? WHERE e.id=? AND e.owner_id=?").bind(shared, shared, shared, id, ownerId).first<Row>(); if (!row) throw new McpReadError("Evento no encontrado.", "not_found"); return { scope: "owner_private", event: mapEvent(row) }; };
  const getAgenda = async (input: Record<string, unknown>) => {
    const from = dateValue(input.date_from, "La fecha inicial") || today();
    const to = dateValue(input.date_to, "La fecha final") || from;
    if (from > to) throw new McpReadError("La fecha inicial no puede ser posterior a la final.");
    const limit = Math.min(50, Math.max(1, Number.isInteger(input.limit) ? Number(input.limit) : 20));
    const includeHistory = input.include_history === true;
    const tasksEnabled = input.include_tasks !== false;
    const eventsEnabled = input.include_events !== false;
    const obligationsEnabled = input.include_obligations !== false;
    const taskWhere = "t.user_id=? AND t.archived=0 AND ((t.scheduled_date>=? AND t.scheduled_date<=?) OR (t.scheduled_date='' AND t.due_date>=? AND t.due_date<=?))";
    const eventWhere = `e.owner_id=? AND ${includeHistory ? "1=1" : "e.status!='cancelled'"} AND e.end_date>=? AND e.start_date<=?`;
    const taskTotal = tasksEnabled ? countOf(await query(`SELECT COUNT(*) total FROM home_tasks t WHERE ${taskWhere}`).bind(shared, from, to, from, to).first<{ total: number }>()) : 0;
    const eventTotal = eventsEnabled ? countOf(await query(`SELECT COUNT(*) total FROM calendar_events e WHERE ${eventWhere}`).bind(ownerId, from, to).first<{ total: number }>()) : 0;
    const obligationWhere = `x.owner_id=? AND x.due_date>=? AND x.due_date<=?${includeHistory ? "" : " AND x.status!='cancelled'"}`;
    const obligationTotal = obligationsEnabled ? countOf(await query(`SELECT COUNT(*) total FROM finance_obligation_occurrences x WHERE ${obligationWhere}`).bind(ownerId, from, to).first<{ total: number }>()) : 0;
    const tasks = tasksEnabled ? (await query(`SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE ${taskWhere} ORDER BY CASE WHEN t.scheduled_date='' THEN t.due_date ELSE t.scheduled_date END,t.scheduled_start_time,t.order_index LIMIT ?`).bind(shared, shared, shared, from, to, from, to, limit).all<Row>()).results.map((row) => ({ ...mapTask(row), agendaStatus: bool(row.done) ? "completed" : "pending", dateBasis: row.scheduled_date ? "scheduled" : "due" })) : [];
    const events = eventsEnabled ? (await query(`SELECT e.*,a.name area_name,p.name project_name,t.title task_title FROM calendar_events e LEFT JOIN home_areas a ON a.id=e.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=e.project_id AND p.scope_id=? LEFT JOIN home_tasks t ON t.id=e.linked_task_id AND t.user_id=? WHERE ${eventWhere} ORDER BY e.start_date,e.start_time,e.title LIMIT ?`).bind(shared, shared, shared, ownerId, from, to, limit).all<Row>()).results.map((row) => ({ ...mapEvent(row), agendaStatus: String(row.status) === "cancelled" ? "cancelled" : String(row.status) === "completed" ? "completed" : "pending", dateBasis: "event" })) : [];
    const obligationRows = obligationsEnabled ? (await query(`SELECT x.*,f.title obligation_title,f.kind obligation_kind,f.active obligation_active,f.income_payment_mode,f.expense_payment_mode,f.stopped_from_month FROM finance_obligation_occurrences x JOIN finance_obligations f ON f.id=x.obligation_id AND f.owner_id=x.owner_id WHERE ${obligationWhere} ORDER BY x.due_date,f.title LIMIT ?`).bind(ownerId, from, to, limit).all<Row>()).results : [];
    const obligations = obligationRows.map((row) => ({ ...mapOccurrence(row), agendaStatus: String(row.status), dateBasis: "obligation_due" }));
    const history: Array<Record<string, unknown>> = [];
    if (includeHistory && tasksEnabled) {
      const historyStart = localMidnightUtc(from);
      const historyEnd = localMidnightUtc(nextDate(to));
      const historicalTasks = await query("SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE t.user_id=? AND t.archived=0 AND ((t.completed_at>=? AND t.completed_at<?) OR (length(t.completed_at)=10 AND t.completed_at BETWEEN ? AND ?) OR (t.created_at>=? AND t.created_at<?)) ORDER BY COALESCE(NULLIF(t.completed_at,''),t.created_at),t.order_index LIMIT ?").bind(shared, shared, shared, historyStart, historyEnd, from, to, historyStart, historyEnd, limit).all<Row>();
      for (const row of historicalTasks.results) {
        const completedOn = localActivityDate(row.completed_at); const createdOn = localActivityDate(row.created_at);
        if (completedOn >= from && completedOn <= to) history.push({ type: "task", id: String(row.id), title: String(row.title), date: completedOn, status: "completed", activity: "completed" });
        if (createdOn >= from && createdOn <= to) history.push({ type: "task", id: String(row.id), title: String(row.title), date: createdOn, status: bool(row.done) ? "completed" : "pending", activity: "created" });
      }
    }
    for (const event of events) if (["cancelled", "completed"].includes(String(event.status))) history.push({ type: "event", id: String(event.id), title: String(event.title), date: String(event.startDate), status: event.status, activity: event.status });
    for (const occurrence of obligations) if (["paid", "cancelled"].includes(String(occurrence.status))) history.push({ type: "obligation", id: String(occurrence.id), obligationId: String(occurrence.obligationId), title: String(occurrence.obligationTitle || ""), date: String(occurrence.dueDate), status: occurrence.status, activity: occurrence.status });
    if (includeHistory && obligationsEnabled) {
      const paidToday = await query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND t.obligation_occurrence_id IS NOT NULL AND t.occurred_on>=? AND t.occurred_on<=? ORDER BY t.occurred_on,t.created_at LIMIT ?`).bind(ownerId, from, to, limit).all<Row>();
      for (const payment of paidToday.results) history.push({ type: "obligation_payment", id: String(payment.id), occurrenceId: nullableString(payment.obligation_occurrence_id), obligationId: nullableString(payment.obligation_id), title: nullableString(payment.obligation_title), date: String(payment.occurred_on), status: String(payment.status), activity: "payment", transaction: mapTransaction(payment) });
    }
    const pendingItems = [
      ...tasks.filter((item) => item.agendaStatus === "pending").map((item) => ({ type: "task", id: item.id, title: item.title, date: item.scheduledDate || item.dueDate, status: item.agendaStatus })),
      ...events.filter((item) => item.agendaStatus === "pending").map((item) => ({ type: "event", id: item.id, title: item.title, date: item.startDate, status: item.agendaStatus })),
      ...obligations.filter((item) => ["pending", "partial"].includes(String(item.status))).map((item) => ({ type: "obligation", id: item.id, obligationId: item.obligationId, title: item.obligationTitle, date: item.dueDate, status: item.status })),
    ];
    return { scope: "owner_private", dateFrom: from, dateTo: to, items: { tasks, events, obligations }, pendingItems, historyItems: history, includeHistory, taskPage: pagination(0, limit, tasks.length, taskTotal), eventPage: pagination(0, limit, events.length, eventTotal), obligationPage: pagination(0, limit, obligations.length, obligationTotal), note: "Los elementos pendientes de la cuadrícula se entregan por separado del historial de actividad. Las recurrencias de eventos no se materializan como filas persistentes." };
  };

  const listAccounts = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput); const includeArchived = input.include_archived === true; const asOf = dateValue(input.as_of, "La fecha de corte") || today(); const clauses = ["a.owner_id=?"]; const bindings: unknown[] = [ownerId]; if (!includeArchived) clauses.push("a.archived=0"); const where = clauses.join(" AND ");
    const tax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(t.recharge_tax_minor,0)" : "0";
    const total = countOf(await query(`SELECT COUNT(*) total FROM finance_accounts a WHERE ${where}`).bind(...bindings).first<{ total: number }>());
    const rows = await query(`SELECT a.*,a.opening_balance_minor+COALESCE(SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='expense' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)+${tax}) WHEN t.type='adjustment' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='transfer' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='transfer' AND t.destination_account_id=a.id THEN t.amount_minor ELSE 0 END),0) balance_minor FROM finance_accounts a LEFT JOIN finance_transactions t ON t.owner_id=a.owner_id AND t.status='confirmed' AND t.occurred_on>=a.opening_balance_date AND t.occurred_on<=? AND (t.account_id=a.id OR t.destination_account_id=a.id) WHERE ${where} GROUP BY a.id ORDER BY a.archived,a.name LIMIT ? OFFSET ?`).bind(asOf, ...bindings, limit, offset).all<Row>();
    const items = rows.results.map((row) => mapAccount(row, asOf, input.include_sensitive_details === true)); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) };
  };
  const getAccount = async (input: Record<string, unknown>) => {
    const id = requiredId(input.account_id, "La cuenta"); const asOf = dateValue(input.as_of, "La fecha de corte") || today(); const tax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(t.recharge_tax_minor,0)" : "0";
    const row = await query(`SELECT a.*,a.opening_balance_minor+COALESCE(SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='expense' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)+${tax}) WHEN t.type='adjustment' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='transfer' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='transfer' AND t.destination_account_id=a.id THEN t.amount_minor ELSE 0 END),0) balance_minor FROM finance_accounts a LEFT JOIN finance_transactions t ON t.owner_id=a.owner_id AND t.status='confirmed' AND t.occurred_on>=a.opening_balance_date AND t.occurred_on<=? AND (t.account_id=a.id OR t.destination_account_id=a.id) WHERE a.id=? AND a.owner_id=? GROUP BY a.id`).bind(asOf, id, ownerId).first<Row>(); if (!row) throw new McpReadError("Cuenta no encontrada.", "not_found"); const transactions = await searchTransactions({ account_id: id, include_voided: true, limit: 50 }); return { scope: "owner_private", account: mapAccount(row, asOf, input.include_sensitive_details === true), relationships: { transactions } };
  };
  const listCategories = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["c.owner_id=?"]; const bindings: unknown[] = [ownerId]; const kind = cleanText(input.kind); const search = cleanText(input.query); if (kind) { clauses.push("c.kind=?"); bindings.push(kind); } if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("instr(lower(c.name),lower(?))>0"); bindings.push(search); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_categories c WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT c.*,(SELECT COUNT(*) FROM finance_transactions t WHERE t.owner_id=c.owner_id AND (t.category_id=c.id OR t.fee_category_id=c.id)) transaction_count,(SELECT COUNT(*) FROM finance_budgets b WHERE b.owner_id=c.owner_id AND b.category_id=c.id) budget_count,(SELECT COUNT(*) FROM finance_obligations o WHERE o.owner_id=c.owner_id AND o.category_id=c.id) obligation_count,(SELECT COUNT(*) FROM finance_goals g WHERE g.owner_id=c.owner_id AND g.category_id=c.id) goal_count FROM finance_categories c WHERE ${where} ORDER BY c.kind,c.name LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapCategory); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };
  const listConcepts = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput); const search = cleanText(input.query); const clauses = ["c.owner_id=?"]; const bindings: unknown[] = [ownerId];
    if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("instr(lower(c.concept),lower(?))>0"); bindings.push(search); }
    const where = clauses.join(" AND ");
    const [total, rows, catalogReady, relationsReady] = await Promise.all([
      query(`SELECT COUNT(*) total FROM finance_concepts c WHERE ${where}`).bind(...bindings).first<{ total: number }>(),
      query(`SELECT c.* FROM finance_concepts c WHERE ${where} ORDER BY c.concept COLLATE NOCASE LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(),
      hasColumn("finance_concepts", "active"),
      hasColumn("finance_concept_categories", "concept_id"),
    ]);
    const relations = relationsReady ? await query("SELECT r.concept_id,r.category_id,r.active,c.name category_name FROM finance_concept_categories r LEFT JOIN finance_categories c ON c.id=r.category_id AND c.owner_id=r.owner_id WHERE r.owner_id=? ORDER BY c.name,r.category_id").bind(ownerId).all<Row>() : { results: [] as Row[] };
    const items = rows.results.map((row) => {
      const categoryRelations = relations.results.filter((link) => String(link.concept_id) === String(row.id)).map((link) => ({ categoryId: String(link.category_id), categoryName: nullableString(link.category_name), active: bool(link.active) }));
      return { id: String(row.id), concept: String(row.concept), normalized: String(row.normalized || ""), active: catalogReady ? bool(row.active) : true, categoryIds: categoryRelations.filter((link) => link.active).map((link) => link.categoryId), categoryRelations, createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) };
    });
    return { scope: "owner_private", items, page: pagination(offset, limit, items.length, countOf(total)) };
  };

  const searchTransactions = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput);
    const clauses = ["t.owner_id=?"];
    const bindings: unknown[] = [ownerId];
    const queryText = cleanText(input.query);
    const distributionsReady = await hasColumn("finance_transaction_distributions", "transaction_id");
    const filterTax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(t.recharge_tax_minor,0)" : "0";
    const hasDistribution = distributionsReady ? "EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id)" : "0";
    if (queryText) {
      if (queryText.length > 200) throw new McpReadError("La búsqueda es demasiado larga.");
      const like = queryText;
      const detailSearchReady = await hasColumn("finance_transactions", "detail");
      const base = "instr(lower(t.description),lower(?))>0 " + (detailSearchReady ? "OR instr(lower(t.detail),lower(?))>0 " : "") + "OR instr(lower(t.counterparty_bank),lower(?))>0 OR instr(lower(t.transfer_mode),lower(?))>0 OR instr(lower(a.name),lower(?))>0 OR instr(lower(d.name),lower(?))>0 OR instr(lower(d.bank_name),lower(?))>0 OR instr(lower(c.name),lower(?))>0 OR instr(lower(fc.name),lower(?))>0 OR instr(lower(ht.title),lower(?))>0 OR instr(lower(hp.name),lower(?))>0 OR instr(lower(ob.title),lower(?))>0 OR instr(lower(ob.concept),lower(?))>0";
      const distributionSearch = distributionsReady ? " OR EXISTS (SELECT 1 FROM finance_transaction_distributions td LEFT JOIN finance_categories dc ON dc.owner_id=td.owner_id AND dc.id=td.category_id LEFT JOIN finance_concepts dco ON dco.owner_id=td.owner_id AND dco.id=td.concept_id LEFT JOIN home_tasks dt ON dt.id=td.task_id AND dt.user_id='"+HOUSEHOLD_SCOPE+"' LEFT JOIN home_projects dp ON dp.id=td.project_id AND dp.scope_id='"+HOUSEHOLD_SCOPE+"' WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND (instr(lower(td.detail),lower(?))>0 OR instr(lower(dc.name),lower(?))>0 OR instr(lower(dco.concept),lower(?))>0 OR instr(lower(dt.title),lower(?))>0 OR instr(lower(dp.name),lower(?))>0))" : "";
      clauses.push(`(${base}${distributionSearch})`);
      bindings.push(...Array.from({ length: detailSearchReady ? 13 : 12 }, () => like));
      if (distributionsReady) bindings.push(like, like, like, like, like);
    }
    const categoryId = optionalId(input.category_id, "La categoría");
    if (categoryId) {
      clauses.push(distributionsReady ? `(EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.category_id=?) OR (NOT (${hasDistribution}) AND t.category_id=?) OR (t.category_id=? AND ${filterTax}>0) OR t.fee_category_id=?)` : "(t.category_id=? OR t.fee_category_id=?)");
      bindings.push(categoryId);
      if (distributionsReady) bindings.push(categoryId, categoryId, categoryId);
      else bindings.push(categoryId);
    }
    const conceptId = optionalId(input.concept_id, "El concepto");
    if (conceptId) {
      clauses.push(distributionsReady ? `(EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.concept_id=?) OR (NOT (${hasDistribution}) AND t.concept_id=?) OR (t.concept_id=? AND ${filterTax}>0))` : "t.concept_id=?");
      bindings.push(conceptId);
      if (distributionsReady) bindings.push(conceptId, conceptId);
    }
    const add = (key: string, column: string, label: string) => { const id = optionalId(input[key], label); if (id) { clauses.push(`${column}=?`); bindings.push(id); } };
    add("obligation_occurrence_id", "t.obligation_occurrence_id", "La ocurrencia");
    add("goal_id", "t.goal_id", "La meta");
    for (const [key, column, label, distributionColumn] of [["task_id", "t.task_id", "La tarea", "task_id"], ["project_id", "t.project_id", "El proyecto", "project_id"]] as const) {
      const id = optionalId(input[key], label);
      if (id) {
        clauses.push(distributionsReady ? `(${column}=? OR EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.${distributionColumn}=?))` : `${column}=?`);
        bindings.push(id);
        if (distributionsReady) bindings.push(id);
      }
    }
    if (typeof input.obligation_stopped === "boolean") clauses.push(input.obligation_stopped ? "ob.stopped_from_month IS NOT NULL" : "ob.stopped_from_month IS NULL");
    const accountId = optionalId(input.account_id, "La cuenta");
    if (accountId) { clauses.push("(t.account_id=? OR t.destination_account_id=?)"); bindings.push(accountId, accountId); }
    const type = cleanText(input.type); if (type && type !== "all") { clauses.push("t.type=?"); bindings.push(type); }
    const status = cleanText(input.status); if (status && status !== "all") { clauses.push("t.status=?"); bindings.push(status); } else if (input.include_voided !== true) clauses.push("t.status!='voided'");
    const direction = cleanText(input.direction);
    if (direction === "debit") { clauses.push("t.type IN ('expense','transfer')"); if (accountId) { clauses.push("t.account_id=?"); bindings.push(accountId); } }
    else if (direction === "credit") { clauses.push("t.type IN ('income','transfer')"); if (accountId) { clauses.push("(t.type='income' AND t.account_id=?) OR (t.type='transfer' AND t.destination_account_id=? )"); bindings.push(accountId, accountId); } }
    const dateFrom = dateValue(input.date_from, "La fecha inicial"); const dateTo = dateValue(input.date_to, "La fecha final");
    if (dateFrom) { clauses.push("t.occurred_on>=?"); bindings.push(dateFrom); }
    if (dateTo) { clauses.push("t.occurred_on<=?"); bindings.push(dateTo); }
    if (dateFrom && dateTo && dateFrom > dateTo) throw new McpReadError("La fecha inicial no puede ser posterior a la final.");
    const where = clauses.join(" AND ");
    const total = countOf(await query(`SELECT COUNT(*) total ${transactionJoins()} WHERE ${where}`).bind(...bindings).first<{ total: number }>());
    const rows = await query(`${transactionSelect} ${transactionJoins()} WHERE ${where} ORDER BY t.occurred_on DESC,t.created_at DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>();
    const transactions = await attachTransactionDistributions(rows.results.map(mapTransaction));
    const items = transactions.map((transaction) => {
      const requestedCategory = categoryId;
      const requestedConcept = conceptId;
      const hasClassFilter = !!(requestedCategory || requestedConcept);
      const matchedLines = (transaction.distributions as Array<{ categoryId: string; conceptId: string; amountMinor: number }>).filter((line) => (!requestedCategory || line.categoryId === requestedCategory) && (!requestedConcept || line.conceptId === requestedConcept));
      const headerMatches = (!requestedCategory || transaction.categoryId === requestedCategory) && (!requestedConcept || transaction.conceptId === requestedConcept);
      const principalMinor = transaction.distributions.length
        ? matchedLines.reduce((sum, line) => sum + line.amountMinor, 0)
        : headerMatches ? transaction.amountMinor : 0;
      const taxMinor = headerMatches ? transaction.rechargeTaxMinor : 0;
      const feeMinor = !requestedConcept && requestedCategory && transaction.feeCategoryId === requestedCategory ? transaction.feeMinor : 0;
      const matchedAmountMinor = hasClassFilter ? principalMinor + taxMinor + feeMinor : transaction.amountMinor;
      return { ...transaction, matchedAmountMinor };
    });
    return { scope: "owner_private", filters: { query: queryText, type: type || "all", status: status || (input.include_voided === true ? "all" : "confirmed"), categoryId, conceptId }, items, page: pagination(offset, limit, items.length, total) };
  };
  const getTransaction = async (input: Record<string, unknown>) => { const id = requiredId(input.transaction_id, "El movimiento"); const row = await query(`${transactionSelect} ${transactionJoins()} WHERE t.id=? AND t.owner_id=?`).bind(id, ownerId).first<Row>(); if (!row) throw new McpReadError("Movimiento no encontrado.", "not_found"); const transaction = (await attachTransactionDistributions([mapTransaction(row)]))[0]; const refs = { task: transaction.taskId ? await query("SELECT id,title,done,archived FROM home_tasks WHERE id=? AND user_id=?").bind(transaction.taskId, shared).first<Row>() : null, project: transaction.projectId ? await query("SELECT id,name,status FROM home_projects WHERE id=? AND scope_id=?").bind(transaction.projectId, shared).first<Row>() : null, account: await query("SELECT id,name,type,archived FROM finance_accounts WHERE id=? AND owner_id=?").bind(transaction.accountId, ownerId).first<Row>(), destinationAccount: transaction.destinationAccountId ? await query("SELECT id,name,type,archived FROM finance_accounts WHERE id=? AND owner_id=?").bind(transaction.destinationAccountId, ownerId).first<Row>() : null, category: transaction.categoryId ? await query("SELECT id,name,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(transaction.categoryId, ownerId).first<Row>() : null, obligationOccurrence: transaction.obligationOccurrenceId ? await query("SELECT id,obligation_id,due_date,expected_minor,paid_minor,status FROM finance_obligation_occurrences WHERE id=? AND owner_id=?").bind(transaction.obligationOccurrenceId, ownerId).first<Row>() : null, goal: transaction.goalId ? await query("SELECT id,title,status,target_minor,reserved_minor FROM finance_goals WHERE id=? AND owner_id=?").bind(transaction.goalId, ownerId).first<Row>() : null }; return { scope: "owner_private", transaction, relationships: { task: refs.task ? { id: String(refs.task.id), title: String(refs.task.title), done: bool(refs.task.done), archived: bool(refs.task.archived) } : null, project: refs.project ? { id: String(refs.project.id), name: String(refs.project.name), status: String(refs.project.status) } : null, account: refs.account, destinationAccount: refs.destinationAccount, category: refs.category, obligationOccurrence: refs.obligationOccurrence, goal: refs.goal }, referenceStatus: { task: !!refs.task || !transaction.taskId, project: !!refs.project || !transaction.projectId, account: !!refs.account, destinationAccount: !!refs.destinationAccount || !transaction.destinationAccountId, category: !!refs.category || !transaction.categoryId, obligationOccurrence: !!refs.obligationOccurrence || !transaction.obligationOccurrenceId, goal: !!refs.goal || !transaction.goalId } }; };

  const getBudget = async (input: Record<string, unknown>) => {
    const month = monthValue(input.month);
    const categoryId = optionalId(input.category_id, "La categoría");
    const spaceId = await validatedFinanceSpace(input.finance_space_id);
    const { limit, offset } = page(input as PageInput);
    const taxSelect = await hasColumn("finance_transactions", "recharge_tax_minor") ? "recharge_tax_minor" : "0 AS recharge_tax_minor";
    const [obligationSpaceReady, obligationAccountReady, obligationConceptReady, obligationCoverageScopeReady, obligationIncomeModeReady, obligationExpenseModeReady, obligationStopsReady, goalSpaceReady, goalAccountReady, goalEntryVoidedReady, transactionOccurrenceReady, transactionGoalReady, transactionGoalConsumedReady, transactionTaskReady, transactionConceptReady] = await Promise.all([
      hasColumn("finance_obligations", "space_id"), hasColumn("finance_obligations", "account_id"),
      hasColumn("finance_obligations", "concept_id"),
      hasColumn("finance_obligations", "budget_coverage_scope"),
      hasColumn("finance_obligations", "income_payment_mode"), hasColumn("finance_obligations", "expense_payment_mode"), hasColumn("finance_obligations", "stopped_from_month"),
      hasColumn("finance_goals", "space_id"), hasColumn("finance_goals", "account_id"), hasColumn("finance_goal_entries", "voided_at"),
      hasColumn("finance_transactions", "obligation_occurrence_id"), hasColumn("finance_transactions", "goal_id"),
      hasColumn("finance_transactions", "goal_reservation_consumed_minor"), hasColumn("finance_transactions", "task_id"), hasColumn("finance_transactions", "concept_id"),
    ]);
    const optionalColumn = (ready: boolean, table: string, column: string, fallback = "NULL") => ready ? `${table}.${column}` : `${fallback} AS ${column}`;
    const taskFinanceReady = (await Promise.all([
      hasColumn("home_tasks", "estimated_expense_minor"), hasColumn("home_tasks", "expense_category_id"),
      hasColumn("home_tasks", "expense_concept_id"), hasColumn("home_tasks", "expense_adjustment_pending"),
      hasColumn("finance_task_budget_allocations", "budget_id"),
    ])).every(Boolean);
    const spaceSchemaReady = (await Promise.all([hasColumn("finance_spaces", "id"), hasColumn("finance_space_accounts", "account_id"), hasColumn("finance_space_preferences", "owner_id"), hasColumn("finance_budgets", "space_id")])).every(Boolean);
    const taskSpaceReady = (await Promise.all([hasColumn("home_tasks", "finance_space_id"), hasColumn("finance_budgets", "space_id")])).every(Boolean);
    const distributionSchemaReady = await hasColumn("finance_transaction_distributions", "transaction_id");
    const [categories, budgets, obligations, occurrences, transactions, distributionRows, goals, entries, accounts, accountSpaceRows, settings, previousBudgets, previousOccurrenceCount] = await Promise.all([
      query("SELECT id,name,color FROM finance_categories WHERE owner_id=? AND kind='expense' ORDER BY name").bind(ownerId).all<Row>(),
      query(`SELECT * FROM finance_budgets WHERE owner_id=? AND month=?${spaceId ? " AND space_id=?" : ""} ORDER BY created_at`).bind(...(spaceId ? [ownerId, month, spaceId] : [ownerId, month])).all<Row>(),
      query(`SELECT id,title,kind,active,reserved_minor,category_id,covered_by_budget,reserve_month,${optionalColumn(obligationConceptReady,"finance_obligations","concept_id")},${optionalColumn(obligationCoverageScopeReady,"finance_obligations","budget_coverage_scope")},${optionalColumn(obligationIncomeModeReady,"finance_obligations","income_payment_mode", "'fixed'")},${optionalColumn(obligationExpenseModeReady,"finance_obligations","expense_payment_mode", "'fixed'")},${optionalColumn(obligationStopsReady,"finance_obligations","stopped_from_month")},${optionalColumn(obligationSpaceReady,"finance_obligations","space_id")},${optionalColumn(obligationAccountReady,"finance_obligations","account_id")} FROM finance_obligations WHERE owner_id=?`).bind(ownerId).all<Row>(),
      query(`SELECT o.id,o.obligation_id,o.due_date,o.expected_minor,o.paid_minor,o.status FROM finance_obligation_occurrences o WHERE o.owner_id=? AND ((o.due_date<? AND (o.due_date>=? OR o.status IN ('pending','partial'))) OR ${transactionOccurrenceReady ? "EXISTS (SELECT 1 FROM finance_transactions p WHERE p.owner_id=o.owner_id AND p.obligation_occurrence_id=o.id AND p.status='confirmed' AND p.occurred_on>=? AND p.occurred_on<?)" : "0"}) ORDER BY o.due_date,o.created_at`).bind(...(transactionOccurrenceReady ? [ownerId, `${monthNext(month)}-01`, `${month}-01`, `${month}-01`, `${monthNext(month)}-01`] : [ownerId, `${monthNext(month)}-01`, `${month}-01`])).all<Row>(),
      query(`SELECT id,type,account_id,${optionalColumn(await hasColumn("finance_transactions","destination_account_id"),"finance_transactions","destination_account_id")},amount_minor,${optionalColumn(await hasColumn("finance_transactions","fee_minor"),"finance_transactions","fee_minor","0")},${taxSelect},${optionalColumn(await hasColumn("finance_transactions","fee_category_id"),"finance_transactions","fee_category_id")},${optionalColumn(await hasColumn("finance_transactions","category_id"),"finance_transactions","category_id")},${optionalColumn(transactionConceptReady,"finance_transactions","concept_id")},occurred_on,status,${optionalColumn(await hasColumn("finance_transactions","obligation_coverage_snapshot"),"finance_transactions","obligation_coverage_snapshot")},${optionalColumn(transactionOccurrenceReady,"finance_transactions","obligation_occurrence_id")},${optionalColumn(transactionGoalReady,"finance_transactions","goal_id")},${optionalColumn(transactionGoalConsumedReady,"finance_transactions","goal_reservation_consumed_minor","0")},${optionalColumn(transactionTaskReady,"finance_transactions","task_id")} FROM finance_transactions WHERE owner_id=? AND status='confirmed'`).bind(ownerId).all<Row>(),
      distributionSchemaReady ? query("SELECT transaction_id,category_id,concept_id,amount_minor,task_id,position FROM finance_transaction_distributions WHERE owner_id=?").bind(ownerId).all<Row>() : Promise.resolve({results:[] as Row[]}),
      query(`SELECT id,status,reserved_minor,category_id,covered_by_budget,${optionalColumn(goalSpaceReady,"finance_goals","space_id")},${optionalColumn(goalAccountReady,"finance_goals","account_id")} FROM finance_goals WHERE owner_id=?`).bind(ownerId).all<Row>(),
      query(`SELECT goal_id,amount_minor,occurred_on,${optionalColumn(goalEntryVoidedReady,"finance_goal_entries","voided_at")} FROM finance_goal_entries WHERE owner_id=?`).bind(ownerId).all<Row>(),
      query(`SELECT * FROM finance_accounts WHERE owner_id=?${spaceId && spaceSchemaReady ? " AND id IN (SELECT account_id FROM finance_space_accounts WHERE owner_id=? AND space_id=?)" : ""}`).bind(...(spaceId && spaceSchemaReady ? [ownerId, ownerId, spaceId] : [ownerId])).all<Row>(),
      spaceSchemaReady ? query("SELECT a.account_id,a.space_id FROM finance_space_accounts a JOIN finance_spaces s ON s.owner_id=a.owner_id AND s.id=a.space_id AND s.active=1 WHERE a.owner_id=?").bind(ownerId).all<Row>() : Promise.resolve({results:[] as Row[]}),
      query("SELECT safety_buffer_minor FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>(),
      query(`SELECT COALESCE(SUM(assigned_minor),0) assigned_minor,COUNT(*) total FROM finance_budgets WHERE owner_id=? AND month=?${spaceId ? " AND space_id=?" : ""}`).bind(...(spaceId ? [ownerId, previousMonth(month), spaceId] : [ownerId, previousMonth(month)])).first<Row>(),
      query(`SELECT COUNT(*) total FROM finance_obligation_occurrences oo JOIN finance_obligations o ON o.id=oo.obligation_id AND o.owner_id=oo.owner_id WHERE oo.owner_id=? AND oo.due_date>=? AND oo.due_date<?${spaceId ? " AND (o.space_id=? OR o.account_id IN (SELECT account_id FROM finance_space_accounts WHERE owner_id=? AND space_id=?))" : ""}`).bind(...(spaceId ? [ownerId, `${previousMonth(month)}-01`, `${month}-01`, spaceId, ownerId, spaceId] : [ownerId, `${previousMonth(month)}-01`, `${month}-01`])).first<Row>(),
    ]);
    const [taskRows, taskAllocationRows, taskSpendRows] = taskFinanceReady ? await Promise.all([
      query(`SELECT * FROM home_tasks t WHERE t.user_id=? AND t.estimated_expense_minor IS NOT NULL${spaceId ? " AND (t.finance_space_id=? OR EXISTS (SELECT 1 FROM finance_task_budget_allocations l JOIN finance_budgets b ON b.id=l.budget_id AND b.owner_id=l.owner_id WHERE l.owner_id=? AND l.task_id=t.id AND b.space_id=?))" : ""}`).bind(...(spaceId ? [shared, spaceId, ownerId, spaceId] : [shared])).all<Row>(),
      query(`SELECT l.id allocation_id,l.task_id,l.budget_id,l.amount_minor,b.month,b.category_id,b.concept_id,b.allocation_type,${taskSpaceReady ? "b.space_id" : "NULL AS space_id"} FROM finance_task_budget_allocations l JOIN finance_budgets b ON b.id=l.budget_id AND b.owner_id=l.owner_id WHERE l.owner_id=?${spaceId ? " AND b.space_id=?" : ""}`).bind(...(spaceId ? [ownerId, spaceId] : [ownerId])).all<Row>(),
      query("SELECT id,task_id,occurred_on,amount_minor,recharge_tax_minor FROM finance_transactions WHERE owner_id=? AND type='expense' AND status='confirmed' AND occurred_on<=?").bind(ownerId, today()).all<Row>(),
    ]) : [{ results: [] as Row[] }, { results: [] as Row[] }, { results: [] as Row[] }];
    const accountSpaceById = new Map(accountSpaceRows.results.map(row => [String(row.account_id), String(row.space_id)]));
    const allObligations = obligations.results.slice();
    const obligationSpaces = new Map(allObligations.map(row => [String(row.id), economicRecordSpace(nullableString(row.space_id), nullableString(row.account_id), accountSpaceById)]));
    const occurrenceSpaces = new Map(occurrences.results.map(row => [String(row.id), obligationSpaces.get(String(row.obligation_id)) || null]));
    const economicSpaceFor = (row: Row) => transactionEconomicSpace({ accountId: String(row.account_id), obligationOccurrenceId: nullableString(row.obligation_occurrence_id) }, accountSpaceById, occurrenceSpaces);
    if (spaceId) {
      const accountIds = new Set(accounts.results.map((row) => String(row.id)));
      const obligationIds = new Set(obligations.results.filter((row) => obligationSpaces.get(String(row.id)) === spaceId).map((row) => String(row.id)));
      const goalIds = new Set(goals.results.filter((row) => economicRecordSpace(nullableString(row.space_id), nullableString(row.account_id), accountSpaceById) === spaceId).map((row) => String(row.id)));
      obligations.results = obligations.results.filter((row) => obligationIds.has(String(row.id)));
      occurrences.results = occurrences.results.filter((row) => obligationIds.has(String(row.obligation_id)));
      goals.results = goals.results.filter((row) => goalIds.has(String(row.id)));
      entries.results = entries.results.filter((row) => goalIds.has(String(row.goal_id)));
      taskAllocationRows.results = taskAllocationRows.results.filter((row) => String(row.space_id || "") === spaceId);
    }
    const distributionsByTransaction = new Map<string, Row[]>();
    for (const line of distributionRows.results) { const key=String(line.transaction_id); const list=distributionsByTransaction.get(key)||[]; list.push(line); distributionsByTransaction.set(key,list); }
    const spentByTaskMonth = new Map<string, number>(); const spentByTask = new Map<string, number>();
    const addTaskSpend=(taskId:unknown,monthValue:string,amount:number)=>{if(!taskId||amount<=0)return;const id=String(taskId),key=`${id}|${monthValue}`;spentByTaskMonth.set(key,(spentByTaskMonth.get(key)||0)+amount);spentByTask.set(id,(spentByTask.get(id)||0)+amount);};
    for (const row of taskSpendRows.results) {
      const lines=distributionsByTransaction.get(String(row.id))||[],monthValue=String(row.occurred_on).slice(0,7);
      if(lines.length){for(const line of lines)addTaskSpend(line.task_id,monthValue,Number(line.amount_minor||0));addTaskSpend(row.task_id,monthValue,Number(row.recharge_tax_minor||0));}
      else addTaskSpend(row.task_id,monthValue,Number(row.amount_minor||0)+Number(row.recharge_tax_minor||0));
    }
    const forecastTasks: Task[] = taskRows.results.map((task) => ({
      id: String(task.id), parentId: nullableString(task.parent_id), title: String(task.title || ""), description: String(task.description || ""), priority: String(task.priority || "P"), effort: String(task.effort || "media"), owner: String(task.owner || ""),
      areaId: nullableString(task.area_id), projectId: nullableString(task.project_id), startDate: String(task.start_date || ""), scheduledDate: String(task.scheduled_date || ""), scheduledStartTime: String(task.scheduled_start_time || ""), scheduledEndTime: String(task.scheduled_end_time || ""), dueDate: String(task.due_date || ""), createdAt: nullableString(task.created_at), updatedAt: String(task.updated_at || ""), completedAt: nullableString(task.completed_at),
      done: bool(task.done), archived: bool(task.archived), estimate: task.estimate == null || task.estimate === "" ? null : Number(task.estimate), estimatedExpenseMinor: task.estimated_expense_minor == null ? null : Number(task.estimated_expense_minor), expenseCategoryId: nullableString(task.expense_category_id), expenseConceptId: nullableString(task.expense_concept_id), financeSpaceId: taskSpaceReady ? nullableString(task.finance_space_id) : null, expenseAdjustmentPending: bool(task.expense_adjustment_pending), actual: task.actual == null || task.actual === "" ? null : Number(task.actual), dependencies: jsonStrings(task.dependencies), tags: jsonStrings(task.tags), risk: String(task.risk || ""), order: Number(task.order_index || 0),
    }));
    const taskAllocations: FinanceTaskBudgetAllocation[] = taskAllocationRows.results.map((link) => ({ id: String(link.allocation_id), taskId: String(link.task_id), budgetId: String(link.budget_id), amountMinor: Number(link.amount_minor || 0), month: String(link.month), categoryId: String(link.category_id), conceptId: nullableString(link.concept_id), allocationType: String(link.allocation_type || "base") === "additional" ? "additional" : "base", spaceId: nullableString(link.space_id) }));
    const taskForecastResult = deriveTaskForecasts({ tasks: forecastTasks, taskSpend: Object.fromEntries(spentByTask), taskSpendByMonth: Object.fromEntries(spentByTaskMonth), allocations: taskAllocations, month });
    const taskById = new Map(forecastTasks.map((task) => [task.id, task]));
    const taskForecasts = taskForecastResult.forecasts.filter((forecast) => !categoryId || forecast.categoryId === categoryId).map((forecast) => ({
      ...forecast,
      title: taskById.get(forecast.taskId)?.title || "Tarea",
      financeSpaceId: taskSpaceReady ? taskById.get(forecast.taskId)?.financeSpaceId || null : null,
      allocationIds: taskAllocations.filter((link) => link.taskId === forecast.taskId).map((link) => ({ allocationId: link.id, budgetId: link.budgetId, month: link.month, amountMinor: link.amountMinor })),
    }));
    const asOf = today();
    const balanceTransactions = transactions.results.map((row) => ({ type: String(row.type), accountId: String(row.account_id || ""), destinationAccountId: nullableString(row.destination_account_id), amountMinor: Number(row.amount_minor || 0), feeMinor: Number(row.fee_minor || 0), rechargeTaxMinor: Number(row.recharge_tax_minor || 0), occurredOn: String(row.occurred_on), status: String(row.status) }));
    const accountBalances = accounts.results.map((row) => ({ id: String(row.id), type: String(row.type), archived: bool(row.archived), balanceMinor: calculateAccountBalance(String(row.id), Number(row.opening_balance_minor || 0), String(row.opening_balance_date), asOf, balanceTransactions) }));
    const liquidMinor = accountBalances.filter((account) => !account.archived && account.type !== "credit").reduce((sum, account) => sum + account.balanceMinor, 0);
    const fundFlowAccounting = await readFundFlowAccounting(async (sql, ...bindings) => (await database.prepare(sql).bind(...bindings).all<Row>()).results, ownerId, spaceId, asOf);
    const fundPrincipalIds = new Set(fundFlowAccounting?.principalTransactionIds || []);
    const bufferReady = await hasColumn("finance_accounts", "safety_buffer_minor");
    const spacesReady = await hasColumn("finance_spaces", "safety_buffer_minor");
    const bufferSpaces = spacesReady ? (await query(`SELECT s.id,s.active,s.safety_buffer_minor,COALESCE(json_group_array(fsa.account_id) FILTER(WHERE fsa.account_id IS NOT NULL),'[]') account_ids FROM finance_spaces s LEFT JOIN finance_space_accounts fsa ON fsa.owner_id=s.owner_id AND fsa.space_id=s.id WHERE s.owner_id=?${spaceId ? " AND s.id=?" : ""} GROUP BY s.id,s.active,s.safety_buffer_minor`).bind(...(spaceId ? [ownerId, spaceId] : [ownerId])).all<Row>()).results : [];
    const safetyMinor = calculateSafetyBuffer({ accounts: accounts.results.map(row => ({ id: String(row.id), type: String(row.type), archived: bool(row.archived), safetyBufferMinor: bufferReady && row.safety_buffer_minor != null ? Number(row.safety_buffer_minor) : null })), spaces: bufferSpaces.map(row => ({ id: String(row.id), active: bool(row.active), safetyBufferMinor: row.safety_buffer_minor == null ? null : Number(row.safety_buffer_minor), accountIds: (() => { try { const ids=JSON.parse(String(row.account_ids||"[]")); return Array.isArray(ids)?ids.map(String):[]; } catch { return []; } })() })), selectedSpaceId: spaceId, legacyMinor: Number(settings?.safety_buffer_minor || 0) });
    const spend = new Map<string, number>();
    const goalSpend = new Map<string, number>();
    const expenseSpends: Array<{ categoryId: string; amountMinor: number; conceptId?: string | null; spaceId?: string | null; taskId?: string | null; obligationOccurrenceId?: string | null; goalSpendMinor?: number }> = [];
    const addBudgetSpend = (categoryValue: unknown, amountMinor: number, detail: Omit<(typeof expenseSpends)[number], "categoryId" | "amountMinor"> = {}) => {
      if (!categoryValue || amountMinor <= 0 || spaceId && detail.spaceId !== spaceId) return;
      const category = String(categoryValue);
      expenseSpends.push({ categoryId: category, amountMinor, ...detail });
    };
    for (const row of transactions.results) {
      const occurredOn = String(row.occurred_on);
      if (occurredOn > asOf || !occurredOn.startsWith(month)) continue;
      const economicSpace = economicSpaceFor(row);
      const bankSpace = accountSpaceById.get(String(row.account_id)) || null;
      const add = (id: unknown, amount: number, space: string | null = economicSpace) => {
        if (id && amount > 0 && (!spaceId || space === spaceId)) spend.set(String(id), (spend.get(String(id)) || 0) + amount);
      };
      if (String(row.type) === "expense" && fundPrincipalIds.has(String(row.id))) {
        add(row.fee_category_id, Number(row.fee_minor || 0), bankSpace);
        addBudgetSpend(row.fee_category_id, Number(row.fee_minor || 0), { spaceId: bankSpace });
        continue;
      }
      if (String(row.type) === "expense") {
        const lines=distributionsByTransaction.get(String(row.id))||[];
        const goalAmount = Number(row.goal_reservation_consumed_minor || 0);
        let goalLeft = goalAmount;
        if(lines.length){
          for(const line of lines){
            const amount = Number(line.amount_minor || 0);
            const goalSpendMinor = String(line.category_id || "") === String(row.category_id || "") ? Math.min(goalLeft, amount) : 0;
            goalLeft -= goalSpendMinor;
            add(line.category_id, amount);
            addBudgetSpend(line.category_id, amount, { conceptId: nullableString(line.concept_id), spaceId: economicSpace,
              taskId: nullableString(line.task_id), obligationOccurrenceId: nullableString(row.obligation_occurrence_id), goalSpendMinor });
          }
          add(row.category_id,Number(row.recharge_tax_minor||0));
          addBudgetSpend(row.category_id,Number(row.recharge_tax_minor||0), { conceptId: nullableString(row.concept_id), spaceId: economicSpace,
            taskId: nullableString(row.task_id), obligationOccurrenceId: nullableString(row.obligation_occurrence_id) });
        }
        else {
          const principal = Number(row.amount_minor || 0);
          add(row.category_id, principal); add(row.category_id, Number(row.recharge_tax_minor || 0));
          addBudgetSpend(row.category_id, principal, { conceptId: nullableString(row.concept_id), spaceId: economicSpace,
            taskId: nullableString(row.task_id), obligationOccurrenceId: nullableString(row.obligation_occurrence_id), goalSpendMinor: Math.min(principal, goalAmount) });
          addBudgetSpend(row.category_id, Number(row.recharge_tax_minor || 0), { conceptId: nullableString(row.concept_id), spaceId: economicSpace,
            taskId: nullableString(row.task_id), obligationOccurrenceId: nullableString(row.obligation_occurrence_id) });
        }
        add(row.fee_category_id, Number(row.fee_minor || 0), bankSpace);
        addBudgetSpend(row.fee_category_id, Number(row.fee_minor || 0), { spaceId: bankSpace });
        if (row.category_id && Number(row.goal_reservation_consumed_minor || 0) > 0) goalSpend.set(String(row.category_id), (goalSpend.get(String(row.category_id)) || 0) + Number(row.goal_reservation_consumed_minor));
      } else if (String(row.type) === "transfer") { const feeCategory = row.fee_category_id || row.category_id; add(feeCategory, Number(row.fee_minor || 0), bankSpace); addBudgetSpend(feeCategory, Number(row.fee_minor || 0), { spaceId: bankSpace }); }
    }
    const obligationSpaceFor = (row: Row) => economicRecordSpace(nullableString(row.space_id), nullableString(row.account_id), accountSpaceById);
    const historicalOccurrenceIds = new Set(fundFlowAccounting?.historicalOccurrenceIds || []);
    const commitment = calculateCommitments({
      month, liquidMinor, safetyMinor, thirdPartyOutstandingMinor: fundFlowAccounting?.thirdPartyOutstandingMinor || 0,
      budgets: budgets.results.map((row) => ({ id: String(row.id), categoryId: String(row.category_id), assignedMinor: Number(row.assigned_minor || 0), allocationType: String(row.allocation_type) === "additional" ? "additional" as const : "base" as const, conceptId: nullableString(row.concept_id), spaceId: nullableString(row.space_id) })),
      expenseSpendByCategory: spend,
      expenseSpends,
      goalSpendByCategory: goalSpend,
      taskBudgetAllocations: taskAllocationRows.results.filter((row) => String(row.month) === month).map((row) => ({ taskId: String(row.task_id), budgetId: String(row.budget_id), amountMinor: Number(row.amount_minor || 0) })),
      obligations: obligations.results.map((row) => ({ id: String(row.id), kind: String(row.kind), active: bool(row.active), reservedMinor: Number(row.reserved_minor || 0), categoryId: nullableString(row.category_id), conceptId: nullableString(row.concept_id), budgetCoverageScope: readBudgetCoverageScope(row.budget_coverage_scope), spaceId: obligationSpaceFor(row), coveredByBudget: bool(row.covered_by_budget), reserveMonth: String(row.reserve_month || ""), stoppedFromMonth: nullableString(row.stopped_from_month) })),
      obligationOccurrences: occurrences.results.filter(row => !historicalOccurrenceIds.has(String(row.id))).map((row) => ({ id: String(row.id), obligationId: String(row.obligation_id), dueDate: String(row.due_date), expectedMinor: Number(row.expected_minor || 0), paidMinor: Number(row.paid_minor || 0), status: String(row.status) })),
      obligationPayments: transactions.results.filter((row) => row.obligation_occurrence_id && !historicalOccurrenceIds.has(String(row.obligation_occurrence_id))).map((row) => ({ occurrenceId: String(row.obligation_occurrence_id), amountMinor: Number(row.amount_minor || 0), occurredOn: String(row.occurred_on), status: String(row.status), categoryId: nullableString(row.category_id), conceptId: nullableString(row.concept_id), spaceId: economicSpaceFor(row), taskId: nullableString(row.task_id), coverageSnapshot: readPaymentCoverageSnapshot(row.obligation_coverage_snapshot) })),
      goals: goals.results.map((row) => ({ id: String(row.id), status: String(row.status), reservedMinor: Number(row.reserved_minor || 0), categoryId: nullableString(row.category_id), spaceId: obligationSpaceFor(row), coveredByBudget: bool(row.covered_by_budget) })),
      goalContributions: entries.results.filter((row) => !row.voided_at).map((row) => ({ goalId: String(row.goal_id), amountMinor: Number(row.amount_minor || 0), occurredOn: String(row.occurred_on), spaceId: (() => { const goal = goals.results.find((item) => String(item.id) === String(row.goal_id)); return goal ? obligationSpaceFor(goal) : null; })() })),
    });
    const names = new Map(categories.results.map((row) => [String(row.id), { name: String(row.name), color: String(row.color) }]));
    const allocations = new Map<string, Array<{ id: string; concept: string; allocationType: string; assignedMinor: number }>>();
    for (const row of budgets.results) {
      const id = String(row.category_id); const list = allocations.get(id) || [];
      list.push({ id: String(row.id), concept: String(row.concept || "Asignación base"), allocationType: String(row.allocation_type || "base"), assignedMinor: Number(row.assigned_minor || 0) });
      allocations.set(id, list);
    }
    const allBudgetMinor = commitment.budgetRows.reduce((sum, row) => sum + row.effectiveAssignedMinor, 0);
    const allSpentMinor = [...spend.values()].reduce((sum, value) => sum + value, 0);
    let rows = commitment.budgetRows.map((row) => ({ ...row, categoryName: names.get(row.categoryId)?.name || "Sin categoría", color: names.get(row.categoryId)?.color || "#6b7787", allocations: (allocations.get(row.categoryId) || []).map((allocation) => ({ ...allocation, conceptId: nullableString(budgets.results.find((item) => String(item.id) === allocation.id)?.concept_id), sourceTaskId: nullableString(budgets.results.find((item) => String(item.id) === allocation.id)?.source_task_id) })), taskForecasts: taskForecasts.filter((forecast) => forecast.categoryId === row.categoryId), budgetSharePercent: allBudgetMinor > 0 ? Number((row.effectiveAssignedMinor * 100 / allBudgetMinor).toFixed(1)) : null, spentSharePercent: allSpentMinor > 0 ? Number((row.spentMinor * 100 / allSpentMinor).toFixed(1)) : null, spentPercentOfBudget: row.effectiveAssignedMinor > 0 ? Number((row.spentMinor * 100 / row.effectiveAssignedMinor).toFixed(1)) : null }));
    if (categoryId) rows = rows.filter((row) => row.categoryId === categoryId);
    rows.sort((a, b) => a.categoryName.localeCompare(b.categoryName, "es"));
    const items = rows.slice(offset, offset + limit);
    const incomeRows = calculateIncomeBudgetRows(
      obligations.results.map((row) => ({ id: String(row.id), title: String(row.title || ""), kind: String(row.kind), categoryId: nullableString(row.category_id), active: bool(row.active), stoppedFromMonth: nullableString(row.stopped_from_month), incomePaymentMode: paymentMode(row.income_payment_mode), expensePaymentMode: paymentMode(row.expense_payment_mode) })),
      occurrences.results.filter(row => !historicalOccurrenceIds.has(String(row.id))).map((row) => ({ id: String(row.id), obligationId: String(row.obligation_id), dueDate: String(row.due_date), expectedMinor: Number(row.expected_minor || 0), paidMinor: Number(row.paid_minor || 0), status: String(row.status) })),
    ).filter((row) => row.month === month);
    const indicators = calculateBudgetOtherIndicators({
      rows: commitment.budgetRows, linked: fundPrincipalIds, month, throughDate: asOf,
      // Movements are attributed by their obligation when linked, otherwise by account.

      forecastOccurrenceIds: new Set(incomeRows.map(row => row.id.slice("income-".length))),
      movements: transactions.results.filter(row => !spaceId || economicSpaceFor(row) === spaceId).map(row => ({
        id: String(row.id), accountId: String(row.account_id), type: String(row.type), status: String(row.status), occurredOn: String(row.occurred_on),
        amountMinor: Number(row.amount_minor || 0), feeMinor: Number(row.fee_minor || 0), rechargeTaxMinor: Number(row.recharge_tax_minor || 0),
        categoryId: nullableString(row.category_id), feeCategoryId: nullableString(row.fee_category_id),
        obligationOccurrenceId: nullableString(row.obligation_occurrence_id), goalReservationConsumedMinor: Number(row.goal_reservation_consumed_minor || 0),
        distributions: (distributionsByTransaction.get(String(row.id)) || []).map(line => ({ categoryId: nullableString(line.category_id), amountMinor: Number(line.amount_minor || 0) })),
      })),
    });
    const actualInMonth = (targetMonth: string, endDate?: string) => transactions.results.filter((row) => String(row.occurred_on).startsWith(targetMonth) && (!endDate || String(row.occurred_on) <= endDate)).reduce<{ received: number; spent: number; count: number }>((result, row) => {
      const occurredOn = String(row.occurred_on); if (occurredOn > asOf) return result;
      if (spaceId && economicSpaceFor(row) !== spaceId) return result;
      if (String(row.type) === "income" && !fundPrincipalIds.has(String(row.id))) result.received += Number(row.amount_minor || 0);
      if (String(row.type) === "expense") result.spent += (fundPrincipalIds.has(String(row.id)) ? 0 : Number(row.amount_minor || 0)) + Number(row.recharge_tax_minor || 0) + Number(row.fee_minor || 0);
      if (String(row.type) === "transfer") result.spent += Number(row.fee_minor || 0);
      result.count += 1; return result;
    }, { received: 0, spent: 0, count: 0 });
    const monthEnd = `${month}-${String(daysInMonth(month)).padStart(2, "0")}`;
    const cutDay = month === asOf.slice(0,7) ? Number(asOf.slice(8,10)) : Number(monthEnd.slice(8,10));
    const sameDayCurrentEnd = `${month}-${String(Math.min(cutDay, Number(monthEnd.slice(8,10)))).padStart(2,"0")}`;
    const priorMonth = previousMonth(month);
    const priorEnd = `${priorMonth}-${String(Math.min(cutDay, daysInMonth(priorMonth))).padStart(2,"0")}`;
    const previous = actualInMonth(priorMonth);
    const current = actualInMonth(month);
    const previousSameDay = actualInMonth(priorMonth, priorEnd);
    const currentSameDay = actualInMonth(month, sameDayCurrentEnd);
    const pct = (currentValue: number, baseValue: number, available: boolean) => !available || baseValue === 0 ? { available: false, percent: null, reason: "sin base comparable" } : { available: true, percent: Number(((currentValue - baseValue) * 100 / Math.abs(baseValue)).toFixed(1)), reason: null };
    const previousAvailable = previous.count > 0 || Number(previousBudgets?.total || 0) > 0 || Number(previousOccurrenceCount?.total || 0) > 0;
    const previousSameDayAvailable = previousSameDay.count > 0 || (Number(previousBudgets?.total || 0) > 0 && priorEnd.slice(8,10) === String(cutDay).padStart(2,"0"));
    const historical = await query(`SELECT b.category_id,c.name category_name,b.concept,b.assigned_minor,b.month FROM finance_budgets b LEFT JOIN finance_categories c ON c.id=b.category_id AND c.owner_id=b.owner_id WHERE b.owner_id=? AND b.month<? AND b.concept!=''${spaceId ? " AND b.space_id=?" : ""} ORDER BY b.month DESC,b.updated_at DESC LIMIT 50`).bind(...(spaceId ? [ownerId, month, spaceId] : [ownerId, month])).all<Row>();
    const comparison = input.include_comparison === false ? undefined : {
      previousMonth: { basePeriod: `${priorMonth}-01..${priorMonth}-${String(daysInMonth(priorMonth)).padStart(2,"0")}`, available: previousAvailable, reason: previousAvailable ? null : "sin base comparable", actualExpenses: pct(current.spent, previous.spent, previousAvailable), incomeReceived: pct(current.received, previous.received, previousAvailable), actualExpenseBaseMinor: previous.spent, incomeReceivedBaseMinor: previous.received, assignedBaseMinor: Number(previousBudgets?.assigned_minor || 0) },
      sameDayPreviousMonth: { basePeriod: `${priorMonth}-01..${priorEnd}`, available: previousSameDayAvailable, reason: previousSameDayAvailable ? null : "sin base comparable", actualExpenses: pct(currentSameDay.spent, previousSameDay.spent, previousSameDayAvailable), incomeReceived: pct(currentSameDay.received, previousSameDay.received, previousSameDayAvailable), actualExpenseBaseMinor: previousSameDay.spent, incomeReceivedBaseMinor: previousSameDay.received },
    };
    return { scope: "owner_private", month, financeSpaceId: spaceId, fundFlowAccounting: { ownTransitMinor: fundFlowAccounting?.ownTransitMinor ?? 0, thirdPartyOutstandingMinor: fundFlowAccounting?.thirdPartyOutstandingMinor ?? 0 }, summary: { liquidMinor, safetyBufferMinor: safetyMinor, budgetRemainingMinor: commitment.budgetRemainingMinor, obligationReservedMinor: commitment.obligationReservedMinor, goalReservedMinor: commitment.goalReservedMinor, coveredByBudgetMinor: commitment.coveredByBudgetMinor, obligationCoverageMinor: commitment.obligationCoverageMinor, obligationUncoveredMinor: commitment.obligationUncoveredMinor, obligationCoverageUnknownMinor: commitment.obligationCoverageUnknownMinor, committedMinor: commitment.committedMinor, uncommittedMinor: commitment.uncommittedMinor, incomeExpectedMinor: incomeRows.reduce((sum, item) => sum + item.expectedMinor, 0), incomeReceivedMinor: incomeRows.reduce((sum, item) => sum + item.receivedMinor, 0), incomeRemainingMinor: incomeRows.reduce((sum, item) => sum + item.remainingMinor, 0), otherIncomeMinor: indicators.otherIncomeMinor, otherExpenseMinor: indicators.otherExpenseMinor, budgetExpenseActualMinor: indicators.budgetExpenseMinor, forecastIncomeReceivedMinor: indicators.forecastIncomeMinor, expenseBudgetedMinor: allBudgetMinor, expenseActualMinor: allSpentMinor + indicators.unassignedExpenseMinor, taskForecastUnbudgetedMinor: taskForecasts.reduce((sum, forecast) => sum + forecast.unbudgetedMinor, 0), taskForecastCount: taskForecasts.length }, items, incomeRows, taskForecasts, historicalConcepts: historical.results.map((row) => ({ categoryId: String(row.category_id), categoryName: nullableString(row.category_name), concept: String(row.concept), assignedMinor: Number(row.assigned_minor || 0), month: String(row.month) })), ...(comparison ? { comparison } : {}), page: pagination(offset, limit, items.length, rows.length) };
  };

  const getFinancialDayProjection = async (input: Record<string, unknown>) => {
    const asOfDate = dateValue(input.date, "La fecha consultada");
    if (!asOfDate) throw new McpReadError("La fecha consultada es obligatoria.");
    const spaceId = await validatedFinanceSpace(input.finance_space_id);
    const scenario = cleanText(input.scenario) || "complete";
    if (scenario !== "complete" && scenario !== "conservative") throw new McpReadError("El escenario debe ser complete o conservative.");
    const detailLimit = Number.isInteger(input.detail_limit) ? Number(input.detail_limit) : 25;
    if (detailLimit < 1 || detailLimit > 50) throw new McpReadError("El límite de detalle debe estar entre 1 y 50.");
    const includeUncertain = scenario === "complete";
    const month = asOfDate.slice(0, 7);
    const maxRows = 5_000;
    const boundedRows = async (sql: string, bindings: unknown[], label: string) => {
      const rows = (await query(`${sql} LIMIT ${maxRows + 1}`).bind(...bindings).all<Row>()).results;
      if (rows.length > maxRows) throw new McpReadError(`La consulta de ${label} excede el límite seguro de ${maxRows} filas; no se truncó ni aproximó el cálculo.`, "database_unavailable");
      return rows;
    };
    const [distributionSchemaReady, taskAllocationSchemaReady] = await Promise.all([
      hasColumn("finance_transaction_distributions", "transaction_id"),
      hasColumn("finance_task_budget_allocations", "id"),
    ]);
    const [accountRows, transactionRows, distributionRows, budgetRows, obligationsRows, occurrenceRows, goalRows, goalEntryRows, settingRow, auditRows, taskAllocationRows] = await Promise.all([
      boundedRows("SELECT * FROM finance_accounts WHERE owner_id=? ORDER BY id", [ownerId], "cuentas"),
      boundedRows("SELECT * FROM finance_transactions WHERE owner_id=? ORDER BY occurred_on,id", [ownerId], "movimientos"),
      distributionSchemaReady
        ? boundedRows("SELECT * FROM finance_transaction_distributions WHERE owner_id=? ORDER BY transaction_id,position,id", [ownerId], "imputaciones de movimientos")
        : Promise.resolve([] as Row[]),
      boundedRows("SELECT * FROM finance_budgets WHERE owner_id=? AND month=? ORDER BY id", [ownerId, month], "asignaciones presupuestarias"),
      boundedRows("SELECT * FROM finance_obligations WHERE owner_id=? ORDER BY id", [ownerId], "obligaciones"),
      boundedRows("SELECT * FROM finance_obligation_occurrences WHERE owner_id=? ORDER BY due_date,id", [ownerId], "vencimientos"),
      boundedRows("SELECT * FROM finance_goals WHERE owner_id=? ORDER BY id", [ownerId], "metas"),
      boundedRows("SELECT * FROM finance_goal_entries WHERE owner_id=? ORDER BY occurred_on,id", [ownerId], "aportes de metas"),
      query("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>(),
      boundedRows("SELECT id,entity_type,entity_id,action,occurred_at FROM audit_log WHERE owner_id=? ORDER BY occurred_at,id", [ownerId], "auditoría financiera"),
      taskAllocationSchemaReady
        ? boundedRows("SELECT l.id,l.task_id,l.budget_id,l.amount_minor,b.month FROM finance_task_budget_allocations l JOIN finance_budgets b ON b.id=l.budget_id AND b.owner_id=l.owner_id WHERE l.owner_id=? AND b.month=? ORDER BY l.id", [ownerId, month], "asignaciones de tareas")
        : Promise.resolve([] as Row[]),
    ]);
    const distributionsByTransaction = new Map<string, Array<{ id: string; categoryId: string; conceptId: string; amountMinor: number; detail: string; taskId: string | null; projectId: string | null; position: number }>>();
    for (const row of distributionRows) {
      const transactionId = String(row.transaction_id);
      const lines = distributionsByTransaction.get(transactionId) || [];
      lines.push({ id: String(row.id), categoryId: String(row.category_id), conceptId: String(row.concept_id), amountMinor: Number(row.amount_minor || 0), detail: String(row.detail || ""), taskId: nullableString(row.task_id), projectId: nullableString(row.project_id), position: Number(row.position || 0) });
      distributionsByTransaction.set(transactionId, lines);
    }
    const transactions = transactionRows.map((row) => ({
      id: String(row.id), type: String(row.type), accountId: String(row.account_id), destinationAccountId: nullableString(row.destination_account_id),
      amountMinor: Number(row.amount_minor || 0), transferMode: nullableString(row.transfer_mode), feeMinor: Number(row.fee_minor || 0),
      rechargeTaxMinor: Number(row.recharge_tax_minor || 0), paymentMethod: String(row.payment_method || "standard"),
      counterpartyBank: String(row.counterparty_bank || ""), feeCategoryId: nullableString(row.fee_category_id), occurredOn: String(row.occurred_on),
      status: String(row.status), categoryId: nullableString(row.category_id), taskId: nullableString(row.task_id), projectId: nullableString(row.project_id),
      description: String(row.description || ""), voidedAt: nullableString(row.voided_at), createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || ""),
      obligationOccurrenceId: nullableString(row.obligation_occurrence_id), obligationCoverageSnapshot: readPaymentCoverageSnapshot(row.obligation_coverage_snapshot), reservationConsumedMinor: Number(row.reservation_consumed_minor || 0),
      reservationMonth: String(row.reservation_month || ""), goalId: nullableString(row.goal_id), goalReservationConsumedMinor: Number(row.goal_reservation_consumed_minor || 0),
      conceptId: nullableString(row.concept_id), detail: String(row.detail || ""),
      conceptReviewStatus: String(row.concept_review_status || "pending") === "reviewed" ? "reviewed" as const : "pending" as const,
      distributions: distributionsByTransaction.get(String(row.id)) || [],
    }));
    const accounts = accountRows.map((row) => ({ id: String(row.id), name: String(row.name || ""), type: String(row.type), bankName: String(row.bank_name || ""), safetyBufferMinor: row.safety_buffer_minor == null ? null : Number(row.safety_buffer_minor),
      currency: String(row.currency || "DOP"), openingBalanceMinor: Number(row.opening_balance_minor || 0), openingBalanceDate: String(row.opening_balance_date),
      archived: bool(row.archived), balanceMinor: 0, createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || "") }));
    const obligations = obligationsRows.map((row) => ({ id: String(row.id), title: String(row.title || ""), concept: String(row.concept || row.title || ""), kind: String(row.kind),
      expectedAmountMinor: Number(row.expected_amount_minor || 0), reservedMinor: Number(row.reserved_minor || 0), accountId: nullableString(row.account_id), categoryId: nullableString(row.category_id),
      frequency: String(row.frequency || "monthly"), coveredByBudget: bool(row.covered_by_budget), reserveMonth: String(row.reserve_month || ""),
      conceptId: nullableString(row.concept_id), budgetCoverageScope: readBudgetCoverageScope(row.budget_coverage_scope), spaceId: nullableString(row.space_id),
      incomePaymentMode: String(row.income_payment_mode || "fixed") === "variable" ? "variable" as const : "fixed" as const,
      expensePaymentMode: String(row.expense_payment_mode || "fixed") === "variable" ? "variable" as const : "fixed" as const,
      incomeReliable: row.income_reliable == null ? null : bool(row.income_reliable), nextDueDate: String(row.next_due_date || ""), active: bool(row.active),
      stoppedFromMonth: nullableString(row.stopped_from_month), createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || "") }));
    const occurrences = occurrenceRows.map((row) => ({ id: String(row.id), obligationId: String(row.obligation_id), dueDate: String(row.due_date),
      expectedMinor: Number(row.expected_minor || 0), paidMinor: Number(row.paid_minor || 0), status: String(row.status || "pending"),
      transactionId: nullableString(row.transaction_id), createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || "") }));
    const goals = goalRows.map((row) => ({ id: String(row.id), title: String(row.title || ""), targetMinor: Number(row.target_minor || 0), reservedMinor: Number(row.reserved_minor || 0),
      usedMinor: Number(row.used_minor || 0), targetDate: String(row.target_date || ""), priority: String(row.priority || "media"), accountId: nullableString(row.account_id),
      categoryId: nullableString(row.category_id), spaceId: nullableString(row.space_id), coveredByBudget: bool(row.covered_by_budget), linkedTaskId: nullableString(row.linked_task_id),
      linkedProjectId: nullableString(row.linked_project_id), status: String(row.status || "active"), createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || "") }));
    const goalEntries = goalEntryRows.map((row) => ({ id: String(row.id), goalId: String(row.goal_id), amountMinor: Number(row.amount_minor || 0), occurredOn: String(row.occurred_on),
      concept: String(row.concept || ""), note: String(row.note || ""), voidedAt: nullableString(row.voided_at), createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || "") }));
    const scopedAuditRows = auditRows;
    let transferBankFees: FinanceState["settings"]["transferBankFees"] = {};
    try {
      const raw = JSON.parse(String(settingRow?.transfer_bank_fees_json || "{}")) as Record<string, unknown>;
      transferBankFees = Object.fromEntries(Object.entries(raw).flatMap(([name, value]) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        const profile = value as Record<string, unknown>;
        return [[name, { achRateBps: Number(profile.achRateBps || 0), lbtrSurchargeMinor: Number(profile.lbtrSurchargeMinor || 0) }]];
      }));
    } catch { transferBankFees = {}; }
    const settings = { currency: String(settingRow?.currency || "DOP"), timezone: String(settingRow?.timezone || HOME_TIME_ZONE),
      safetyBufferMinor: Number(settingRow?.safety_buffer_minor || 0), transferSameBankRateBps: Number(settingRow?.transfer_same_bank_rate_bps || 0),
      transferAchRateBps: Number(settingRow?.transfer_ach_rate_bps || 0), transferLbtrSurchargeMinor: Number(settingRow?.transfer_lbtr_surcharge_minor || 0),
      rechargeTaxRateBps: Number(settingRow?.recharge_tax_rate_bps ?? 20), rechargeSchemaReady: true, schemaV18Ready: true,
      updatedAt: String(settingRow?.updated_at || ""), transferBankFees };
    const budgetAllocations = budgetRows.filter((row) => !spaceId || String(row.space_id || "") === spaceId).map((row) => ({ id: String(row.id), month: String(row.month), categoryId: String(row.category_id),
      assignedMinor: Number(row.assigned_minor || 0), spaceId: nullableString(row.space_id), concept: String(row.concept || "Asignación base"), conceptId: nullableString(row.concept_id),
      sourceTaskId: nullableString(row.source_task_id), allocationType: String(row.allocation_type || "base") === "additional" ? "additional" as const : "base" as const,
      createdAt: String(row.created_at || ""), updatedAt: String(row.updated_at || "") }));
    const balanceTransactions = transactions.map((transaction) => ({ type: transaction.type, accountId: transaction.accountId, destinationAccountId: transaction.destinationAccountId,
      amountMinor: transaction.amountMinor, feeMinor: transaction.feeMinor, rechargeTaxMinor: transaction.rechargeTaxMinor, occurredOn: transaction.occurredOn, status: transaction.status }));
    const currentDate = today();
    const currentLiquid = accounts.filter((account) => !account.archived && account.type !== "credit")
      .reduce((sum, account) => sum + calculateAccountBalance(account.id, account.openingBalanceMinor, account.openingBalanceDate, currentDate, balanceTransactions), 0);
    const bufferSpaces = await hasColumn("finance_spaces", "safety_buffer_minor") ? (await query(`SELECT s.id,s.active,s.safety_buffer_minor,COALESCE(json_group_array(fsa.account_id) FILTER(WHERE fsa.account_id IS NOT NULL),'[]') account_ids FROM finance_spaces s LEFT JOIN finance_space_accounts fsa ON fsa.owner_id=s.owner_id AND fsa.space_id=s.id WHERE s.owner_id=? GROUP BY s.id,s.active,s.safety_buffer_minor`).bind(ownerId).all<Row>()).results : [];
    const spaceByAccount = new Map<string, string>();
    for (const row of bufferSpaces) {
      if (!bool(row.active)) continue;
      try {
        const ids = JSON.parse(String(row.account_ids || "[]"));
        if (Array.isArray(ids)) for (const id of ids) spaceByAccount.set(String(id), String(row.id));
      } catch { /* malformed account lists do not establish coverage */ }
    }
    for (const account of accounts) account.balanceMinor = calculateAccountBalance(account.id, account.openingBalanceMinor, account.openingBalanceDate, currentDate, balanceTransactions);
    const finance: FinanceState = {
      ...emptyFinance, accounts, transactions, budgetAllocations,
      obligations: obligations.map(item => ({ ...item, effectiveSpaceId: item.spaceId || (item.accountId ? spaceByAccount.get(item.accountId) : null) || null })),
      goals: goals.map(item => ({ ...item, effectiveSpaceId: item.spaceId || (item.accountId ? spaceByAccount.get(item.accountId) : null) || null })),
      occurrences, goalEntries, settings,
      spaces: bufferSpaces.map(row => ({ id: String(row.id), name: "", active: bool(row.active), safetyBufferMinor: row.safety_buffer_minor == null ? null : Number(row.safety_buffer_minor), accountIds: (() => { try { const ids=JSON.parse(String(row.account_ids||"[]")); return Array.isArray(ids)?ids.map(String):[]; } catch { return []; } })() })), selectedSpaceId: spaceId, legacySafetyBufferMinor: settings.safetyBufferMinor,
      budgets: [], concepts: [], categories: [], conceptCategories: [], taskBudgetAllocations: taskAllocationRows.map(row => ({ id: String(row.id), taskId: String(row.task_id), budgetId: String(row.budget_id), amountMinor: Number(row.amount_minor || 0), month: String(row.month) } as FinanceTaskBudgetAllocation)), incomeBudgets: [], taskSpend: {}, taskSpendByMonth: {}, projectSpend: {}, cashflow: [],
      summary: { liquidMinor: currentLiquid, budgetRemainingMinor: 0, obligationReservedMinor: 0, goalReservedMinor: 0, coveredByBudgetMinor: 0, obligationCoverageMinor: 0, obligationUncoveredMinor: 0, obligationCoverageUnknownMinor: 0, committedMinor: 0, safetyBufferMinor: settings.safetyBufferMinor, uncommittedMinor: 0 },
      audits: scopedAuditRows.map((row) => ({ id: String(row.id), entityType: String(row.entity_type), entityId: String(row.entity_id), action: String(row.action), metadata: "", occurredAt: String(row.occurred_at || "") })),
    };
    finance.fundFlowAccounting = await readFundFlowAccounting(async (sql, ...bindings) => (await database.prepare(sql).bind(...bindings).all<Row>()).results, ownerId, spaceId, asOfDate);
    const snapshot = calculateFinanceAvailabilityAtDate(scopeFinanceState(finance, spaceId), asOfDate, includeUncertain, currentDate);
    const cap = <T,>(items: T[]) => ({ items: items.slice(0, detailLimit), total: items.length, truncated: items.length > detailLimit });
    const incomeConsideredMinor = snapshot.expectedIncome.reduce((sum, item) => sum + item.remainingMinor, 0);
    const incomeExcludedMinor = snapshot.excludedIncome.reduce((sum, item) => sum + item.remainingMinor, 0);
    const reliableIncomeMinor = snapshot.expectedIncome.filter((item) => item.reliable === true).reduce((sum, item) => sum + item.remainingMinor, 0);
    const uncertainIncomeMinor = snapshot.expectedIncome.filter((item) => item.reliable !== true).reduce((sum, item) => sum + item.remainingMinor, 0);
    const closedShortfallMinor = snapshot.closedIncome.filter((item) => item.status === "paid").reduce((sum, item) => sum + Math.max(0, item.expectedMinor - item.receivedMinor), 0);
    const incomeRows = snapshot.expectedIncome.map((item) => ({ ...item, overdueFromPriorMonth: item.dueDate < `${month}-01` }));
    const excludedIncomeRows = snapshot.excludedIncome.map((item) => ({ ...item, overdueFromPriorMonth: item.dueDate < `${month}-01` }));
    const expenseObligationRows = snapshot.expenseObligations.map((item) => ({ ...item, includedInCommitmentCalculation: item.commitmentTreatment !== "excluded_closed" }));
    return {
      scope: "owner_private", methodology: "financial-day-v1", status: snapshot.status, financeSpaceId: spaceId,
      date: asOfDate, asOfDate, timezone: HOME_TIME_ZONE, configuredFinanceTimezone: settings.timezone, currency: settings.currency, scenario,
      budgetHorizon: { type: "selected_month_full_commitment", month: month, through: `${month}-${String(daysInMonth(month)).padStart(2, "0")}` },
      ...(snapshot.status === "insufficient_history" ? { reason: snapshot.reason, metrics: null } : {
        metrics: { liquidConfirmedMinor: snapshot.liquidMinor, committedMinor: snapshot.committedMinor, availableWithoutCommitmentsMinor: snapshot.uncommittedMinor,
          afterIncomeMinor: snapshot.afterIncomeMinor, cashflowProjectedMinor: snapshot.cashflowProjectedMinor, cashflowMode: snapshot.cashflowMode,
          cashflowChangeMinor: snapshot.cashflowChangeMinor, confirmedIncomeThroughDateMinor: snapshot.confirmedIncomeMinor,
          confirmedExpenseDebitsThroughDateMinor: snapshot.confirmedExpenseDebitMinor, realizedMonthFlowThroughDateMinor: snapshot.flowMinor },
        commitments: { budgetRemainingMinor: snapshot.budgetRemainingMinor, thirdPartyOutstandingMinor: snapshot.thirdPartyOutstandingMinor, obligationsReservedOutsideBudgetMinor: snapshot.obligationReservedMinor,
          goalReservedMinor: snapshot.goalReservedMinor, safetyBufferMinor: snapshot.safetyMinor, obligationProvisionsIncludedInBudgetCalculationMinor: snapshot.coveredByBudgetMinor,
          obligationCoverageMinor: snapshot.obligationCoverageMinor, obligationUncoveredMinor: snapshot.obligationUncoveredMinor,
          obligationCoverageUnknownMinor: snapshot.obligationCoverageUnknownMinor,
          categories: cap(snapshot.budgetBreakdown), expenseObligations: cap(expenseObligationRows),
          excludedFromAvailableToSpend: ["Gastos estimados de tareas no presupuestados", "No se suma por segunda vez una obligación incluida en su sobre presupuestario"] },
        income: { consideredMinor: incomeConsideredMinor, excludedMinor: incomeExcludedMinor, closedPaidShortfallHistoricalMinor: closedShortfallMinor,
          reliableConsideredMinor: reliableIncomeMinor, uncertainConsideredMinor: uncertainIncomeMinor,
          overdueFromPriorMonthsMinor: snapshot.expectedIncome.filter((item) => item.dueDate < `${month}-01`).reduce((sum, item) => sum + item.remainingMinor, 0),
          considered: cap(incomeRows), excluded: cap(excludedIncomeRows), closed: cap(snapshot.closedIncome) },
        cashflow: { mode: snapshot.cashflowMode, projectedBalanceMinor: snapshot.cashflowProjectedMinor, projectedOwnBalanceMinor: snapshot.cashflowOwnProjectedMinor, ownTransitMinor: snapshot.ownTransitMinor, changeMinor: snapshot.cashflowChangeMinor,
          events: cap(snapshot.cashflowEvents), truncated: snapshot.cashflowDetailsTruncated },
        detailTruncated: snapshot.budgetBreakdown.length > detailLimit || snapshot.expectedIncome.length > detailLimit
          || snapshot.excludedIncome.length > detailLimit || snapshot.closedIncome.length > detailLimit || snapshot.expenseObligations.length > detailLimit || snapshot.cashflowDetailsTruncated,
      }),
    };
  };

  const listBudgetAllocations = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput); const clauses = ["b.owner_id=?"]; const bindings: unknown[] = [ownerId]; const month = cleanText(input.month); const categoryId = optionalId(input.category_id, "La categoría"); const allocationType = cleanText(input.allocation_type); const spaceId = await validatedFinanceSpace(input.finance_space_id);
    if (month) { if (!/^\d{4}-\d{2}$/.test(month)) throw new McpReadError("El mes debe usar YYYY-MM."); clauses.push("b.month=?"); bindings.push(month); }
    if (categoryId) { clauses.push("b.category_id=?"); bindings.push(categoryId); }
    if (spaceId) { clauses.push("b.space_id=?"); bindings.push(spaceId); }
    if (allocationType) { clauses.push("b.allocation_type=?"); bindings.push(allocationType); }
    const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("instr(lower(b.concept),lower(?))>0"); bindings.push(search); }
    const where = clauses.join(" AND ");
    const [total, rows] = await Promise.all([
      query(`SELECT COUNT(*) total FROM finance_budgets b WHERE ${where}`).bind(...bindings).first<{ total: number }>(),
      query(`SELECT b.*,c.name category_name,c.color category_color FROM finance_budgets b LEFT JOIN finance_categories c ON c.id=b.category_id AND c.owner_id=b.owner_id WHERE ${where} ORDER BY b.month DESC,c.name,b.created_at LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(),
    ]);
    const ids = rows.results.map((row) => String(row.id));
    const linksReady = await hasColumn("finance_task_budget_allocations", "budget_id");
    const links = linksReady && ids.length ? await query(`SELECT l.id allocation_id,l.task_id,l.budget_id,l.amount_minor,t.title task_title FROM finance_task_budget_allocations l LEFT JOIN home_tasks t ON t.id=l.task_id AND t.user_id=? WHERE l.owner_id=? AND l.budget_id IN (${ids.map(() => "?").join(",")})`).bind(shared, ownerId, ...ids).all<Row>() : { results: [] as Row[] };
    const items = rows.results.map((row) => ({
      id: String(row.id), month: String(row.month), categoryId: String(row.category_id), categoryName: nullableString(row.category_name), categoryColor: nullableString(row.category_color),
      assignedMinor: Number(row.assigned_minor || 0), concept: String(row.concept || ""), allocationDetail: String(row.allocation_detail || ""), conceptId: nullableString(row.concept_id), sourceTaskId: nullableString(row.source_task_id),
      allocationType: String(row.allocation_type || "base"), taskPortions: links.results.filter((link) => String(link.budget_id) === String(row.id)).map((link) => ({ allocationId: String(link.allocation_id), taskId: String(link.task_id), taskTitle: nullableString(link.task_title), amountMinor: Number(link.amount_minor || 0) })),
      createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at),
    }));
    return { scope: "owner_private", financeSpaceId: spaceId, items, page: pagination(offset, limit, items.length, countOf(total)) };
  };

  const listObligations = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput);
    const kind = cleanText(input.kind) || "all";
    const status = cleanText(input.status);
    if (!["all", "expense", "income"].includes(kind)) throw new McpReadError("Tipo de obligación inválido.");
    if (status && !["all", "active", "stopped", "inactive"].includes(status)) throw new McpReadError("Estado de obligación inválido.");
    const clauses = ["o.owner_id=?"];
    const bindings: unknown[] = [ownerId];
    const queryText = cleanText(input.query);
    if (queryText) { if (queryText.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("(instr(lower(o.title),lower(?))>0 OR instr(lower(o.concept),lower(?))>0)"); bindings.push(queryText, queryText); }
    if (kind !== "all") { clauses.push("o.kind=?"); bindings.push(kind); }
    if (status === "active") clauses.push("o.active=1 AND o.stopped_from_month IS NULL");
    else if (status === "stopped") clauses.push("o.stopped_from_month IS NOT NULL");
    else if (status === "inactive") clauses.push("o.active=0 AND o.stopped_from_month IS NULL");
    else if (input.active_only !== false && status !== "all") clauses.push("o.active=1 AND o.stopped_from_month IS NULL");
    else if (input.active_only !== false && !status && input.stopped_only !== true) clauses.push("o.active=1 AND o.stopped_from_month IS NULL");
    if (input.stopped_only === true) clauses.push("o.stopped_from_month IS NOT NULL");
    if (input.stopped_only === false) clauses.push("o.stopped_from_month IS NULL");
    const mode = cleanText(input.payment_mode);
    if (mode && !["fixed", "variable"].includes(mode)) throw new McpReadError("Modalidad de obligación inválida.");
    if (mode) { clauses.push("((o.kind='income' AND o.income_payment_mode=?) OR (o.kind='expense' AND o.expense_payment_mode=?))"); bindings.push(mode, mode); }
    const month = cleanText(input.month);
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new McpReadError("El mes debe usar YYYY-MM.");
    const from = dateValue(input.period_from, "El período inicial") || (month ? `${month}-01` : "");
    const to = dateValue(input.period_to, "El período final") || (month ? `${monthNext(month)}-01` : "");
    const toExclusive = to && input.period_to !== undefined ? nextDate(to) : to;
    const dueFrom = dateValue(input.due_from, "La fecha inicial");
    const dueTo = dateValue(input.due_to, "La fecha final");
    if (from && to && from > to || dueFrom && dueTo && dueFrom > dueTo) throw new McpReadError("La fecha inicial no puede ser posterior a la final.");
    if (dueFrom) { clauses.push("o.next_due_date>=?"); bindings.push(dueFrom); }
    if (dueTo) { clauses.push("o.next_due_date<=?"); bindings.push(dueTo); }
    if (from || to) {
      const parts = ["x.owner_id=o.owner_id", "x.obligation_id=o.id"];
      const periodBindings: unknown[] = [];
      if (from) { parts.push("x.due_date>=?"); periodBindings.push(from); }
      if (toExclusive) { parts.push("x.due_date<?"); periodBindings.push(toExclusive); }
      clauses.push(`(EXISTS (SELECT 1 FROM finance_obligation_occurrences x WHERE ${parts.join(" AND ")}) OR (o.next_due_date>=? AND o.next_due_date<?))`);
      bindings.push(...periodBindings, from || "0000-01-01", toExclusive || "9999-12-31");
    }
    const where = clauses.join(" AND ");
    const total = countOf(await query(`SELECT COUNT(*) total FROM finance_obligations o WHERE ${where}`).bind(...bindings).first<{ total: number }>());
    const rows = await query(`SELECT o.*,a.name account_name,c.name category_name,(SELECT COALESCE(SUM(t.amount_minor),0) FROM finance_transactions t JOIN finance_obligation_occurrences x ON x.id=t.obligation_occurrence_id AND x.owner_id=t.owner_id WHERE t.owner_id=o.owner_id AND x.obligation_id=o.id AND t.status='confirmed') total_paid_minor,(SELECT MAX(t.occurred_on) FROM finance_transactions t JOIN finance_obligation_occurrences x ON x.id=t.obligation_occurrence_id AND x.owner_id=t.owner_id WHERE t.owner_id=o.owner_id AND x.obligation_id=o.id AND t.status='confirmed') last_payment_on FROM finance_obligations o LEFT JOIN finance_accounts a ON a.id=o.account_id AND a.owner_id=o.owner_id LEFT JOIN finance_categories c ON c.id=o.category_id AND c.owner_id=o.owner_id WHERE ${where} ORDER BY o.active DESC,o.next_due_date,o.title LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>();
    const ids = rows.results.map((row) => String(row.id));
    const occurrenceCounts = ids.length ? (await query(`SELECT obligation_id,COUNT(*) total FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id IN (${ids.map(() => "?").join(",")}) GROUP BY obligation_id`).bind(ownerId, ...ids).all<Row>()).results : [];
    const occurrences = ids.length ? (await query(`SELECT x.*,o.title obligation_title,o.kind obligation_kind,o.active obligation_active,o.income_payment_mode,o.expense_payment_mode,o.stopped_from_month FROM finance_obligation_occurrences x JOIN finance_obligations o ON o.id=x.obligation_id AND o.owner_id=x.owner_id WHERE x.owner_id=? AND x.obligation_id IN (${ids.map(() => "?").join(",")}) ORDER BY x.due_date,x.created_at LIMIT ${ids.length * MAX_DETAIL_ITEMS}`).bind(ownerId, ...ids).all<Row>()).results : [];
    const occurrenceCount = new Map(occurrenceCounts.map((row) => [String(row.obligation_id), Number(row.total || 0)]));
    const linkedPayments = ids.length ? (await query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND t.obligation_occurrence_id IN (SELECT x.id FROM finance_obligation_occurrences x WHERE x.owner_id=? AND x.obligation_id IN (${ids.map(() => "?").join(",")})) ORDER BY t.occurred_on DESC,t.created_at DESC LIMIT 1000`).bind(ownerId, ownerId, ...ids).all<Row>()).results : [];
    const occurrenceById = new Map(occurrences.map((item) => [String(item.id), String(item.obligation_id)]));
    const paymentsByOccurrence = new Map<string, ReturnType<typeof mapTransaction>[]>();
    for (const payment of linkedPayments) { const occurrence = String(payment.obligation_occurrence_id); const list = paymentsByOccurrence.get(occurrence) || []; list.push(mapTransaction(payment)); paymentsByOccurrence.set(occurrence, list); }
    const items = rows.results.map((row) => {
      const id = String(row.id); const related = occurrences.filter((item) => String(item.obligation_id) === id).slice(0, MAX_DETAIL_ITEMS);
      return { ...mapObligation(row), totalPaidMinor: Number(row.total_paid_minor || 0), lastPaymentOn: nullableString(row.last_payment_on), occurrences: related.map((occurrence) => ({ ...mapOccurrence(occurrence), paymentHistory: paymentsByOccurrence.get(String(occurrence.id)) || [] })), occurrencePage: pagination(0, MAX_DETAIL_ITEMS, related.length, occurrenceCount.get(id) || 0), paymentHistory: linkedPayments.filter((payment) => occurrenceById.get(String(payment.obligation_occurrence_id)) === id).slice(0, 10).map(mapTransaction), paymentHistoryPage: pagination(0, 10, Math.min(10, linkedPayments.filter((payment) => occurrenceById.get(String(payment.obligation_occurrence_id)) === id).length), linkedPayments.filter((payment) => occurrenceById.get(String(payment.obligation_occurrence_id)) === id).length) };
    });
    return { scope: "owner_private", filters: { kind, status: status || (input.active_only === false ? "all" : "active"), month: month || null, paymentMode: mode || null, stoppedOnly: input.stopped_only ?? null }, items, page: pagination(offset, limit, items.length, total) };
  };

  const listObligationOccurrences = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput);
    const clauses = ["x.owner_id=?"];
    const bindings: unknown[] = [ownerId];
    const queryText = cleanText(input.query);
    if (queryText) { if (queryText.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("(instr(lower(f.title),lower(?))>0 OR instr(lower(f.concept),lower(?))>0)"); bindings.push(queryText, queryText); }
    const obligationId = optionalId(input.obligation_id, "La obligación");
    if (obligationId) { clauses.push("x.obligation_id=?"); bindings.push(obligationId); }
    const kind = cleanText(input.kind);
    if (kind) { clauses.push("f.kind=?"); bindings.push(kind); }
    const mode = cleanText(input.payment_mode);
    if (mode) { clauses.push("((f.kind='income' AND f.income_payment_mode=?) OR (f.kind='expense' AND f.expense_payment_mode=?))"); bindings.push(mode, mode); }
    if (input.stopped_only === true) clauses.push("f.stopped_from_month IS NOT NULL");
    if (input.stopped_only === false) clauses.push("f.stopped_from_month IS NULL");
    const status = cleanText(input.status);
    if (status && status !== "all") { if (!["pending", "partial", "paid", "cancelled"].includes(status)) throw new McpReadError("Estado de ocurrencia inválido."); clauses.push("x.status=?"); bindings.push(status); }
    const month = cleanText(input.month);
    if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new McpReadError("El mes debe usar YYYY-MM.");
    const from = dateValue(input.period_from, "El período inicial") || dateValue(input.due_from, "La fecha inicial") || (month ? `${month}-01` : "");
    const to = dateValue(input.period_to, "El período final") || dateValue(input.due_to, "La fecha final") || (month ? `${month}-${String(daysInMonth(month)).padStart(2,"0")}` : "");
    if (from && to && from > to) throw new McpReadError("La fecha inicial no puede ser posterior a la final.");
    if (from) { clauses.push("x.due_date>=?"); bindings.push(from); }
    if (to) { clauses.push("x.due_date<=?"); bindings.push(to); }
    const where = clauses.join(" AND ");
    const total = countOf(await query(`SELECT COUNT(*) total FROM finance_obligation_occurrences x JOIN finance_obligations f ON f.id=x.obligation_id AND f.owner_id=x.owner_id WHERE ${where}`).bind(...bindings).first<{ total: number }>());
    const rows = await query(`SELECT x.*,f.title obligation_title,f.kind obligation_kind,f.active obligation_active,f.income_payment_mode,f.expense_payment_mode,f.stopped_from_month FROM finance_obligation_occurrences x JOIN finance_obligations f ON f.id=x.obligation_id AND f.owner_id=x.owner_id WHERE ${where} ORDER BY x.due_date,x.created_at LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>();
    const ids = rows.results.map((row) => String(row.id));
    const transactions = await paymentsForOccurrences(ids);
    const payments = new Map<string, ReturnType<typeof mapTransaction>[]>();
    for (const row of transactions) { const occurrence = String(row.obligation_occurrence_id); const list = payments.get(occurrence) || []; list.push(mapTransaction(row)); payments.set(occurrence, list); }
    const items = rows.results.map((row) => ({ ...mapOccurrence(row), paymentHistory: payments.get(String(row.id)) || [] }));
    return { scope: "owner_private", filters: { obligationId: obligationId || null, kind: kind || "all", paymentMode: mode || "all", status: status || "all", month: month || null, stoppedOnly: input.stopped_only ?? null }, items, page: pagination(offset, limit, items.length, total) };
  };

  const getObligation = async (input: Record<string, unknown>) => {
    const id = requiredId(input.obligation_id, "La obligación");
    const row = await query("SELECT o.*,a.name account_name,c.name category_name,(SELECT COALESCE(SUM(t.amount_minor),0) FROM finance_transactions t JOIN finance_obligation_occurrences x ON x.id=t.obligation_occurrence_id AND x.owner_id=t.owner_id WHERE t.owner_id=o.owner_id AND x.obligation_id=o.id AND t.status='confirmed') total_paid_minor,(SELECT MAX(t.occurred_on) FROM finance_transactions t JOIN finance_obligation_occurrences x ON x.id=t.obligation_occurrence_id AND x.owner_id=t.owner_id WHERE t.owner_id=o.owner_id AND x.obligation_id=o.id AND t.status='confirmed') last_payment_on FROM finance_obligations o LEFT JOIN finance_accounts a ON a.id=o.account_id AND a.owner_id=o.owner_id LEFT JOIN finance_categories c ON c.id=o.category_id AND c.owner_id=o.owner_id WHERE o.id=? AND o.owner_id=?").bind(id, ownerId).first<Row>();
    if (!row) throw new McpReadError("Obligación no encontrada.", "not_found");
    const { limit, offset } = page(input as PageInput);
    const occurrences = await listObligationOccurrences({ obligation_id: id, status: "all", limit, cursor: input.cursor });
    const transactionsPage = await query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND t.obligation_occurrence_id IN (SELECT id FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=?) ORDER BY t.occurred_on DESC,t.created_at DESC LIMIT ? OFFSET ?`).bind(ownerId, ownerId, id, limit, offset).all<Row>();
    const transactionTotal = countOf(await query("SELECT COUNT(*) total FROM finance_transactions t WHERE t.owner_id=? AND t.obligation_occurrence_id IN (SELECT id FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=?)").bind(ownerId, ownerId, id).first<{ total: number }>());
    const transactions = transactionsPage.results.map(mapTransaction);
    return { scope: "owner_private", obligation: { ...mapObligation(row), totalPaidMinor: Number(row.total_paid_minor || 0), lastPaymentOn: nullableString(row.last_payment_on) }, relationships: { occurrences, transactions: { scope: "owner_private", items: transactions, page: pagination(offset, limit, transactions.length, transactionTotal) } } };
  };

  const listGoals = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const status = cleanText(input.status) || "all"; if (!["all", "active", "funded", "completed"].includes(status)) throw new McpReadError("Estado de meta inválido."); const clauses = ["g.owner_id=?"]; const bindings: unknown[] = [ownerId]; if (status !== "all") { clauses.push("g.status=?"); bindings.push(status); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_goals g WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT g.*,a.name account_name,c.name category_name,t.title task_title,p.name project_name,(SELECT COUNT(*) FROM finance_goal_entries e WHERE e.owner_id=g.owner_id AND e.goal_id=g.id AND e.voided_at IS NULL) contribution_count FROM finance_goals g LEFT JOIN finance_accounts a ON a.id=g.account_id AND a.owner_id=g.owner_id LEFT JOIN finance_categories c ON c.id=g.category_id AND c.owner_id=g.owner_id LEFT JOIN home_tasks t ON t.id=g.linked_task_id AND t.user_id=? LEFT JOIN home_projects p ON p.id=g.linked_project_id AND p.scope_id=? WHERE ${where} ORDER BY g.status,g.target_date,g.title LIMIT ? OFFSET ?`).bind(shared, shared, ...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapGoal); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };
  const listGoalEntries = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["e.owner_id=?"]; const bindings: unknown[] = [ownerId]; const goalId = optionalId(input.goal_id, "La meta"); if (goalId) { clauses.push("e.goal_id=?"); bindings.push(goalId); } const from = dateValue(input.date_from, "La fecha inicial"); const to = dateValue(input.date_to, "La fecha final"); if (from) { clauses.push("e.occurred_on>=?"); bindings.push(from); } if (to) { clauses.push("e.occurred_on<=?"); bindings.push(to); } if (input.include_voided !== true) clauses.push("e.voided_at IS NULL"); const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_goal_entries e WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT e.*,g.title goal_title FROM finance_goal_entries e LEFT JOIN finance_goals g ON g.id=e.goal_id AND g.owner_id=e.owner_id WHERE ${where} ORDER BY e.occurred_on DESC,e.created_at DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map((row) => ({ id: String(row.id), goalId: String(row.goal_id), goalTitle: nullableString(row.goal_title), amountMinor: Number(row.amount_minor || 0), occurredOn: String(row.occurred_on), concept: String(row.concept || ""), note: String(row.note || ""), voidedAt: nullableString(row.voided_at), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) })); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };
  const getGoal = async (input: Record<string, unknown>) => { const id = requiredId(input.goal_id, "La meta"); const row = await query("SELECT g.*,a.name account_name,c.name category_name,t.title task_title,p.name project_name,(SELECT COUNT(*) FROM finance_goal_entries e WHERE e.owner_id=g.owner_id AND e.goal_id=g.id AND e.voided_at IS NULL) contribution_count FROM finance_goals g LEFT JOIN finance_accounts a ON a.id=g.account_id AND a.owner_id=g.owner_id LEFT JOIN finance_categories c ON c.id=g.category_id AND c.owner_id=g.owner_id LEFT JOIN home_tasks t ON t.id=g.linked_task_id AND t.user_id=? LEFT JOIN home_projects p ON p.id=g.linked_project_id AND p.scope_id=? WHERE g.id=? AND g.owner_id=?").bind(shared, shared, id, ownerId).first<Row>(); if (!row) throw new McpReadError("Meta no encontrada.", "not_found"); return { scope: "owner_private", goal: mapGoal(row), relationships: { entries: await listGoalEntries({ goal_id: id, include_voided: true, limit: 50 }), transactions: await searchTransactions({ goal_id: id, include_voided: true, limit: 50 }) } }; };

  const getFinanceReport = async (input: Record<string, unknown>) => {
    const groupBy = cleanText(input.group_by) || "day";
    if (!["day", "month", "category", "concept", "account", "project", "task", "type", "status"].includes(groupBy)) throw new McpReadError("Agrupación financiera inválida.");
    const spaceId = await validatedFinanceSpace(input.finance_space_id);
    const accountId = optionalId(input.account_id, "La cuenta");
    if (accountId && !await query("SELECT id FROM finance_accounts WHERE id=? AND owner_id=?").bind(accountId, ownerId).first<Row>()) throw new McpReadError("Cuenta no encontrada.", "not_found");
    const tax = await hasColumn("finance_transactions", "recharge_tax_minor") ? "COALESCE(t.recharge_tax_minor,0)" : "0";
    const distributionsReady = await hasColumn("finance_transaction_distributions", "transaction_id");
    const conceptsReady = await hasColumn("finance_transactions", "concept_id") && await hasColumn("finance_concepts", "concept");
    const groupExpressions: Record<string, string> = { day: "substr(t.occurred_on,1,10)", month: "substr(t.occurred_on,1,7)", category: "COALESCE(c.name,'Sin categoría')", concept: conceptsReady ? "COALESCE(fc.concept,'Sin concepto')" : "'Sin concepto'", account: "COALESCE(a.name,'Sin cuenta')", project: "COALESCE(hp.name,'Sin proyecto')", task: "COALESCE(ht.title,'Sin tarea')", type: "t.type", status: "t.status" };
    const groupExpression = groupExpressions[groupBy];
    const { limit, offset } = page(input as PageInput); const clauses = ["t.owner_id=?"]; const bindings: unknown[] = [ownerId]; const from = dateValue(input.date_from, "La fecha inicial"); const to = dateValue(input.date_to, "La fecha final");
    const linkedSpacesReady = await hasColumn("finance_transactions", "obligation_occurrence_id") && await hasColumn("finance_obligations", "space_id");
    const reportSpace = (alias: string) => {
      const bankSpace = `(SELECT sa.space_id FROM finance_space_accounts sa JOIN finance_spaces s ON s.owner_id=sa.owner_id AND s.id=sa.space_id AND s.active=1 WHERE sa.owner_id=${alias}.owner_id AND sa.account_id=${alias}.account_id)`;
      if (!linkedSpacesReady) return bankSpace;
      const obligationJoin = `FROM finance_obligation_occurrences oc JOIN finance_obligations o ON o.owner_id=oc.owner_id AND o.id=oc.obligation_id WHERE oc.owner_id=${alias}.owner_id AND oc.id=${alias}.obligation_occurrence_id`;
      return `CASE WHEN EXISTS (SELECT 1 ${obligationJoin}) THEN (SELECT COALESCE((SELECT s.id FROM finance_spaces s WHERE s.owner_id=o.owner_id AND s.id=o.space_id AND s.active=1),(SELECT sa.space_id FROM finance_space_accounts sa JOIN finance_spaces s ON s.owner_id=sa.owner_id AND s.id=sa.space_id AND s.active=1 WHERE sa.owner_id=o.owner_id AND sa.account_id=o.account_id)) ${obligationJoin}) ELSE ${bankSpace} END`;
    };
    if (accountId) { clauses.push("t.account_id=?"); bindings.push(accountId); }
    if (spaceId) { clauses.push(`${reportSpace("t") }=?`); bindings.push(spaceId); }
    if (from) { clauses.push("t.occurred_on>=?"); bindings.push(from); } if (to) { clauses.push("t.occurred_on<=?"); bindings.push(to); }
    if (from && to && from > to) throw new McpReadError("La fecha inicial no puede ser posterior a la final.");
    const type = cleanText(input.type); if (type) { clauses.push("t.type=?"); bindings.push(type); }
    const status = cleanText(input.status); if (status && status !== "all") { clauses.push("t.status=?"); bindings.push(status); } else if (input.include_voided !== true) clauses.push("t.status!='voided'");
    const categoryId = optionalId(input.category_id, "La categoría");
    if (categoryId) { clauses.push(distributionsReady ? "(t.category_id=? OR t.fee_category_id=? OR EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.category_id=?))" : "(t.category_id=? OR t.fee_category_id=?)"); bindings.push(categoryId, categoryId); if (distributionsReady) bindings.push(categoryId); }
    const conceptId = optionalId(input.concept_id, "El concepto");
    if (conceptId) { clauses.push(distributionsReady ? `(${conceptsReady ? "t.concept_id=?" : "0"} OR EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.concept_id=?))` : conceptsReady ? "t.concept_id=?" : "0"); if (conceptsReady) bindings.push(conceptId); if (distributionsReady) bindings.push(conceptId); }
    const projectId = optionalId(input.project_id, "El proyecto");
    if (projectId) { clauses.push(distributionsReady ? "(t.project_id=? OR EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.project_id=?))" : "t.project_id=?"); bindings.push(projectId); if (distributionsReady) bindings.push(projectId); }
    const taskId = optionalId(input.task_id, "La tarea");
    if (taskId) { clauses.push(distributionsReady ? "(t.task_id=? OR EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND td.task_id=?))" : "t.task_id=?"); bindings.push(taskId); if (distributionsReady) bindings.push(taskId); }
    const where = clauses.join(" AND ");
    const fundsReady = await hasColumn("finance_fund_flow_links", "transaction_id");
    const linkedPrincipal = fundsReady ? "EXISTS (SELECT 1 FROM finance_fund_flow_links fl WHERE fl.owner_id=t.owner_id AND fl.transaction_id=t.id)" : "0";
    // Cash impact remains the bank ledger. Economic totals exclude linked principal.
    const economic = await query(`SELECT COALESCE(SUM(CASE WHEN t.type='income' AND NOT (${linkedPrincipal}) THEN t.amount_minor ELSE 0 END),0) income_minor,
      COALESCE(SUM(CASE WHEN t.type='expense' THEN (CASE WHEN ${linkedPrincipal} THEN 0 ELSE t.amount_minor END)+${tax}+COALESCE(t.fee_minor,0)
      WHEN t.type='transfer' THEN COALESCE(t.fee_minor,0) ELSE 0 END),0) expense_minor
      ${transactionJoins()} WHERE ${where} AND t.status='confirmed'`).bind(...bindings).first<Row>();
    const economicSummary = { incomeMinor: Number(economic?.income_minor || 0), expenseMinor: Number(economic?.expense_minor || 0) };
    if (groupBy === "category" || groupBy === "concept" || groupBy === "project" || groupBy === "task") {
      const hasLines = distributionsReady ? "EXISTS (SELECT 1 FROM finance_transaction_distributions td WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id)" : "0";
      const explicitRows = distributionsReady ? `SELECT t.id transaction_id,t.owner_id,t.occurred_on,t.type,t.status,t.account_id,td.task_id,td.project_id,td.category_id,td.concept_id,td.amount_minor gross_minor,0 recharge_tax_minor,0 fees_minor,-td.amount_minor net_cash_impact_minor FROM finance_transactions t JOIN finance_transaction_distributions td ON td.owner_id=t.owner_id AND td.transaction_id=t.id WHERE t.type='expense'` : "SELECT NULL transaction_id,NULL owner_id,NULL occurred_on,NULL type,NULL status,NULL account_id,NULL task_id,NULL project_id,NULL category_id,NULL concept_id,0 gross_minor,0 recharge_tax_minor,0 fees_minor,0 net_cash_impact_minor WHERE 0";
      const headerConcept = conceptsReady ? "t.concept_id" : "NULL";
      const taxRows = distributionsReady ? `SELECT t.id transaction_id,t.owner_id,t.occurred_on,t.type,t.status,t.account_id,t.task_id,t.project_id,t.category_id,${headerConcept} concept_id,0 gross_minor,${tax} recharge_tax_minor,0 fees_minor,-${tax} net_cash_impact_minor FROM finance_transactions t WHERE t.type='expense' AND (${tax})>0 AND ${hasLines}` : "SELECT NULL transaction_id,NULL owner_id,NULL occurred_on,NULL type,NULL status,NULL account_id,NULL task_id,NULL project_id,NULL category_id,NULL concept_id,0 gross_minor,0 recharge_tax_minor,0 fees_minor,0 net_cash_impact_minor WHERE 0";
      const simpleRows = `SELECT t.id transaction_id,t.owner_id,t.occurred_on,t.type,t.status,t.account_id,t.task_id,t.project_id,t.category_id,${headerConcept} concept_id,CASE WHEN t.type IN ('income','expense','adjustment') THEN t.amount_minor ELSE 0 END gross_minor,CASE WHEN t.type='expense' THEN ${tax} ELSE 0 END recharge_tax_minor,0 fees_minor,CASE WHEN t.type='income' THEN t.amount_minor WHEN t.type='expense' THEN -(t.amount_minor+${tax}) WHEN t.type='adjustment' THEN t.amount_minor ELSE 0 END net_cash_impact_minor FROM finance_transactions t WHERE t.type IN ('income','expense','adjustment') AND NOT (${hasLines})`;
      const feeRows = `SELECT t.id transaction_id,t.owner_id,t.occurred_on,t.type,t.status,t.account_id,NULL task_id,NULL project_id,CASE WHEN t.type='transfer' THEN COALESCE(t.fee_category_id,t.category_id) ELSE t.fee_category_id END category_id,NULL concept_id,0 gross_minor,0 recharge_tax_minor,COALESCE(t.fee_minor,0) fees_minor,-COALESCE(t.fee_minor,0) net_cash_impact_minor FROM finance_transactions t WHERE t.type IN ('expense','transfer') AND COALESCE(t.fee_minor,0)>0`;
      const allocationWhere = ["x.owner_id=?"]; const allocationBindings: unknown[] = [ownerId];
      if (accountId) { allocationWhere.push("x.account_id=?"); allocationBindings.push(accountId); }
      if (spaceId) { allocationWhere.push(`EXISTS (SELECT 1 FROM finance_transactions ft WHERE ft.owner_id=x.owner_id AND ft.id=x.transaction_id AND ${reportSpace("ft") }=?)`); allocationBindings.push(spaceId); }
      if (from) { allocationWhere.push("x.occurred_on>=?"); allocationBindings.push(from); } if (to) { allocationWhere.push("x.occurred_on<=?"); allocationBindings.push(to); }
      if (type) { allocationWhere.push("x.type=?"); allocationBindings.push(type); }
      if (status && status !== "all") { allocationWhere.push("x.status=?"); allocationBindings.push(status); } else if (input.include_voided !== true) allocationWhere.push("x.status!='voided'");
      if (categoryId) { allocationWhere.push("x.category_id=?"); allocationBindings.push(categoryId); }
      if (conceptId) { allocationWhere.push("x.concept_id=?"); allocationBindings.push(conceptId); }
      if (projectId) { allocationWhere.push("x.project_id=?"); allocationBindings.push(projectId); }
      if (taskId) { allocationWhere.push("x.task_id=?"); allocationBindings.push(taskId); }
      const allocationExpression = groupBy === "category" ? "COALESCE(c.name,'Sin categoría')" : groupBy === "concept" ? (conceptsReady ? "COALESCE(fc.concept,'Sin concepto')" : "'Sin concepto'") : groupBy === "project" ? "COALESCE(hp.name,'Sin proyecto')" : "COALESCE(ht.title,'Sin tarea')";
      const allocationJoin = groupBy === "category" ? "LEFT JOIN finance_categories c ON c.owner_id=x.owner_id AND c.id=x.category_id" : groupBy === "concept" ? (conceptsReady ? "LEFT JOIN finance_concepts fc ON fc.owner_id=x.owner_id AND fc.id=x.concept_id" : "") : groupBy === "project" ? "LEFT JOIN home_projects hp ON hp.id=x.project_id AND hp.scope_id=?" : "LEFT JOIN home_tasks ht ON ht.id=x.task_id AND ht.user_id=?";
      const allocationJoinBindings: unknown[] = groupBy === "project" || groupBy === "task" ? [shared] : [];
      const allocationSource = `(${explicitRows} UNION ALL ${taxRows} UNION ALL ${simpleRows} UNION ALL ${feeRows})`;
      const allocationWhereSql = allocationWhere.join(" AND ");
      const allocationLinked = fundsReady ? "EXISTS (SELECT 1 FROM finance_fund_flow_links fl WHERE fl.owner_id=x.owner_id AND fl.transaction_id=x.transaction_id)" : "0";
      const allocationIncome = `COALESCE(SUM(CASE WHEN x.status='confirmed' AND x.type='income' AND NOT (${allocationLinked}) THEN x.gross_minor ELSE 0 END),0)`;
      const allocationExpense = `COALESCE(SUM(CASE WHEN x.status='confirmed' AND x.type IN ('expense','transfer') THEN
        (CASE WHEN x.type='expense' AND NOT (${allocationLinked}) THEN x.gross_minor ELSE 0 END)+x.recharge_tax_minor+x.fees_minor ELSE 0 END),0)`;
      const total = countOf(await query(`SELECT COUNT(*) total FROM (SELECT ${allocationExpression} group_key FROM ${allocationSource} x ${allocationJoin} WHERE ${allocationWhereSql} GROUP BY ${allocationExpression}) grouped`).bind(...allocationJoinBindings,...allocationBindings).first<{ total: number }>());
      const rows = await query(`SELECT ${allocationExpression} group_key,COUNT(DISTINCT x.transaction_id) transaction_count,COALESCE(SUM(x.gross_minor),0) gross_minor,COALESCE(SUM(x.recharge_tax_minor),0) recharge_tax_minor,COALESCE(SUM(x.fees_minor),0) fees_minor,COALESCE(SUM(x.net_cash_impact_minor),0) net_cash_impact_minor,${allocationIncome} economic_income_minor,${allocationExpense} economic_expense_minor FROM ${allocationSource} x ${allocationJoin} WHERE ${allocationWhereSql} GROUP BY ${allocationExpression} ORDER BY group_key COLLATE NOCASE LIMIT ? OFFSET ?`).bind(...allocationJoinBindings,...allocationBindings, limit, offset).all<Row>();
      const summary = await query(`SELECT COUNT(DISTINCT x.transaction_id) transaction_count,COALESCE(SUM(x.gross_minor),0) gross_minor,COALESCE(SUM(x.recharge_tax_minor),0) recharge_tax_minor,COALESCE(SUM(x.fees_minor),0) fees_minor,COALESCE(SUM(x.net_cash_impact_minor),0) net_cash_impact_minor,${allocationIncome} economic_income_minor,${allocationExpense} economic_expense_minor FROM ${allocationSource} x ${allocationJoin} WHERE ${allocationWhereSql}`).bind(...allocationJoinBindings,...allocationBindings).first<Row>();
      const items = rows.results.map((row) => ({ key: String(row.group_key || ""), transactionCount: Number(row.transaction_count || 0), grossMinor: Number(row.gross_minor || 0), rechargeTaxMinor: Number(row.recharge_tax_minor || 0), feesMinor: Number(row.fees_minor || 0), netCashImpactMinor: Number(row.net_cash_impact_minor || 0), economicIncomeMinor: Number(row.economic_income_minor || 0), economicExpenseMinor: Number(row.economic_expense_minor || 0) }));
      return { scope: "owner_private", groupBy, dateFrom: from || null, dateTo: to || null, financeSpaceId: spaceId, accountId, economicSummary: { incomeMinor: Number(summary?.economic_income_minor || 0), expenseMinor: Number(summary?.economic_expense_minor || 0) }, totalsBasis: "effective_category_or_concept_allocations", summary: { transactionCount: Number(summary?.transaction_count || 0), grossMinor: Number(summary?.gross_minor || 0), rechargeTaxMinor: Number(summary?.recharge_tax_minor || 0), feesMinor: Number(summary?.fees_minor || 0), netCashImpactMinor: Number(summary?.net_cash_impact_minor || 0) }, items, page: pagination(offset, limit, items.length, total) };
    }
    const economicColumns = `COALESCE(SUM(CASE WHEN t.status='confirmed' AND t.type='income' AND NOT (${linkedPrincipal}) THEN t.amount_minor ELSE 0 END),0) economic_income_minor,
      COALESCE(SUM(CASE WHEN t.status='confirmed' AND t.type='expense' THEN (CASE WHEN ${linkedPrincipal} THEN 0 ELSE t.amount_minor END)+${tax}+COALESCE(t.fee_minor,0)
      WHEN t.status='confirmed' AND t.type='transfer' THEN COALESCE(t.fee_minor,0) ELSE 0 END),0) economic_expense_minor`;
    const net = `COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount_minor WHEN t.type='expense' THEN -(t.amount_minor+${tax}+COALESCE(t.fee_minor,0)) WHEN t.type='adjustment' THEN t.amount_minor WHEN t.type='transfer' THEN -COALESCE(t.fee_minor,0) ELSE 0 END),0)`;
    const total = countOf(await query(`SELECT COUNT(*) total FROM (SELECT ${groupExpression} group_key ${transactionJoins()} WHERE ${where} GROUP BY ${groupExpression}) grouped`).bind(...bindings).first<{ total: number }>());
    const rows = await query(`SELECT ${groupExpression} group_key,COUNT(*) transaction_count,COALESCE(SUM(t.amount_minor),0) gross_minor,COALESCE(SUM(${tax}),0) recharge_tax_minor,COALESCE(SUM(t.fee_minor),0) fees_minor,${net} net_cash_impact_minor,${economicColumns} ${transactionJoins()} WHERE ${where} GROUP BY ${groupExpression} ORDER BY group_key DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>();
    const summary = await query(`SELECT COUNT(*) transaction_count,COALESCE(SUM(t.amount_minor),0) gross_minor,COALESCE(SUM(${tax}),0) recharge_tax_minor,COALESCE(SUM(t.fee_minor),0) fees_minor,${net} net_cash_impact_minor ${transactionJoins()} WHERE ${where}`).bind(...bindings).first<Row>();
    const items = rows.results.map((row) => ({ key: String(row.group_key || ""), transactionCount: Number(row.transaction_count || 0), grossMinor: Number(row.gross_minor || 0), rechargeTaxMinor: Number(row.recharge_tax_minor || 0), feesMinor: Number(row.fees_minor || 0), netCashImpactMinor: Number(row.net_cash_impact_minor || 0), economicIncomeMinor: Number(row.economic_income_minor || 0), economicExpenseMinor: Number(row.economic_expense_minor || 0) }));
    return { scope: "owner_private", groupBy, dateFrom: from || null, dateTo: to || null, financeSpaceId: spaceId, accountId, economicSummary, summary: { transactionCount: Number(summary?.transaction_count || 0), grossMinor: Number(summary?.gross_minor || 0), rechargeTaxMinor: Number(summary?.recharge_tax_minor || 0), feesMinor: Number(summary?.fees_minor || 0), netCashImpactMinor: Number(summary?.net_cash_impact_minor || 0) }, items, page: pagination(offset, limit, items.length, total) };
  };

  const listAuditLog = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["a.owner_id=?"]; const bindings: unknown[] = [ownerId]; const entityType = cleanText(input.entity_type); const domain = cleanText(input.domain); const entityId = optionalId(input.entity_id, "La entidad"); const action = cleanText(input.action); if (domain) { if (domain === "home") clauses.push("a.entity_type IN ('task','note','movement','area','project','event')"); else if (domain === "finance") clauses.push("a.entity_type IN ('account','category','budget','obligation','transaction','goal','goal_entry','finance_settings','settings')"); else throw new McpReadError("Dominio de auditoría inválido."); } if (entityType) { clauses.push("a.entity_type=?"); bindings.push(entityType); } if (entityId) { clauses.push("a.entity_id=?"); bindings.push(entityId); } if (action) { clauses.push("a.action=?"); bindings.push(action); } const from = dateValue(input.date_from, "La fecha inicial"); const to = dateValue(input.date_to, "La fecha final"); if (from) { clauses.push("substr(a.occurred_at,1,10)>=?"); bindings.push(from); } if (to) { clauses.push("substr(a.occurred_at,1,10)<=?"); bindings.push(to); } const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("(instr(lower(a.metadata),lower(?))>0 OR instr(lower(a.entity_id),lower(?))>0 OR instr(lower(a.action),lower(?))>0)"); const like = search; bindings.push(like, like, like); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM audit_log a WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT a.* FROM audit_log a WHERE ${where} ORDER BY a.occurred_at DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map((row) => ({ id: String(row.id), entityType: String(row.entity_type), entityId: String(row.entity_id), action: String(row.action), metadata: jsonObject(row.metadata), occurredAt: String(row.occurred_at) })); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };

  const getConfiguration = async (input: Record<string, unknown>) => {
    const section = cleanText(input.section) || "all";
    if (!["all", "home", "finance"].includes(section)) throw new McpReadError("Sección de configuración inválida.");
    const result: Record<string, unknown> = { scope: "owner_private", sections: [] };
    if (section === "all" || section === "home") {
      const workspace = await query("SELECT user_id,budget_limit,sort_mode,created_at,updated_at FROM home_workspaces WHERE user_id=?").bind(shared).first<Row>();
      const organization = await taskOrganizationConfig();
      result.home = { scope: "shared_household", budgetLimit: workspace?.budget_limit == null || workspace?.budget_limit === "" ? null : Number(workspace.budget_limit), sort: String(workspace?.sort_mode || "manual"), createdAt: nullableString(workspace?.created_at), updatedAt: nullableString(workspace?.updated_at), taskOrganization: { available: organization.ready, activeMode: organization.config.activeMode, activeProfileId: organization.config.activeProfileId, profiles: organization.config.profiles, favorites: organization.config.favorites } };
      (result.sections as string[]).push("home");
    }
    if (section === "all" || section === "finance") {
      const [settings, transactionsReady, settingsReady, stagedTransactionsReady, stagedSettingsReady, distributionsReady, stagedDistributionsReady] = await Promise.all([
        query("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>(),
        hasColumn("finance_transactions", "recharge_tax_minor"), hasColumn("finance_settings", "recharge_tax_rate_bps"),
        hasColumn("mcp_stage_finance_transactions", "recharge_tax_minor"), hasColumn("mcp_stage_finance_settings", "recharge_tax_rate_bps"),
        hasColumn("finance_transaction_distributions", "transaction_id"), hasColumn("mcp_stage_finance_transaction_distributions", "transaction_id"),
      ]);
      const workspaceReady = await Promise.all([
        hasColumn("finance_banks", "transfer_fees_json"), hasColumn("finance_spaces", "name"),
        hasColumn("finance_space_accounts", "account_id"), hasColumn("finance_space_preferences", "selected_space_id"),
      ]).then((values) => values.every(Boolean));
      const sensitiveReady = workspaceReady && await hasColumn("finance_accounts", "holder_identification");
      const [banks, spaces, preferences, accountRows] = workspaceReady ? await Promise.all([
        query("SELECT id,display_name,active,transfer_fees_json FROM finance_banks WHERE owner_id=? ORDER BY active DESC,display_name COLLATE NOCASE").bind(ownerId).all<Row>(),
        query("SELECT id,name,safety_buffer_minor,active FROM finance_spaces WHERE owner_id=? ORDER BY active DESC,name COLLATE NOCASE").bind(ownerId).all<Row>(),
        query("SELECT default_space_id,selected_space_id FROM finance_space_preferences WHERE owner_id=?").bind(ownerId).first<Row>(),
        input.include_sensitive_account_details === true && sensitiveReady
          ? query("SELECT id,name,bank_id,bank_name,currency,account_type,holder_name,holder_identification,account_number FROM finance_accounts WHERE owner_id=? ORDER BY archived,name").bind(ownerId).all<Row>()
          : Promise.resolve({ results: [] as Row[] }),
      ]) : [{ results: [] as Row[] }, { results: [] as Row[] }, null, { results: [] as Row[] }];
      const assignmentsReady = workspaceReady && await hasColumn("finance_space_accounts", "space_id");
      const assignments = assignmentsReady ? await query("SELECT space_id,account_id FROM finance_space_accounts WHERE owner_id=?").bind(ownerId).all<Row>() : { results: [] as Row[] };
      const accountIdsBySpace = new Map<string, string[]>();
      for (const row of assignments.results) { const key = String(row.space_id), ids = accountIdsBySpace.get(key) || []; ids.push(String(row.account_id)); accountIdsBySpace.set(key, ids); }
      result.finance = settings ? {
        currency: String(settings.currency || "DOP"), timezone: String(settings.timezone || "America/Santo_Domingo"), safetyBufferMinor: Number(settings.safety_buffer_minor || 0),
        transferSameBankRateBps: Number(settings.transfer_same_bank_rate_bps || 0), transferLbtrSurchargeMinor: Number(settings.transfer_lbtr_surcharge_minor || 0),
        transferAchRateBps: Number(settings.transfer_ach_rate_bps || 0), transferSameBankFeeMinor: Number(settings.transfer_same_bank_fee_minor || 0),
        transferAchFeeMinor: Number(settings.transfer_ach_fee_minor || 0), transferLbtrFeeMinor: Number(settings.transfer_lbtr_fee_minor || 0),
        transferBankFees: jsonObject(settings.transfer_bank_fees_json), rechargeTaxRateBps: Number(settings.recharge_tax_rate_bps ?? 20),
        rechargeSchemaReady: transactionsReady && settingsReady && stagedTransactionsReady && stagedSettingsReady,
        distributionSchemaReady: distributionsReady && stagedDistributionsReady, workspaceSchemaReady: workspaceReady,
        banks: banks.results.map((row) => ({ id: String(row.id), displayName: String(row.display_name), active: bool(row.active), transferFees: jsonObject(row.transfer_fees_json) })),
        spaces: spaces.results.map((row) => ({ id: String(row.id), name: String(row.name), active: bool(row.active), safetyBufferMinor: row.safety_buffer_minor == null ? null : Number(row.safety_buffer_minor), accountIds: accountIdsBySpace.get(String(row.id)) || [] })),
        defaultSpaceId: nullableString(preferences?.default_space_id), selectedSpaceId: nullableString(preferences?.selected_space_id),
        ...(input.include_sensitive_account_details === true ? { accountDetailsAvailable: sensitiveReady, accounts: accountRows.results.map((row) => ({ id: String(row.id), name: String(row.name), bankId: nullableString(row.bank_id), bankName: String(row.bank_name || ""), currency: String(row.currency || "DOP"), accountType: String(row.account_type || ""), holderName: String(row.holder_name || ""), holderIdentification: String(row.holder_identification || ""), accountNumber: String(row.account_number || "") })) } : {}),
        updatedAt: nullableString(settings.updated_at),
      } : null;
      (result.sections as string[]).push("finance");
    }
    return result;
  };

  const validateReferences = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput); const issues: Array<Record<string, unknown>> = []; const add = (entityType: string, entityId: string, relation: string, message: string, severity: "error" | "warning" = "error") => issues.push({ severity, entityType, entityId, relation, message }); const distributionSchemaReady = await hasColumn("finance_transaction_distributions", "transaction_id"); const conceptCategorySchemaReady = await hasColumn("finance_concept_categories", "concept_id"); const [tasks, notes, movements, areas, projects, events, accounts, categories, concepts, transactions, budgets, obligations, occurrences, goals, entries, distributions, conceptCategoryLinks] = await Promise.all([query("SELECT id,parent_id,area_id,project_id,dependencies FROM home_tasks WHERE user_id=?").bind(shared).all<Row>(), query("SELECT id,task_id FROM home_notes WHERE user_id=?").bind(shared).all<Row>(), query("SELECT id,task_id FROM home_movements WHERE user_id=?").bind(shared).all<Row>(), query("SELECT id FROM home_areas WHERE scope_id=?").bind(shared).all<Row>(), query("SELECT id,area_id FROM home_projects WHERE scope_id=?").bind(shared).all<Row>(), query("SELECT id,area_id,project_id,linked_task_id FROM calendar_events WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id FROM finance_accounts WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,kind FROM finance_categories WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id FROM finance_concepts WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,account_id,destination_account_id,category_id,fee_category_id,task_id,project_id,obligation_occurrence_id,goal_id,type,amount_minor FROM finance_transactions WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,category_id FROM finance_budgets WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,account_id,category_id FROM finance_obligations WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,obligation_id,transaction_id FROM finance_obligation_occurrences WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,account_id,category_id,linked_task_id,linked_project_id FROM finance_goals WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,goal_id FROM finance_goal_entries WHERE owner_id=?").bind(ownerId).all<Row>(), distributionSchemaReady ? query("SELECT id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,project_id FROM finance_transaction_distributions WHERE owner_id=? ORDER BY transaction_id,position,id").bind(ownerId).all<Row>() : Promise.resolve({ results: [] as Row[] }), conceptCategorySchemaReady ? query("SELECT concept_id,category_id FROM finance_concept_categories WHERE owner_id=?").bind(ownerId).all<Row>() : Promise.resolve({ results: [] as Row[] })]);
    const ids = (rows: Row[]) => new Set(rows.map((row) => String(row.id))); const taskIds = ids(tasks.results), areaIds = ids(areas.results), projectIds = ids(projects.results), accountIds = ids(accounts.results), categoryIds = ids(categories.results), obligationIds = ids(obligations.results), occurrenceIds = ids(occurrences.results), goalIds = ids(goals.results); const parentMap = new Map(tasks.results.map((row) => [String(row.id), nullableString(row.parent_id)]));
    for (const row of projects.results) if (row.area_id && !areaIds.has(String(row.area_id))) add("project", String(row.id), "area", "El área del proyecto no existe."); for (const row of tasks.results) { const id = String(row.id); if (row.parent_id && !taskIds.has(String(row.parent_id))) add("task", id, "parent", "La tarea madre no existe."); if (row.area_id && !areaIds.has(String(row.area_id))) add("task", id, "area", "El área de la tarea no existe."); if (row.project_id && !projectIds.has(String(row.project_id))) add("task", id, "project", "El proyecto de la tarea no existe."); for (const dependency of jsonStrings(row.dependencies)) if (!taskIds.has(dependency)) add("task", id, "dependency", `La dependencia ${dependency} no existe.`); let cursor: string | null = id; const seen = new Set<string>(); while (cursor) { if (seen.has(cursor)) { add("task", id, "parent", "La jerarquía de subtareas contiene un ciclo."); break; } seen.add(cursor); cursor = parentMap.get(cursor) || null; } }
    for (const row of notes.results) if (!taskIds.has(String(row.task_id))) add("note", String(row.id), "task", "La nota apunta a una tarea inexistente."); for (const row of movements.results) if (!taskIds.has(String(row.task_id))) add("movement", String(row.id), "task", "El movimiento histórico apunta a una tarea inexistente."); for (const row of events.results) { if (row.area_id && !areaIds.has(String(row.area_id))) add("event", String(row.id), "area", "El evento apunta a un área inexistente."); if (row.project_id && !projectIds.has(String(row.project_id))) add("event", String(row.id), "project", "El evento apunta a un proyecto inexistente."); if (row.linked_task_id && !taskIds.has(String(row.linked_task_id))) add("event", String(row.id), "task", "El evento apunta a una tarea inexistente."); }
    for (const row of transactions.results) { const id = String(row.id); if (!accountIds.has(String(row.account_id))) add("transaction", id, "account", "La cuenta de origen no existe."); if (row.destination_account_id && !accountIds.has(String(row.destination_account_id))) add("transaction", id, "destinationAccount", "La cuenta destino no existe."); if (row.category_id && !categoryIds.has(String(row.category_id))) add("transaction", id, "category", "La categoría no existe."); if (row.fee_category_id && !categoryIds.has(String(row.fee_category_id))) add("transaction", id, "feeCategory", "La categoría de comisión no existe."); if (row.task_id && !taskIds.has(String(row.task_id))) add("transaction", id, "task", "El movimiento apunta a una tarea inexistente."); if (row.project_id && !projectIds.has(String(row.project_id))) add("transaction", id, "project", "El proyecto del movimiento no existe."); if (row.obligation_occurrence_id && !occurrenceIds.has(String(row.obligation_occurrence_id))) add("transaction", id, "obligationOccurrence", "El movimiento apunta a una ocurrencia inexistente."); if (row.goal_id && !goalIds.has(String(row.goal_id))) add("transaction", id, "goal", "El movimiento apunta a una meta inexistente."); }
    const transactionById = new Map(transactions.results.map((row) => [String(row.id), row])); const conceptIds = ids(concepts.results); const categoryKinds = new Map(categories.results.map((row) => [String(row.id), String(row.kind)])); const activeOrHistoricalPairs = new Set(conceptCategoryLinks.results.map((row) => `${String(row.category_id)}\u0000${String(row.concept_id)}`)); const distributionByTransaction = new Map<string, Row[]>();
    for (const row of distributions.results) { const id = String(row.id); const transactionId = String(row.transaction_id); const transaction = transactionById.get(transactionId); const lines = distributionByTransaction.get(transactionId) || []; lines.push(row); distributionByTransaction.set(transactionId, lines); if (!transaction) add("transactionDistribution", id, "transaction", "La línea apunta a un movimiento inexistente o de otro propietario."); else { if (String(transaction.type) !== "expense") add("transactionDistribution", id, "transactionType", "Solo los gastos pueden tener distribución en esta versión."); if (transaction.obligation_occurrence_id || transaction.goal_id) add("transactionDistribution", id, "financialLink", "El movimiento distribuido está vinculado a una obligación o meta no compatible."); }
      const categoryId = String(row.category_id || ""); const conceptId = String(row.concept_id || ""); if (!categoryIds.has(categoryId) || categoryKinds.get(categoryId) !== "expense") add("transactionDistribution", id, "category", "La línea apunta a una partida de gastos inexistente o incompatible."); if (!conceptIds.has(conceptId)) add("transactionDistribution", id, "concept", "La línea apunta a un concepto inexistente o de otro propietario."); if (categoryIds.has(categoryId) && conceptIds.has(conceptId) && !activeOrHistoricalPairs.has(`${categoryId}\u0000${conceptId}`)) add("transactionDistribution", id, "conceptCategory", "El concepto nunca estuvo relacionado con la partida seleccionada."); const amount = Number(row.amount_minor); if (!Number.isSafeInteger(amount) || amount <= 0) add("transactionDistribution", id, "amount", "El importe de la línea no es un entero positivo en centavos."); if (row.task_id && !taskIds.has(String(row.task_id))) add("transactionDistribution", id, "task", "La línea apunta a una tarea inexistente o de otro ámbito."); if (row.project_id && !projectIds.has(String(row.project_id))) add("transactionDistribution", id, "project", "La línea apunta a un proyecto inexistente o de otro ámbito."); if (row.task_id && row.project_id) { const task = tasks.results.find((item) => String(item.id) === String(row.task_id)); if (task?.project_id && String(task.project_id) !== String(row.project_id)) add("transactionDistribution", id, "taskProject", "El proyecto de la línea no coincide con el proyecto de su tarea."); }
    }
    for (const [transactionId, lines] of distributionByTransaction) { const transaction = transactionById.get(transactionId); if (!transaction) continue; if (lines.length < 2 || lines.length > 50) add("transaction", transactionId, "distributions", "La distribución debe contener entre dos y cincuenta líneas."); const sum = lines.reduce((total, line) => total + Number(line.amount_minor || 0), 0); if (!Number.isSafeInteger(sum) || sum !== Number(transaction.amount_minor)) add("transaction", transactionId, "distributionTotal", "Las líneas no suman exactamente la base imputable del gasto."); const duplicateIndexes = findDuplicateDistributionLineIndexes(lines.map((line) => ({ categoryId: String(line.category_id || ""), conceptId: String(line.concept_id || ""), amountMinor: Number(line.amount_minor || 0), detail: String(line.detail || ""), taskId: line.task_id ? String(line.task_id) : null, projectId: line.project_id ? String(line.project_id) : null }))); for (const index of duplicateIndexes) add("transaction", transactionId, "distributionDuplicate", `La línea ${index + 1} duplica la misma partida, concepto y atribución.`); }
    for (const row of budgets.results) if (!categoryIds.has(String(row.category_id))) add("budget", String(row.id), "category", "La asignación presupuestaria apunta a una categoría inexistente."); for (const row of obligations.results) { if (row.account_id && !accountIds.has(String(row.account_id))) add("obligation", String(row.id), "account", "La obligación apunta a una cuenta inexistente."); if (row.category_id && !categoryIds.has(String(row.category_id))) add("obligation", String(row.id), "category", "La obligación apunta a una categoría inexistente."); } for (const row of occurrences.results) if (!obligationIds.has(String(row.obligation_id))) add("obligationOccurrence", String(row.id), "obligation", "La ocurrencia apunta a una obligación inexistente."); for (const row of goals.results) { if (row.account_id && !accountIds.has(String(row.account_id))) add("goal", String(row.id), "account", "La cuenta de la meta no existe."); if (row.category_id && !categoryIds.has(String(row.category_id))) add("goal", String(row.id), "category", "La categoría de la meta no existe."); if (row.linked_task_id && !taskIds.has(String(row.linked_task_id))) add("goal", String(row.id), "task", "La meta apunta a una tarea inexistente."); if (row.linked_project_id && !projectIds.has(String(row.linked_project_id))) add("goal", String(row.id), "project", "La meta apunta a un proyecto inexistente."); } for (const row of entries.results) if (!goalIds.has(String(row.goal_id))) add("goalEntry", String(row.id), "goal", "El aporte apunta a una meta inexistente."); for (const row of occurrences.results) if (row.transaction_id && !transactions.results.some((transaction) => String(transaction.id) === String(row.transaction_id))) add("obligationOccurrence", String(row.id), "transaction", "La ocurrencia referencia un movimiento inexistente.", "warning"); const items = issues.slice(offset, offset + limit); return { scope: "owner_private", valid: issues.length === 0, checked: { tasks: tasks.results.length, notes: notes.results.length, movements: movements.results.length, areas: areas.results.length, projects: projects.results.length, events: events.results.length, accounts: accounts.results.length, categories: categories.results.length, concepts: concepts.results.length, transactions: transactions.results.length, distributions: distributions.results.length, budgets: budgets.results.length, obligations: obligations.results.length, occurrences: occurrences.results.length, goals: goals.results.length, goalEntries: entries.results.length }, issueCount: issues.length, items, page: pagination(offset, limit, items.length, issues.length) };
  };


  const searchAll = async (input: Record<string, unknown>) => { const search = cleanText(input.query); if (search.length < 2 || search.length > 200) throw new McpReadError("La búsqueda general requiere entre 2 y 200 caracteres."); const limit = Math.min(20, Math.max(1, Number.isInteger(input.limit_per_type) ? Number(input.limit_per_type) : 5)); const like = search; const detailSearchReady = await hasColumn("finance_transactions", "detail"); const distributionSearchReady = await hasColumn("finance_transaction_distributions", "transaction_id"); const [tasks, projects, areas, events, accounts, transactions, obligations, goals, categories, concepts] = await Promise.all([query("SELECT id,title,description,done,archived FROM home_tasks WHERE user_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(description),lower(?))>0 OR instr(lower(tags),lower(?))>0) ORDER BY updated_at DESC LIMIT ?").bind(shared, like, like, like, limit).all<Row>(), query("SELECT id,name,description,status FROM home_projects WHERE scope_id=? AND (instr(lower(name),lower(?))>0 OR instr(lower(description),lower(?))>0) ORDER BY updated_at DESC LIMIT ?").bind(shared, like, like, limit).all<Row>(), query("SELECT id,name,color FROM home_areas WHERE scope_id=? AND instr(lower(name),lower(?))>0 ORDER BY name LIMIT ?").bind(shared, like, limit).all<Row>(), query("SELECT id,title,start_date,end_date,status FROM calendar_events WHERE owner_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(description),lower(?))>0 OR instr(lower(location),lower(?))>0) ORDER BY start_date DESC LIMIT ?").bind(ownerId, like, like, like, limit).all<Row>(), query("SELECT id,name,type,archived FROM finance_accounts WHERE owner_id=? AND (instr(lower(name),lower(?))>0 OR instr(lower(bank_name),lower(?))>0) ORDER BY name LIMIT ?").bind(ownerId, like, like, limit).all<Row>(), query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND (instr(lower(t.description),lower(?))>0 ${detailSearchReady ? "OR instr(lower(t.detail),lower(?))>0 " : ""}OR instr(lower(t.counterparty_bank),lower(?))>0 OR instr(lower(t.transfer_mode),lower(?))>0 OR instr(lower(ob.title),lower(?))>0 OR instr(lower(ob.concept),lower(?))>0 OR instr(lower(d.bank_name),lower(?))>0${distributionSearchReady ? " OR EXISTS (SELECT 1 FROM finance_transaction_distributions td LEFT JOIN finance_categories dc ON dc.owner_id=td.owner_id AND dc.id=td.category_id LEFT JOIN finance_concepts dco ON dco.owner_id=td.owner_id AND dco.id=td.concept_id WHERE td.owner_id=t.owner_id AND td.transaction_id=t.id AND (instr(lower(td.detail),lower(?))>0 OR instr(lower(dc.name),lower(?))>0 OR instr(lower(dco.concept),lower(?))>0))" : ""}) ORDER BY t.occurred_on DESC LIMIT ?`).bind(ownerId, like, ...(detailSearchReady ? [like] : []), like, like, like, like, like, ...(distributionSearchReady ? [like, like, like] : []), limit).all<Row>(), query("SELECT id,title,concept,kind,next_due_date,active,income_payment_mode,expense_payment_mode,stopped_from_month FROM finance_obligations WHERE owner_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(concept),lower(?))>0) ORDER BY next_due_date LIMIT ?").bind(ownerId, like, like, limit).all<Row>(), query("SELECT id,title,status,target_minor,reserved_minor FROM finance_goals WHERE owner_id=? AND instr(lower(title),lower(?))>0 ORDER BY target_date LIMIT ?").bind(ownerId, like, limit).all<Row>(), query("SELECT id,name,kind,color FROM finance_categories WHERE owner_id=? AND instr(lower(name),lower(?))>0 ORDER BY name LIMIT ?").bind(ownerId, like, limit).all<Row>(), query("SELECT id,concept FROM finance_concepts WHERE owner_id=? AND instr(lower(concept),lower(?))>0 ORDER BY concept LIMIT ?").bind(ownerId, like, limit).all<Row>()]); const transactionItems = await attachTransactionDistributions(transactions.results.map(mapTransaction)); return { query: search, shared: { tasks: tasks.results.map((row) => ({ id: String(row.id), title: String(row.title), description: String(row.description || ""), done: bool(row.done), archived: bool(row.archived) })), projects: projects.results.map((row) => ({ id: String(row.id), name: String(row.name), description: String(row.description || ""), status: String(row.status) })), areas: areas.results.map((row) => ({ id: String(row.id), name: String(row.name), color: String(row.color || "") })) }, private: { events: events.results.map((row) => ({ id: String(row.id), title: String(row.title), startDate: String(row.start_date), endDate: String(row.end_date), status: String(row.status) })), accounts: accounts.results.map((row) => ({ id: String(row.id), name: String(row.name), type: String(row.type), archived: bool(row.archived) })), transactions: transactionItems, obligations: obligations.results.map((row) => ({ id: String(row.id), title: String(row.title), concept: String(row.concept || ""), kind: String(row.kind), paymentMode: String(row.kind) === "income" ? paymentMode(row.income_payment_mode) : paymentMode(row.expense_payment_mode), nextDueDate: String(row.next_due_date), active: bool(row.active), stoppedFromMonth: nullableString(row.stopped_from_month), status: row.stopped_from_month ? "stopped" : bool(row.active) ? "active" : "inactive" })), goals: goals.results.map((row) => ({ id: String(row.id), title: String(row.title), status: String(row.status), targetMinor: Number(row.target_minor || 0), reservedMinor: Number(row.reserved_minor || 0) })), categories: categories.results.map((row) => ({ id: String(row.id), name: String(row.name), kind: String(row.kind) })), concepts: concepts.results.map((row) => ({ id: String(row.id), concept: String(row.concept) })) } }; };

  return { searchShoppingCatalog, getShoppingPriceHistory, compareShoppingPrices, listShoppingListsAndCarts, previewShoppingImport, findShoppingReceiptCandidates, getShoppingReconciliation, searchTasks, getTask, listTaskRelations, listAreas, getArea, listProjects, getProject, listCalendarEvents, getCalendarEvent, getAgenda, listAccounts, getAccount, listCategories, listConcepts, searchTransactions, getTransaction, getBudget, getFinancialDayProjection, listBudgetAllocations, listObligations, getObligation, listObligationOccurrences, listGoals, getGoal, listGoalEntries, getFinanceReport, listAuditLog, getConfiguration, validateReferences, searchAll };
}
