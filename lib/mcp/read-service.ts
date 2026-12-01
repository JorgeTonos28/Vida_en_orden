import { isCalendarDate } from "../domain/validation.ts";
import { HOUSEHOLD_SCOPE } from "../data-scopes.ts";
import {
  calculateAccountBalance,
  calculateCommitments,
  calculateIncomeBudgetRows,
  dateInTimeZone,
} from "../finance-math.ts";
import type { McpIdentity } from "./auth.ts";
import { taskDateRelationIssues, type TaskDateNode } from "../task-date-rules.ts";

type Row = Record<string, unknown>;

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
  id: String(row.id), parentId: nullableString(row.parent_id), title: String(row.title || ""), description: String(row.description || ""), priority: String(row.priority || "P"), effort: String(row.effort || "media"), owner: String(row.owner || ""),
  areaId: nullableString(row.area_id), areaName: nullableString(row.area_name), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name), startDate: String(row.start_date || ""), scheduledDate: String(row.scheduled_date || ""), scheduledStartTime: String(row.scheduled_start_time || ""), scheduledEndTime: String(row.scheduled_end_time || ""), dueDate: String(row.due_date || ""), createdAt: nullableString(row.created_at), completedAt: nullableString(row.completed_at), updatedAt: String(row.updated_at || ""), done: bool(row.done), archived: bool(row.archived), estimate: row.estimate == null || row.estimate === "" ? null : Number(row.estimate), actual: row.actual == null || row.actual === "" ? null : Number(row.actual), order: Number(row.order_index || 0), tags: jsonStrings(row.tags), dependencyIds: jsonStrings(row.dependencies), risk: String(row.risk || ""),
});
const mapArea = (row: Row) => ({ id: String(row.id), name: String(row.name), color: String(row.color || "#2463eb"), order: Number(row.order_index || 0), projectCount: Number(row.project_count || 0), taskCount: Number(row.task_count || 0), eventCount: Number(row.event_count || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapProject = (row: Row) => ({ id: String(row.id), areaId: nullableString(row.area_id), areaName: nullableString(row.area_name), name: String(row.name), description: String(row.description || ""), status: String(row.status || "active"), startDate: String(row.start_date || ""), targetDate: String(row.target_date || ""), budgetMinor: row.budget_minor == null ? null : Number(row.budget_minor), spentMinor: Number(row.spent_minor || 0), taskCount: Number(row.task_count || 0), eventCount: Number(row.event_count || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapEvent = (row: Row) => ({ id: String(row.id), title: String(row.title), description: String(row.description || ""), location: String(row.location || ""), startDate: String(row.start_date), endDate: String(row.end_date), startTime: String(row.start_time || ""), endTime: String(row.end_time || ""), allDay: bool(row.all_day), timezone: String(row.timezone || "America/Santo_Domingo"), status: String(row.status || "scheduled"), recurrence: String(row.recurrence || "none"), recurrenceUntil: String(row.recurrence_until || ""), areaId: nullableString(row.area_id), areaName: nullableString(row.area_name), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name), linkedTaskId: nullableString(row.linked_task_id), linkedTaskTitle: nullableString(row.task_title), notes: String(row.notes || ""), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
const mapAccount = (row: Row, asOf: string) => ({ id: String(row.id), name: String(row.name), type: String(row.type), bankName: String(row.bank_name || ""), currency: String(row.currency || "DOP"), openingBalanceMinor: Number(row.opening_balance_minor || 0), openingBalanceDate: String(row.opening_balance_date), balanceMinor: Number(row.balance_minor || 0), archived: bool(row.archived), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at), asOfDate: asOf });
const mapCategory = (row: Row) => ({ id: String(row.id), name: String(row.name), kind: String(row.kind || "expense"), color: String(row.color || "#2463eb"), transactionCount: Number(row.transaction_count || 0), budgetCount: Number(row.budget_count || 0), obligationCount: Number(row.obligation_count || 0), goalCount: Number(row.goal_count || 0) });
const mapTransaction = (row: Row) => { const type = String(row.type); const amountMinor = Number(row.amount_minor || 0); const feeMinor = Number(row.fee_minor || 0); return { id: String(row.id), type, accountId: String(row.account_id), accountName: nullableString(row.account_name), accountBankName: nullableString(row.account_bank_name), destinationAccountId: nullableString(row.destination_account_id), destinationAccountName: nullableString(row.destination_account_name), destinationBankName: nullableString(row.destination_bank_name), amountMinor, feeMinor, totalDebitMinor: type === "expense" || type === "transfer" ? amountMinor + feeMinor : 0, transferMode: nullableString(row.transfer_mode), paymentMethod: String(row.payment_method || "standard"), counterpartyBank: String(row.counterparty_bank || ""), feeCategoryId: nullableString(row.fee_category_id), feeCategoryName: nullableString(row.fee_category_name), categoryId: nullableString(row.category_id), categoryName: nullableString(row.category_name), occurredOn: String(row.occurred_on), status: String(row.status), voidedAt: nullableString(row.voided_at), description: String(row.description || ""), taskId: nullableString(row.task_id), taskTitle: nullableString(row.task_title), projectId: nullableString(row.project_id), projectName: nullableString(row.project_name), obligationOccurrenceId: nullableString(row.obligation_occurrence_id), obligationId: nullableString(row.obligation_id), obligationTitle: nullableString(row.obligation_title), goalId: nullableString(row.goal_id), goalTitle: nullableString(row.goal_title), reservationConsumedMinor: Number(row.reservation_consumed_minor || 0), reservationMonth: String(row.reservation_month || ""), goalReservationConsumedMinor: Number(row.goal_reservation_consumed_minor || 0), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at), sourceDirection: type === "income" ? "credit" : type === "expense" || type === "transfer" ? "debit" : "adjustment" }; };
const paymentMode = (value: unknown) => String(value || "fixed") === "variable" ? "variable" : "fixed";
const mapObligation = (row: Row) => ({ id: String(row.id), title: String(row.title), concept: String(row.concept || row.title), kind: String(row.kind), incomePaymentMode: paymentMode(row.income_payment_mode), expensePaymentMode: paymentMode(row.expense_payment_mode), incomeReliable: row.income_reliable == null ? null : bool(row.income_reliable), paymentMode: String(row.kind) === "income" ? paymentMode(row.income_payment_mode) : paymentMode(row.expense_payment_mode), expectedAmountMinor: Number(row.expected_amount_minor || 0), reservedMinor: Number(row.reserved_minor || 0), accountId: nullableString(row.account_id), accountName: nullableString(row.account_name), categoryId: nullableString(row.category_id), categoryName: nullableString(row.category_name), frequency: String(row.frequency || "monthly"), coveredByBudget: bool(row.covered_by_budget), reserveMonth: String(row.reserve_month || ""), nextDueDate: String(row.next_due_date), active: bool(row.active), stoppedFromMonth: nullableString(row.stopped_from_month), status: row.stopped_from_month ? "stopped" : bool(row.active) ? "active" : "inactive", createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) });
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
  const ownerId = identity.userId;
  const shared = HOUSEHOLD_SCOPE;
  const paymentsForOccurrences = async (ids: string[]) => {
    if (!ids.length) return [] as Row[];
    return (await query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND t.obligation_occurrence_id IN (${ids.map(() => "?").join(",")}) ORDER BY t.occurred_on,t.created_at LIMIT 500`).bind(ownerId, ...ids).all<Row>()).results;
  };

  const searchTasks = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput); const search = cleanText(input.query); const status = cleanText(input.status) || "open"; if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); if (!["open", "done", "all"].includes(status)) throw new McpReadError("Estado de tarea inválido.");
    const clauses = ["t.user_id=?"]; const bindings: unknown[] = [shared]; if (input.include_archived !== true) clauses.push("t.archived=0"); if (status !== "all") { clauses.push("t.done=?"); bindings.push(status === "done" ? 1 : 0); }
    const addId = (key: string, column: string, label: string) => { const id = optionalId(input[key], label); if (id) { clauses.push(`${column}=?`); bindings.push(id); } }; addId("area_id", "t.area_id", "El área"); addId("project_id", "t.project_id", "El proyecto"); addId("parent_id", "t.parent_id", "La tarea madre"); const priority = optionalId(input.priority, "La prioridad"); if (priority) { clauses.push("t.priority=?"); bindings.push(priority); } const effort = optionalId(input.effort, "La complejidad"); if (effort) { clauses.push("t.effort=?"); bindings.push(effort); } const owner = cleanText(input.owner); if (owner) { if (owner.length > 160) throw new McpReadError("El responsable es demasiado largo."); clauses.push("instr(lower(t.owner),lower(?))>0"); bindings.push(owner); }
    const ranges: Array<[string, string, string]> = [["start_from", "t.start_date", "El inicio"], ["start_to", "t.start_date", "El inicio"], ["scheduled_from", "t.scheduled_date", "La fecha programada"], ["scheduled_to", "t.scheduled_date", "La fecha programada"], ["due_from", "t.due_date", "La fecha límite"], ["due_to", "t.due_date", "La fecha límite"]]; for (const [key, column, label] of ranges) { const value = dateValue(input[key], label); if (value) { clauses.push(`${column}${key.endsWith("_from") ? ">=" : "<="}?`); bindings.push(value); } }
    if (search) { const like = search; clauses.push("(instr(lower(t.title),lower(?))>0 OR instr(lower(t.description),lower(?))>0 OR instr(lower(t.owner),lower(?))>0 OR instr(lower(t.tags),lower(?))>0 OR instr(lower(t.risk),lower(?))>0)"); bindings.push(like, like, like, like, like); }
    const where = clauses.join(" AND "); const sort = ({ updated_desc: "t.updated_at DESC", scheduled_asc: "CASE WHEN t.scheduled_date='' THEN 1 ELSE 0 END,t.scheduled_date,t.scheduled_start_time,t.order_index", due_asc: "CASE WHEN t.due_date='' THEN 1 ELSE 0 END,t.due_date,t.order_index", manual: "t.order_index,t.updated_at DESC" } as Record<string, string>)[cleanText(input.sort) || "manual"]; if (!sort) throw new McpReadError("Orden de tareas inválido.");
    const total = countOf(await query(`SELECT COUNT(*) total FROM home_tasks t WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const result = await query(`SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE ${where} ORDER BY t.archived,t.done,${sort} LIMIT ? OFFSET ?`).bind(shared, shared, ...bindings, limit, offset).all<Row>(); const items = result.results.map(mapTask); return { scope: "shared_household", filters: { query: search, status, includeArchived: input.include_archived === true }, items, page: pagination(offset, limit, items.length, total) };
  };

  const listTaskRelations = async (input: Record<string, unknown>) => {
    const taskId = requiredId(input.task_id, "La tarea");
    const relation = cleanText(input.relation) || "children";
    if (!["children", "dependencies", "notes", "movements", "hierarchy"].includes(relation)) throw new McpReadError("Relación de tarea inválida.");
    const { limit, offset } = page(input as PageInput);
    const taskRows = await query("SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE t.user_id=? ORDER BY t.order_index,t.id").bind(shared, shared, shared).all<Row>();
    const byId = new Map(taskRows.results.map((row) => [String(row.id), row]));
    const root = byId.get(taskId);
    if (!root) throw new McpReadError("Tarea no encontrada en el espacio compartido.", "not_found");
    if (relation === "hierarchy") {
      const all = taskRows.results.map(mapTask);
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
        for (const child of all.filter((item) => item.parentId === current.id).sort((a, b) => a.order - b.order)) {
          descendants.push({ task: child, depth: current.depth + 1 });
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
    const total = countOf(await query(`SELECT COUNT(*) total FROM ${table} WHERE ${where}`).bind(taskId, shared).first<{ total: number }>());
    if (relation === "children") {
      const rows = await query("SELECT t.*,a.name area_name,p.name project_name FROM home_tasks t LEFT JOIN home_areas a ON a.id=t.area_id AND a.scope_id=? LEFT JOIN home_projects p ON p.id=t.project_id AND p.scope_id=? WHERE t.parent_id=? AND t.user_id=? ORDER BY t.order_index,t.id LIMIT ? OFFSET ?").bind(shared, shared, taskId, shared, limit, offset).all<Row>();
      const items = rows.results.map(mapTask);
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
    const directChildren = tasks.filter((candidate) => candidate.parentId === taskId).sort((a, b) => a.order - b.order);
    const descendants: Array<{ task: ReturnType<typeof mapTask>; depth: number }> = [];
    const queue: Array<{ id: string; depth: number }> = [{ id: taskId, depth: 0 }];
    while (queue.length) {
      const current = queue.shift()!;
      for (const child of tasks.filter((candidate) => candidate.parentId === current.id).sort((a, b) => a.order - b.order)) {
        descendants.push({ task: child, depth: current.depth + 1 });
        queue.push({ id: child.id, depth: current.depth + 1 });
      }
    }
    const selectedDescendants = descendants.slice(offset, offset + limit).map(({ task: child, depth }) => ({ ...withContext(child), depth }));
    const [noteCount, movementCount, financial] = await Promise.all([
      query("SELECT COUNT(*) total FROM home_notes WHERE task_id=? AND user_id=?").bind(taskId, shared).first<{ total: number }>(),
      query("SELECT COUNT(*) total FROM home_movements WHERE task_id=? AND user_id=?").bind(taskId, shared).first<{ total: number }>(),
      query("SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN type='expense' AND status='confirmed' THEN amount_minor+COALESCE(fee_minor,0) ELSE 0 END),0) spent_minor,MAX(occurred_on) latest_on FROM finance_transactions WHERE owner_id=? AND task_id=?").bind(ownerId, taskId).first<Row>(),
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
    return { scope: "shared_household", task: { ...withContext(task), dateDiscrepancies }, relationships: { parent: ancestors.at(-1) || null, ancestors, children: directChildren.slice(0, MAX_DETAIL_ITEMS).map(withContext), descendants: selectedDescendants, dependencies, notes, movements, pagination: { children: pagination(0, MAX_DETAIL_ITEMS, Math.min(directChildren.length, MAX_DETAIL_ITEMS), directChildren.length), descendants: pagination(offset, limit, selectedDescendants.length, descendants.length), dependencies: pagination(0, MAX_DETAIL_ITEMS, dependencies.length, dependencyIds.length), notes: pagination(0, 20, notes.length, countOf(noteCount)), movements: pagination(0, 20, movements.length, countOf(movementCount)) } }, ownerFinancialSummary: { transactionCount: Number(financial?.total || 0), spentMinor: Number(financial?.spent_minor || 0), latestMovementOn: nullableString(financial?.latest_on) } };
  };

  const listAreas = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const search = cleanText(input.query); const clauses = ["a.scope_id=?"]; const bindings: unknown[] = [shared]; if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("(instr(lower(a.name),lower(?))>0 OR instr(lower(a.color),lower(?))>0)"); const like = search; bindings.push(like, like); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM home_areas a WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT a.*,(SELECT COUNT(*) FROM home_projects p WHERE p.scope_id=a.scope_id AND p.area_id=a.id) project_count,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=a.scope_id AND t.area_id=a.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.area_id=a.id) event_count FROM home_areas a WHERE ${where} ORDER BY a.order_index,a.name LIMIT ? OFFSET ?`).bind(ownerId, ...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapArea); return { scope: "shared_household", items, page: pagination(offset, limit, items.length, total) }; };

  const listProjects = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["p.scope_id=?"]; const bindings: unknown[] = [shared]; const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); const like = search; clauses.push("(instr(lower(p.name),lower(?))>0 OR instr(lower(p.description),lower(?))>0)"); bindings.push(like, like); } const areaId = optionalId(input.area_id, "El área"); if (areaId) { clauses.push("p.area_id=?"); bindings.push(areaId); } const status = cleanText(input.status); if (status) { clauses.push("p.status=?"); bindings.push(status); } const startFrom = dateValue(input.start_from, "El inicio"); const startTo = dateValue(input.start_to, "El inicio"); const targetFrom = dateValue(input.target_from, "La fecha objetivo"); const targetTo = dateValue(input.target_to, "La fecha objetivo"); if (startFrom) { clauses.push("p.start_date>=?"); bindings.push(startFrom); } if (startTo) { clauses.push("p.start_date<=?"); bindings.push(startTo); } if (targetFrom) { clauses.push("p.target_date>=?"); bindings.push(targetFrom); } if (targetTo) { clauses.push("p.target_date<=?"); bindings.push(targetTo); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM home_projects p WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT p.*,a.name area_name,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=p.scope_id AND t.project_id=p.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.project_id=p.id) event_count,(SELECT COALESCE(SUM(t.amount_minor),0) FROM finance_transactions t WHERE t.owner_id=? AND t.project_id=p.id AND t.type='expense' AND t.status='confirmed' AND t.occurred_on<=?) spent_minor FROM home_projects p LEFT JOIN home_areas a ON a.id=p.area_id AND a.scope_id=p.scope_id WHERE ${where} ORDER BY CASE WHEN p.status='active' THEN 0 ELSE 1 END,p.name LIMIT ? OFFSET ?`).bind(ownerId, ownerId, today(), ...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapProject); return { scope: "shared_household", items, page: pagination(offset, limit, items.length, total) }; };

  const getArea = async (input: Record<string, unknown>) => { const id = requiredId(input.area_id, "El área"); const row = await query("SELECT a.*,(SELECT COUNT(*) FROM home_projects p WHERE p.scope_id=a.scope_id AND p.area_id=a.id) project_count,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=a.scope_id AND t.area_id=a.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.area_id=a.id) event_count FROM home_areas a WHERE a.id=? AND a.scope_id=?").bind(ownerId, id, shared).first<Row>(); if (!row) throw new McpReadError("Área no encontrada.", "not_found"); const [projects, tasks] = await Promise.all([listProjects({ area_id: id, limit: 50 }), searchTasks({ area_id: id, status: "all", include_archived: true, limit: 50 })]); return { scope: "shared_household", area: mapArea(row), relationships: { projects, tasks } }; };
  const getProject = async (input: Record<string, unknown>) => { const id = requiredId(input.project_id, "El proyecto"); const row = await query("SELECT p.*,a.name area_name,(SELECT COUNT(*) FROM home_tasks t WHERE t.user_id=p.scope_id AND t.project_id=p.id) task_count,(SELECT COUNT(*) FROM calendar_events e WHERE e.owner_id=? AND e.project_id=p.id) event_count,(SELECT COALESCE(SUM(t.amount_minor),0) FROM finance_transactions t WHERE t.owner_id=? AND t.project_id=p.id AND t.type='expense' AND t.status='confirmed' AND t.occurred_on<=?) spent_minor FROM home_projects p LEFT JOIN home_areas a ON a.id=p.area_id AND a.scope_id=p.scope_id WHERE p.id=? AND p.scope_id=?").bind(ownerId, ownerId, today(), id, shared).first<Row>(); if (!row) throw new McpReadError("Proyecto no encontrado.", "not_found"); const [tasks, events] = await Promise.all([searchTasks({ project_id: id, status: "all", include_archived: true, limit: 50 }), listCalendarEvents({ project_id: id, limit: 50 })]); return { scope: "shared_household", project: mapProject(row), relationships: { tasks, events } }; };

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

  const listAccounts = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const includeArchived = input.include_archived === true; const asOf = dateValue(input.as_of, "La fecha de corte") || today(); const clauses = ["a.owner_id=?"]; const bindings: unknown[] = [ownerId]; if (!includeArchived) clauses.push("a.archived=0"); const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_accounts a WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT a.*,a.opening_balance_minor+COALESCE(SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='expense' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='adjustment' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='transfer' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='transfer' AND t.destination_account_id=a.id THEN t.amount_minor ELSE 0 END),0) balance_minor FROM finance_accounts a LEFT JOIN finance_transactions t ON t.owner_id=a.owner_id AND t.status='confirmed' AND t.occurred_on>=a.opening_balance_date AND t.occurred_on<=? AND (t.account_id=a.id OR t.destination_account_id=a.id) WHERE ${where} GROUP BY a.id ORDER BY a.archived,a.name LIMIT ? OFFSET ?`).bind(asOf, ...bindings, limit, offset).all<Row>(); const items = rows.results.map((row) => mapAccount(row, asOf)); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };
  const getAccount = async (input: Record<string, unknown>) => { const id = requiredId(input.account_id, "La cuenta"); const asOf = dateValue(input.as_of, "La fecha de corte") || today(); const row = await query(`SELECT a.*,a.opening_balance_minor+COALESCE(SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='expense' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='adjustment' AND t.account_id=a.id THEN t.amount_minor WHEN t.type='transfer' AND t.account_id=a.id THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='transfer' AND t.destination_account_id=a.id THEN t.amount_minor ELSE 0 END),0) balance_minor FROM finance_accounts a LEFT JOIN finance_transactions t ON t.owner_id=a.owner_id AND t.status='confirmed' AND t.occurred_on>=a.opening_balance_date AND t.occurred_on<=? AND (t.account_id=a.id OR t.destination_account_id=a.id) WHERE a.id=? AND a.owner_id=? GROUP BY a.id`).bind(asOf, id, ownerId).first<Row>(); if (!row) throw new McpReadError("Cuenta no encontrada.", "not_found"); const transactions = await searchTransactions({ account_id: id, include_voided: true, limit: 50 }); return { scope: "owner_private", account: mapAccount(row, asOf), relationships: { transactions } }; };
  const listCategories = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["c.owner_id=?"]; const bindings: unknown[] = [ownerId]; const kind = cleanText(input.kind); const search = cleanText(input.query); if (kind) { clauses.push("c.kind=?"); bindings.push(kind); } if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("instr(lower(c.name),lower(?))>0"); bindings.push(search); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_categories c WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT c.*,(SELECT COUNT(*) FROM finance_transactions t WHERE t.owner_id=c.owner_id AND (t.category_id=c.id OR t.fee_category_id=c.id)) transaction_count,(SELECT COUNT(*) FROM finance_budgets b WHERE b.owner_id=c.owner_id AND b.category_id=c.id) budget_count,(SELECT COUNT(*) FROM finance_obligations o WHERE o.owner_id=c.owner_id AND o.category_id=c.id) obligation_count,(SELECT COUNT(*) FROM finance_goals g WHERE g.owner_id=c.owner_id AND g.category_id=c.id) goal_count FROM finance_categories c WHERE ${where} ORDER BY c.kind,c.name LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapCategory); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };
  const listConcepts = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const search = cleanText(input.query); const clauses = ["c.owner_id=?"]; const bindings: unknown[] = [ownerId]; if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("instr(lower(c.concept),lower(?))>0"); bindings.push(search); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_concepts c WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT c.* FROM finance_concepts c WHERE ${where} ORDER BY c.concept COLLATE NOCASE LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map((row) => ({ id: String(row.id), concept: String(row.concept), normalized: String(row.normalized || ""), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) })); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };

  const searchTransactions = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["t.owner_id=?"]; const bindings: unknown[] = [ownerId]; const queryText = cleanText(input.query); if (queryText) { if (queryText.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); const like = queryText; clauses.push("(instr(lower(t.description),lower(?))>0 OR instr(lower(t.counterparty_bank),lower(?))>0 OR instr(lower(t.transfer_mode),lower(?))>0 OR instr(lower(a.name),lower(?))>0 OR instr(lower(d.name),lower(?))>0 OR instr(lower(d.bank_name),lower(?))>0 OR instr(lower(c.name),lower(?))>0 OR instr(lower(fc.name),lower(?))>0 OR instr(lower(ht.title),lower(?))>0 OR instr(lower(hp.name),lower(?))>0 OR instr(lower(ob.title),lower(?))>0 OR instr(lower(ob.concept),lower(?))>0)"); bindings.push(like, like, like, like, like, like, like, like, like, like, like, like); } const add = (key: string, column: string, label: string) => { const id = optionalId(input[key], label); if (id) { clauses.push(`${column}=?`); bindings.push(id); } }; add("category_id", "t.category_id", "La categoría"); add("task_id", "t.task_id", "La tarea"); add("project_id", "t.project_id", "El proyecto"); add("obligation_occurrence_id", "t.obligation_occurrence_id", "La ocurrencia"); add("goal_id", "t.goal_id", "La meta"); if (typeof input.obligation_stopped === "boolean") clauses.push(input.obligation_stopped ? "ob.stopped_from_month IS NOT NULL" : "ob.stopped_from_month IS NULL"); const accountId = optionalId(input.account_id, "La cuenta"); if (accountId) { clauses.push("(t.account_id=? OR t.destination_account_id=?)"); bindings.push(accountId, accountId); } const type = cleanText(input.type); if (type && type !== "all") { clauses.push("t.type=?"); bindings.push(type); } const status = cleanText(input.status); if (status && status !== "all") { clauses.push("t.status=?"); bindings.push(status); } else if (input.include_voided !== true) clauses.push("t.status!='voided'"); const direction = cleanText(input.direction); if (direction === "debit") { clauses.push("t.type IN ('expense','transfer')"); if (accountId) { clauses.push("t.account_id=?"); bindings.push(accountId); } } else if (direction === "credit") { clauses.push("t.type IN ('income','transfer')"); if (accountId) { clauses.push("(t.type='income' AND t.account_id=?) OR (t.type='transfer' AND t.destination_account_id=? )"); bindings.push(accountId, accountId); } } const dateFrom = dateValue(input.date_from, "La fecha inicial"); const dateTo = dateValue(input.date_to, "La fecha final"); if (dateFrom) { clauses.push("t.occurred_on>=?"); bindings.push(dateFrom); } if (dateTo) { clauses.push("t.occurred_on<=?"); bindings.push(dateTo); } if (dateFrom && dateTo && dateFrom > dateTo) throw new McpReadError("La fecha inicial no puede ser posterior a la final."); const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total ${transactionJoins()} WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`${transactionSelect} ${transactionJoins()} WHERE ${where} ORDER BY t.occurred_on DESC,t.created_at DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map(mapTransaction); return { scope: "owner_private", filters: { query: queryText, type: type || "all", status: status || (input.include_voided === true ? "all" : "confirmed") }, items, page: pagination(offset, limit, items.length, total) }; };
  const getTransaction = async (input: Record<string, unknown>) => { const id = requiredId(input.transaction_id, "El movimiento"); const row = await query(`${transactionSelect} ${transactionJoins()} WHERE t.id=? AND t.owner_id=?`).bind(id, ownerId).first<Row>(); if (!row) throw new McpReadError("Movimiento no encontrado.", "not_found"); const transaction = mapTransaction(row); const refs = { task: transaction.taskId ? await query("SELECT id,title,done,archived FROM home_tasks WHERE id=? AND user_id=?").bind(transaction.taskId, shared).first<Row>() : null, project: transaction.projectId ? await query("SELECT id,name,status FROM home_projects WHERE id=? AND scope_id=?").bind(transaction.projectId, shared).first<Row>() : null, account: await query("SELECT id,name,type,archived FROM finance_accounts WHERE id=? AND owner_id=?").bind(transaction.accountId, ownerId).first<Row>(), destinationAccount: transaction.destinationAccountId ? await query("SELECT id,name,type,archived FROM finance_accounts WHERE id=? AND owner_id=?").bind(transaction.destinationAccountId, ownerId).first<Row>() : null, category: transaction.categoryId ? await query("SELECT id,name,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(transaction.categoryId, ownerId).first<Row>() : null, obligationOccurrence: transaction.obligationOccurrenceId ? await query("SELECT id,obligation_id,due_date,expected_minor,paid_minor,status FROM finance_obligation_occurrences WHERE id=? AND owner_id=?").bind(transaction.obligationOccurrenceId, ownerId).first<Row>() : null, goal: transaction.goalId ? await query("SELECT id,title,status,target_minor,reserved_minor FROM finance_goals WHERE id=? AND owner_id=?").bind(transaction.goalId, ownerId).first<Row>() : null }; return { scope: "owner_private", transaction, relationships: { task: refs.task ? { id: String(refs.task.id), title: String(refs.task.title), done: bool(refs.task.done), archived: bool(refs.task.archived) } : null, project: refs.project ? { id: String(refs.project.id), name: String(refs.project.name), status: String(refs.project.status) } : null, account: refs.account, destinationAccount: refs.destinationAccount, category: refs.category, obligationOccurrence: refs.obligationOccurrence, goal: refs.goal }, referenceStatus: { task: !!refs.task || !transaction.taskId, project: !!refs.project || !transaction.projectId, account: !!refs.account, destinationAccount: !!refs.destinationAccount || !transaction.destinationAccountId, category: !!refs.category || !transaction.categoryId, obligationOccurrence: !!refs.obligationOccurrence || !transaction.obligationOccurrenceId, goal: !!refs.goal || !transaction.goalId } }; };

  const getBudget = async (input: Record<string, unknown>) => {
    const month = monthValue(input.month);
    const categoryId = optionalId(input.category_id, "La categoría");
    const { limit, offset } = page(input as PageInput);
    const [categories, budgets, obligations, occurrences, transactions, goals, entries, accounts, settings, previousBudgets, previousOccurrenceCount] = await Promise.all([
      query("SELECT id,name,color FROM finance_categories WHERE owner_id=? AND kind='expense' ORDER BY name").bind(ownerId).all<Row>(),
      query("SELECT id,category_id,assigned_minor,concept,allocation_type FROM finance_budgets WHERE owner_id=? AND month=? ORDER BY created_at").bind(ownerId, month).all<Row>(),
      query("SELECT id,title,kind,active,reserved_minor,category_id,covered_by_budget,reserve_month,income_payment_mode,expense_payment_mode,stopped_from_month FROM finance_obligations WHERE owner_id=?").bind(ownerId).all<Row>(),
      query("SELECT id,obligation_id,due_date,expected_minor,paid_minor,status FROM finance_obligation_occurrences WHERE owner_id=? AND due_date>=? AND due_date<? ORDER BY due_date,created_at").bind(ownerId, `${month}-01`, `${monthNext(month)}-01`).all<Row>(),
      query("SELECT type,account_id,destination_account_id,amount_minor,fee_minor,fee_category_id,category_id,occurred_on,status,obligation_occurrence_id,goal_id,goal_reservation_consumed_minor FROM finance_transactions WHERE owner_id=? AND status='confirmed'").bind(ownerId).all<Row>(),
      query("SELECT id,status,reserved_minor,category_id,covered_by_budget FROM finance_goals WHERE owner_id=?").bind(ownerId).all<Row>(),
      query("SELECT goal_id,amount_minor,occurred_on,voided_at FROM finance_goal_entries WHERE owner_id=?").bind(ownerId).all<Row>(),
      query("SELECT id,type,opening_balance_minor,opening_balance_date,archived FROM finance_accounts WHERE owner_id=?").bind(ownerId).all<Row>(),
      query("SELECT safety_buffer_minor FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>(),
      query("SELECT COALESCE(SUM(assigned_minor),0) assigned_minor,COUNT(*) total FROM finance_budgets WHERE owner_id=? AND month=?").bind(ownerId, previousMonth(month)).first<Row>(),
      query("SELECT COUNT(*) total FROM finance_obligation_occurrences WHERE owner_id=? AND due_date>=? AND due_date<?").bind(ownerId, `${previousMonth(month)}-01`, `${month}-01`).first<Row>(),
    ]);
    const asOf = today();
    const balanceTransactions = transactions.results.map((row) => ({ type: String(row.type), accountId: String(row.account_id || ""), destinationAccountId: nullableString(row.destination_account_id), amountMinor: Number(row.amount_minor || 0), feeMinor: Number(row.fee_minor || 0), occurredOn: String(row.occurred_on), status: String(row.status) }));
    const accountBalances = accounts.results.map((row) => ({ id: String(row.id), type: String(row.type), archived: bool(row.archived), balanceMinor: calculateAccountBalance(String(row.id), Number(row.opening_balance_minor || 0), String(row.opening_balance_date), asOf, balanceTransactions) }));
    const liquidMinor = accountBalances.filter((account) => !account.archived && account.type !== "credit").reduce((sum, account) => sum + account.balanceMinor, 0);
    const safetyMinor = Number(settings?.safety_buffer_minor || 0);
    const spend = new Map<string, number>();
    const goalSpend = new Map<string, number>();
    for (const row of transactions.results) {
      const occurredOn = String(row.occurred_on);
      if (occurredOn > asOf || !occurredOn.startsWith(month)) continue;
      const add = (id: unknown, amount: number) => { if (id && amount > 0) spend.set(String(id), (spend.get(String(id)) || 0) + amount); };
      if (String(row.type) === "expense") {
        add(row.category_id, Number(row.amount_minor || 0));
        add(row.fee_category_id, Number(row.fee_minor || 0));
        if (row.category_id && Number(row.goal_reservation_consumed_minor || 0) > 0) goalSpend.set(String(row.category_id), (goalSpend.get(String(row.category_id)) || 0) + Number(row.goal_reservation_consumed_minor));
      } else if (String(row.type) === "transfer") add(row.category_id, Number(row.fee_minor || 0));
    }
    const commitment = calculateCommitments({
      month, liquidMinor, safetyMinor,
      budgets: budgets.results.map((row) => ({ categoryId: String(row.category_id), assignedMinor: Number(row.assigned_minor || 0), allocationType: String(row.allocation_type) === "additional" ? "additional" as const : "base" as const })),
      expenseSpendByCategory: spend,
      goalSpendByCategory: goalSpend,
      obligations: obligations.results.map((row) => ({ id: String(row.id), kind: String(row.kind), active: bool(row.active), reservedMinor: Number(row.reserved_minor || 0), categoryId: nullableString(row.category_id), coveredByBudget: bool(row.covered_by_budget), reserveMonth: String(row.reserve_month || ""), stoppedFromMonth: nullableString(row.stopped_from_month) })),
      obligationOccurrences: occurrences.results.map((row) => ({ id: String(row.id), obligationId: String(row.obligation_id), dueDate: String(row.due_date), expectedMinor: Number(row.expected_minor || 0), paidMinor: Number(row.paid_minor || 0), status: String(row.status) })),
      obligationPayments: transactions.results.filter((row) => row.obligation_occurrence_id).map((row) => ({ occurrenceId: String(row.obligation_occurrence_id), amountMinor: Number(row.amount_minor || 0), occurredOn: String(row.occurred_on), status: String(row.status) })),
      goals: goals.results.map((row) => ({ id: String(row.id), status: String(row.status), reservedMinor: Number(row.reserved_minor || 0), categoryId: nullableString(row.category_id), coveredByBudget: bool(row.covered_by_budget) })),
      goalContributions: entries.results.filter((row) => !row.voided_at).map((row) => ({ goalId: String(row.goal_id), amountMinor: Number(row.amount_minor || 0), occurredOn: String(row.occurred_on) })),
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
    let rows = commitment.budgetRows.map((row) => ({ ...row, categoryName: names.get(row.categoryId)?.name || "Sin categoría", color: names.get(row.categoryId)?.color || "#6b7787", allocations: allocations.get(row.categoryId) || [], budgetSharePercent: allBudgetMinor > 0 ? Number((row.effectiveAssignedMinor * 100 / allBudgetMinor).toFixed(1)) : null, spentSharePercent: allSpentMinor > 0 ? Number((row.spentMinor * 100 / allSpentMinor).toFixed(1)) : null, spentPercentOfBudget: row.effectiveAssignedMinor > 0 ? Number((row.spentMinor * 100 / row.effectiveAssignedMinor).toFixed(1)) : null }));
    if (categoryId) rows = rows.filter((row) => row.categoryId === categoryId);
    rows.sort((a, b) => a.categoryName.localeCompare(b.categoryName, "es"));
    const items = rows.slice(offset, offset + limit);
    const incomeRows = calculateIncomeBudgetRows(
      obligations.results.map((row) => ({ id: String(row.id), title: String(row.title || ""), kind: String(row.kind), categoryId: nullableString(row.category_id), active: bool(row.active), stoppedFromMonth: nullableString(row.stopped_from_month), incomePaymentMode: paymentMode(row.income_payment_mode), expensePaymentMode: paymentMode(row.expense_payment_mode) })),
      occurrences.results.map((row) => ({ id: String(row.id), obligationId: String(row.obligation_id), dueDate: String(row.due_date), expectedMinor: Number(row.expected_minor || 0), paidMinor: Number(row.paid_minor || 0), status: String(row.status) })),
    );
    const actualInMonth = (targetMonth: string, endDate?: string) => transactions.results.filter((row) => String(row.occurred_on).startsWith(targetMonth) && (!endDate || String(row.occurred_on) <= endDate)).reduce<{ received: number; spent: number; count: number }>((result, row) => {
      const occurredOn = String(row.occurred_on); if (occurredOn > asOf) return result;
      if (String(row.type) === "income") result.received += Number(row.amount_minor || 0);
      if (String(row.type) === "expense") result.spent += Number(row.amount_minor || 0) + Number(row.fee_minor || 0);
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
    const historical = await query("SELECT b.category_id,c.name category_name,b.concept,b.assigned_minor,b.month FROM finance_budgets b LEFT JOIN finance_categories c ON c.id=b.category_id AND c.owner_id=b.owner_id WHERE b.owner_id=? AND b.month<? AND b.concept!='' ORDER BY b.month DESC,b.updated_at DESC LIMIT 50").bind(ownerId, month).all<Row>();
    const comparison = input.include_comparison === false ? undefined : {
      previousMonth: { basePeriod: `${priorMonth}-01..${priorMonth}-${String(daysInMonth(priorMonth)).padStart(2,"0")}`, available: previousAvailable, reason: previousAvailable ? null : "sin base comparable", actualExpenses: pct(current.spent, previous.spent, previousAvailable), incomeReceived: pct(current.received, previous.received, previousAvailable), actualExpenseBaseMinor: previous.spent, incomeReceivedBaseMinor: previous.received, assignedBaseMinor: Number(previousBudgets?.assigned_minor || 0) },
      sameDayPreviousMonth: { basePeriod: `${priorMonth}-01..${priorEnd}`, available: previousSameDayAvailable, reason: previousSameDayAvailable ? null : "sin base comparable", actualExpenses: pct(currentSameDay.spent, previousSameDay.spent, previousSameDayAvailable), incomeReceived: pct(currentSameDay.received, previousSameDay.received, previousSameDayAvailable), actualExpenseBaseMinor: previousSameDay.spent, incomeReceivedBaseMinor: previousSameDay.received },
    };
    return { scope: "owner_private", month, summary: { liquidMinor, safetyBufferMinor: safetyMinor, budgetRemainingMinor: commitment.budgetRemainingMinor, obligationReservedMinor: commitment.obligationReservedMinor, goalReservedMinor: commitment.goalReservedMinor, coveredByBudgetMinor: commitment.coveredByBudgetMinor, committedMinor: commitment.committedMinor, uncommittedMinor: commitment.uncommittedMinor, incomeExpectedMinor: incomeRows.reduce((sum, item) => sum + item.expectedMinor, 0), incomeReceivedMinor: incomeRows.reduce((sum, item) => sum + item.receivedMinor, 0), incomeRemainingMinor: incomeRows.reduce((sum, item) => sum + item.remainingMinor, 0), expenseBudgetedMinor: allBudgetMinor, expenseActualMinor: allSpentMinor }, items, incomeRows, historicalConcepts: historical.results.map((row) => ({ categoryId: String(row.category_id), categoryName: nullableString(row.category_name), concept: String(row.concept), assignedMinor: Number(row.assigned_minor || 0), month: String(row.month) })), ...(comparison ? { comparison } : {}), page: pagination(offset, limit, items.length, rows.length) };
  };

  const listBudgetAllocations = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["b.owner_id=?"]; const bindings: unknown[] = [ownerId]; const month = cleanText(input.month); const categoryId = optionalId(input.category_id, "La categoría"); const allocationType = cleanText(input.allocation_type); if (month) { if (!/^\d{4}-\d{2}$/.test(month)) throw new McpReadError("El mes debe usar YYYY-MM."); clauses.push("b.month=?"); bindings.push(month); } if (categoryId) { clauses.push("b.category_id=?"); bindings.push(categoryId); } if (allocationType) { clauses.push("b.allocation_type=?"); bindings.push(allocationType); } const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("instr(lower(b.concept),lower(?))>0"); bindings.push(search); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM finance_budgets b WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT b.*,c.name category_name,c.color category_color FROM finance_budgets b LEFT JOIN finance_categories c ON c.id=b.category_id AND c.owner_id=b.owner_id WHERE ${where} ORDER BY b.month DESC,c.name,b.created_at LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map((row) => ({ id: String(row.id), month: String(row.month), categoryId: String(row.category_id), categoryName: nullableString(row.category_name), categoryColor: nullableString(row.category_color), assignedMinor: Number(row.assigned_minor || 0), concept: String(row.concept || ""), allocationType: String(row.allocation_type || "base"), createdAt: nullableString(row.created_at), updatedAt: nullableString(row.updated_at) })); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };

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

  const getFinanceReport = async (input: Record<string, unknown>) => { const groupBy = cleanText(input.group_by) || "day"; const groupExpressions: Record<string, string> = { day: "substr(t.occurred_on,1,10)", month: "substr(t.occurred_on,1,7)", category: "COALESCE(c.name,'Sin categoría')", account: "COALESCE(a.name,'Sin cuenta')", project: "COALESCE(hp.name,'Sin proyecto')", task: "COALESCE(ht.title,'Sin tarea')", type: "t.type", status: "t.status" }; const groupExpression = groupExpressions[groupBy]; if (!groupExpression) throw new McpReadError("Agrupación financiera inválida."); const { limit, offset } = page(input as PageInput); const clauses = ["t.owner_id=?"]; const bindings: unknown[] = [ownerId]; const from = dateValue(input.date_from, "La fecha inicial"); const to = dateValue(input.date_to, "La fecha final"); if (from) { clauses.push("t.occurred_on>=?"); bindings.push(from); } if (to) { clauses.push("t.occurred_on<=?"); bindings.push(to); } if (from && to && from > to) throw new McpReadError("La fecha inicial no puede ser posterior a la final."); const type = cleanText(input.type); if (type) { clauses.push("t.type=?"); bindings.push(type); } const status = cleanText(input.status); if (status && status !== "all") { clauses.push("t.status=?"); bindings.push(status); } else if (input.include_voided !== true) clauses.push("t.status!='voided'"); const categoryId = optionalId(input.category_id, "La categoría"); if (categoryId) { clauses.push("t.category_id=?"); bindings.push(categoryId); } const projectId = optionalId(input.project_id, "El proyecto"); if (projectId) { clauses.push("t.project_id=?"); bindings.push(projectId); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM (SELECT ${groupExpression} group_key ${transactionJoins()} WHERE ${where} GROUP BY ${groupExpression}) grouped`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT ${groupExpression} group_key,COUNT(*) transaction_count,COALESCE(SUM(t.amount_minor),0) gross_minor,COALESCE(SUM(t.fee_minor),0) fees_minor,COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount_minor WHEN t.type='expense' THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='adjustment' THEN t.amount_minor WHEN t.type='transfer' THEN -COALESCE(t.fee_minor,0) ELSE 0 END),0) net_cash_impact_minor ${transactionJoins()} WHERE ${where} GROUP BY ${groupExpression} ORDER BY group_key DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const summary = await query(`SELECT COUNT(*) transaction_count,COALESCE(SUM(t.amount_minor),0) gross_minor,COALESCE(SUM(t.fee_minor),0) fees_minor,COALESCE(SUM(CASE WHEN t.type='income' THEN t.amount_minor WHEN t.type='expense' THEN -(t.amount_minor+COALESCE(t.fee_minor,0)) WHEN t.type='adjustment' THEN t.amount_minor WHEN t.type='transfer' THEN -COALESCE(t.fee_minor,0) ELSE 0 END),0) net_cash_impact_minor ${transactionJoins()} WHERE ${where}`).bind(...bindings).first<Row>(); const items = rows.results.map((row) => ({ key: String(row.group_key || ""), transactionCount: Number(row.transaction_count || 0), grossMinor: Number(row.gross_minor || 0), feesMinor: Number(row.fees_minor || 0), netCashImpactMinor: Number(row.net_cash_impact_minor || 0) })); return { scope: "owner_private", groupBy, dateFrom: from || null, dateTo: to || null, summary: { transactionCount: Number(summary?.transaction_count || 0), grossMinor: Number(summary?.gross_minor || 0), feesMinor: Number(summary?.fees_minor || 0), netCashImpactMinor: Number(summary?.net_cash_impact_minor || 0) }, items, page: pagination(offset, limit, items.length, total) }; };

  const listAuditLog = async (input: Record<string, unknown>) => { const { limit, offset } = page(input as PageInput); const clauses = ["a.owner_id=?"]; const bindings: unknown[] = [ownerId]; const entityType = cleanText(input.entity_type); const domain = cleanText(input.domain); const entityId = optionalId(input.entity_id, "La entidad"); const action = cleanText(input.action); if (domain) { if (domain === "home") clauses.push("a.entity_type IN ('task','note','movement','area','project','event')"); else if (domain === "finance") clauses.push("a.entity_type IN ('account','category','budget','obligation','transaction','goal','goal_entry','finance_settings','settings')"); else throw new McpReadError("Dominio de auditoría inválido."); } if (entityType) { clauses.push("a.entity_type=?"); bindings.push(entityType); } if (entityId) { clauses.push("a.entity_id=?"); bindings.push(entityId); } if (action) { clauses.push("a.action=?"); bindings.push(action); } const from = dateValue(input.date_from, "La fecha inicial"); const to = dateValue(input.date_to, "La fecha final"); if (from) { clauses.push("substr(a.occurred_at,1,10)>=?"); bindings.push(from); } if (to) { clauses.push("substr(a.occurred_at,1,10)<=?"); bindings.push(to); } const search = cleanText(input.query); if (search) { if (search.length > 200) throw new McpReadError("La búsqueda es demasiado larga."); clauses.push("(instr(lower(a.metadata),lower(?))>0 OR instr(lower(a.entity_id),lower(?))>0 OR instr(lower(a.action),lower(?))>0)"); const like = search; bindings.push(like, like, like); } const where = clauses.join(" AND "); const total = countOf(await query(`SELECT COUNT(*) total FROM audit_log a WHERE ${where}`).bind(...bindings).first<{ total: number }>()); const rows = await query(`SELECT a.* FROM audit_log a WHERE ${where} ORDER BY a.occurred_at DESC LIMIT ? OFFSET ?`).bind(...bindings, limit, offset).all<Row>(); const items = rows.results.map((row) => ({ id: String(row.id), entityType: String(row.entity_type), entityId: String(row.entity_id), action: String(row.action), metadata: jsonObject(row.metadata), occurredAt: String(row.occurred_at) })); return { scope: "owner_private", items, page: pagination(offset, limit, items.length, total) }; };

  const getConfiguration = async (input: Record<string, unknown>) => { const section = cleanText(input.section) || "all"; if (!["all", "home", "finance"].includes(section)) throw new McpReadError("Sección de configuración inválida."); const result: Record<string, unknown> = { scope: "owner_private", sections: [] }; if (section === "all" || section === "home") { const workspace = await query("SELECT user_id,budget_limit,sort_mode,created_at,updated_at FROM home_workspaces WHERE user_id=?").bind(shared).first<Row>(); result.home = workspace ? { scope: "shared_household", budgetLimit: workspace.budget_limit == null || workspace.budget_limit === "" ? null : Number(workspace.budget_limit), sort: String(workspace.sort_mode || "manual"), createdAt: nullableString(workspace.created_at), updatedAt: nullableString(workspace.updated_at) } : null; (result.sections as string[]).push("home"); } if (section === "all" || section === "finance") { const settings = await query("SELECT owner_id,currency,timezone,safety_buffer_minor,transfer_same_bank_rate_bps,transfer_ach_rate_bps,transfer_lbtr_surcharge_minor,transfer_same_bank_fee_minor,transfer_ach_fee_minor,transfer_lbtr_fee_minor,transfer_bank_fees_json,updated_at FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>(); result.finance = settings ? { currency: String(settings.currency || "DOP"), timezone: String(settings.timezone || "America/Santo_Domingo"), safetyBufferMinor: Number(settings.safety_buffer_minor || 0), transferSameBankRateBps: Number(settings.transfer_same_bank_rate_bps || 0), transferLbtrSurchargeMinor: Number(settings.transfer_lbtr_surcharge_minor || 0), transferAchRateBps: Number(settings.transfer_ach_rate_bps || 0), transferSameBankFeeMinor: Number(settings.transfer_same_bank_fee_minor || 0), transferAchFeeMinor: Number(settings.transfer_ach_fee_minor || 0), transferLbtrFeeMinor: Number(settings.transfer_lbtr_fee_minor || 0), transferBankFees: jsonObject(settings.transfer_bank_fees_json), updatedAt: nullableString(settings.updated_at) } : null; (result.sections as string[]).push("finance"); } return result; };

  const validateReferences = async (input: Record<string, unknown>) => {
    const { limit, offset } = page(input as PageInput); const issues: Array<Record<string, unknown>> = []; const add = (entityType: string, entityId: string, relation: string, message: string, severity: "error" | "warning" = "error") => issues.push({ severity, entityType, entityId, relation, message }); const [tasks, notes, movements, areas, projects, events, accounts, categories, concepts, transactions, budgets, obligations, occurrences, goals, entries] = await Promise.all([query("SELECT id,parent_id,area_id,project_id,dependencies FROM home_tasks WHERE user_id=?").bind(shared).all<Row>(), query("SELECT id,task_id FROM home_notes WHERE user_id=?").bind(shared).all<Row>(), query("SELECT id,task_id FROM home_movements WHERE user_id=?").bind(shared).all<Row>(), query("SELECT id FROM home_areas WHERE scope_id=?").bind(shared).all<Row>(), query("SELECT id,area_id FROM home_projects WHERE scope_id=?").bind(shared).all<Row>(), query("SELECT id,area_id,project_id,linked_task_id FROM calendar_events WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id FROM finance_accounts WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id FROM finance_categories WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id FROM finance_concepts WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,account_id,destination_account_id,category_id,fee_category_id,task_id,project_id,obligation_occurrence_id,goal_id FROM finance_transactions WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,category_id FROM finance_budgets WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,account_id,category_id FROM finance_obligations WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,obligation_id,transaction_id FROM finance_obligation_occurrences WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,account_id,category_id,linked_task_id,linked_project_id FROM finance_goals WHERE owner_id=?").bind(ownerId).all<Row>(), query("SELECT id,goal_id FROM finance_goal_entries WHERE owner_id=?").bind(ownerId).all<Row>()]);
    const ids = (rows: Row[]) => new Set(rows.map((row) => String(row.id))); const taskIds = ids(tasks.results), areaIds = ids(areas.results), projectIds = ids(projects.results), accountIds = ids(accounts.results), categoryIds = ids(categories.results), obligationIds = ids(obligations.results), occurrenceIds = ids(occurrences.results), goalIds = ids(goals.results); const parentMap = new Map(tasks.results.map((row) => [String(row.id), nullableString(row.parent_id)]));
    for (const row of projects.results) if (row.area_id && !areaIds.has(String(row.area_id))) add("project", String(row.id), "area", "El área del proyecto no existe."); for (const row of tasks.results) { const id = String(row.id); if (row.parent_id && !taskIds.has(String(row.parent_id))) add("task", id, "parent", "La tarea madre no existe."); if (row.area_id && !areaIds.has(String(row.area_id))) add("task", id, "area", "El área de la tarea no existe."); if (row.project_id && !projectIds.has(String(row.project_id))) add("task", id, "project", "El proyecto de la tarea no existe."); for (const dependency of jsonStrings(row.dependencies)) if (!taskIds.has(dependency)) add("task", id, "dependency", `La dependencia ${dependency} no existe.`); let cursor: string | null = id; const seen = new Set<string>(); while (cursor) { if (seen.has(cursor)) { add("task", id, "parent", "La jerarquía de subtareas contiene un ciclo."); break; } seen.add(cursor); cursor = parentMap.get(cursor) || null; } }
    for (const row of notes.results) if (!taskIds.has(String(row.task_id))) add("note", String(row.id), "task", "La nota apunta a una tarea inexistente."); for (const row of movements.results) if (!taskIds.has(String(row.task_id))) add("movement", String(row.id), "task", "El movimiento histórico apunta a una tarea inexistente."); for (const row of events.results) { if (row.area_id && !areaIds.has(String(row.area_id))) add("event", String(row.id), "area", "El evento apunta a un área inexistente."); if (row.project_id && !projectIds.has(String(row.project_id))) add("event", String(row.id), "project", "El evento apunta a un proyecto inexistente."); if (row.linked_task_id && !taskIds.has(String(row.linked_task_id))) add("event", String(row.id), "task", "El evento apunta a una tarea inexistente."); }
    for (const row of transactions.results) { const id = String(row.id); if (!accountIds.has(String(row.account_id))) add("transaction", id, "account", "La cuenta de origen no existe."); if (row.destination_account_id && !accountIds.has(String(row.destination_account_id))) add("transaction", id, "destinationAccount", "La cuenta destino no existe."); if (row.category_id && !categoryIds.has(String(row.category_id))) add("transaction", id, "category", "La categoría no existe."); if (row.fee_category_id && !categoryIds.has(String(row.fee_category_id))) add("transaction", id, "feeCategory", "La categoría de comisión no existe."); if (row.task_id && !taskIds.has(String(row.task_id))) add("transaction", id, "task", "El movimiento apunta a una tarea inexistente."); if (row.project_id && !projectIds.has(String(row.project_id))) add("transaction", id, "project", "El movimiento apunta a un proyecto inexistente."); if (row.obligation_occurrence_id && !occurrenceIds.has(String(row.obligation_occurrence_id))) add("transaction", id, "obligationOccurrence", "El movimiento apunta a una ocurrencia inexistente."); if (row.goal_id && !goalIds.has(String(row.goal_id))) add("transaction", id, "goal", "El movimiento apunta a una meta inexistente."); }
    for (const row of budgets.results) if (!categoryIds.has(String(row.category_id))) add("budget", String(row.id), "category", "La asignación presupuestaria apunta a una categoría inexistente."); for (const row of obligations.results) { if (row.account_id && !accountIds.has(String(row.account_id))) add("obligation", String(row.id), "account", "La obligación apunta a una cuenta inexistente."); if (row.category_id && !categoryIds.has(String(row.category_id))) add("obligation", String(row.id), "category", "La obligación apunta a una categoría inexistente."); } for (const row of occurrences.results) if (!obligationIds.has(String(row.obligation_id))) add("obligationOccurrence", String(row.id), "obligation", "La ocurrencia apunta a una obligación inexistente."); for (const row of goals.results) { if (row.account_id && !accountIds.has(String(row.account_id))) add("goal", String(row.id), "account", "La meta apunta a una cuenta inexistente."); if (row.category_id && !categoryIds.has(String(row.category_id))) add("goal", String(row.id), "category", "La categoría de la meta no existe."); if (row.linked_task_id && !taskIds.has(String(row.linked_task_id))) add("goal", String(row.id), "task", "La meta apunta a una tarea inexistente."); if (row.linked_project_id && !projectIds.has(String(row.linked_project_id))) add("goal", String(row.id), "project", "La meta apunta a un proyecto inexistente."); } for (const row of entries.results) if (!goalIds.has(String(row.goal_id))) add("goalEntry", String(row.id), "goal", "El aporte apunta a una meta inexistente."); for (const row of occurrences.results) if (row.transaction_id && !transactions.results.some((transaction) => String(transaction.id) === String(row.transaction_id))) add("obligationOccurrence", String(row.id), "transaction", "La ocurrencia referencia un movimiento inexistente.", "warning"); const items = issues.slice(offset, offset + limit); return { scope: "owner_private", valid: issues.length === 0, checked: { tasks: tasks.results.length, notes: notes.results.length, movements: movements.results.length, areas: areas.results.length, projects: projects.results.length, events: events.results.length, accounts: accounts.results.length, categories: categories.results.length, concepts: concepts.results.length, transactions: transactions.results.length, budgets: budgets.results.length, obligations: obligations.results.length, occurrences: occurrences.results.length, goals: goals.results.length, goalEntries: entries.results.length }, issueCount: issues.length, items, page: pagination(offset, limit, items.length, issues.length) };
  };


  const searchAll = async (input: Record<string, unknown>) => { const search = cleanText(input.query); if (search.length < 2 || search.length > 200) throw new McpReadError("La búsqueda general requiere entre 2 y 200 caracteres."); const limit = Math.min(20, Math.max(1, Number.isInteger(input.limit_per_type) ? Number(input.limit_per_type) : 5)); const like = search; const [tasks, projects, areas, events, accounts, transactions, obligations, goals, categories, concepts] = await Promise.all([query("SELECT id,title,description,done,archived FROM home_tasks WHERE user_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(description),lower(?))>0 OR instr(lower(tags),lower(?))>0) ORDER BY updated_at DESC LIMIT ?").bind(shared, like, like, like, limit).all<Row>(), query("SELECT id,name,description,status FROM home_projects WHERE scope_id=? AND (instr(lower(name),lower(?))>0 OR instr(lower(description),lower(?))>0) ORDER BY updated_at DESC LIMIT ?").bind(shared, like, like, limit).all<Row>(), query("SELECT id,name,color FROM home_areas WHERE scope_id=? AND instr(lower(name),lower(?))>0 ORDER BY name LIMIT ?").bind(shared, like, limit).all<Row>(), query("SELECT id,title,start_date,end_date,status FROM calendar_events WHERE owner_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(description),lower(?))>0 OR instr(lower(location),lower(?))>0) ORDER BY start_date DESC LIMIT ?").bind(ownerId, like, like, like, limit).all<Row>(), query("SELECT id,name,type,archived FROM finance_accounts WHERE owner_id=? AND (instr(lower(name),lower(?))>0 OR instr(lower(bank_name),lower(?))>0) ORDER BY name LIMIT ?").bind(ownerId, like, like, limit).all<Row>(), query(`${transactionSelect} ${transactionJoins()} WHERE t.owner_id=? AND (instr(lower(t.description),lower(?))>0 OR instr(lower(t.counterparty_bank),lower(?))>0 OR instr(lower(t.transfer_mode),lower(?))>0 OR instr(lower(ob.title),lower(?))>0 OR instr(lower(ob.concept),lower(?))>0 OR instr(lower(d.bank_name),lower(?))>0) ORDER BY t.occurred_on DESC LIMIT ?`).bind(ownerId, like, like, like, like, like, like, limit).all<Row>(), query("SELECT id,title,concept,kind,next_due_date,active,income_payment_mode,expense_payment_mode,stopped_from_month FROM finance_obligations WHERE owner_id=? AND (instr(lower(title),lower(?))>0 OR instr(lower(concept),lower(?))>0) ORDER BY next_due_date LIMIT ?").bind(ownerId, like, like, limit).all<Row>(), query("SELECT id,title,status,target_minor,reserved_minor FROM finance_goals WHERE owner_id=? AND instr(lower(title),lower(?))>0 ORDER BY target_date LIMIT ?").bind(ownerId, like, limit).all<Row>(), query("SELECT id,name,kind,color FROM finance_categories WHERE owner_id=? AND instr(lower(name),lower(?))>0 ORDER BY name LIMIT ?").bind(ownerId, like, limit).all<Row>(), query("SELECT id,concept FROM finance_concepts WHERE owner_id=? AND instr(lower(concept),lower(?))>0 ORDER BY concept LIMIT ?").bind(ownerId, like, limit).all<Row>()]); return { query: search, shared: { tasks: tasks.results.map((row) => ({ id: String(row.id), title: String(row.title), description: String(row.description || ""), done: bool(row.done), archived: bool(row.archived) })), projects: projects.results.map((row) => ({ id: String(row.id), name: String(row.name), description: String(row.description || ""), status: String(row.status) })), areas: areas.results.map((row) => ({ id: String(row.id), name: String(row.name), color: String(row.color || "") })) }, private: { events: events.results.map((row) => ({ id: String(row.id), title: String(row.title), startDate: String(row.start_date), endDate: String(row.end_date), status: String(row.status) })), accounts: accounts.results.map((row) => ({ id: String(row.id), name: String(row.name), type: String(row.type), archived: bool(row.archived) })), transactions: transactions.results.map(mapTransaction), obligations: obligations.results.map((row) => ({ id: String(row.id), title: String(row.title), concept: String(row.concept || ""), kind: String(row.kind), paymentMode: String(row.kind) === "income" ? paymentMode(row.income_payment_mode) : paymentMode(row.expense_payment_mode), nextDueDate: String(row.next_due_date), active: bool(row.active), stoppedFromMonth: nullableString(row.stopped_from_month), status: row.stopped_from_month ? "stopped" : bool(row.active) ? "active" : "inactive" })), goals: goals.results.map((row) => ({ id: String(row.id), title: String(row.title), status: String(row.status), targetMinor: Number(row.target_minor || 0), reservedMinor: Number(row.reserved_minor || 0) })), categories: categories.results.map((row) => ({ id: String(row.id), name: String(row.name), kind: String(row.kind) })), concepts: concepts.results.map((row) => ({ id: String(row.id), concept: String(row.concept) })) } }; };

  return { searchTasks, getTask, listTaskRelations, listAreas, getArea, listProjects, getProject, listCalendarEvents, getCalendarEvent, getAgenda, listAccounts, getAccount, listCategories, listConcepts, searchTransactions, getTransaction, getBudget, listBudgetAllocations, listObligations, getObligation, listObligationOccurrences, listGoals, getGoal, listGoalEntries, getFinanceReport, listAuditLog, getConfiguration, validateReferences, searchAll };
}
