import { dateInTimeZone } from "../finance-math.ts";
import { isCalendarDate, assertTaskHierarchy } from "./validation.ts";
import { domainDatabase, domainHomeScope, domainNow, type DomainDatabase } from "./context.ts";
import { DomainReferenceError } from "./errors.ts";
import { assertTaskDateRelations, latestChildCompletionDate } from "../task-date-rules.ts";
import { taskBudgetAdjustmentPending } from "../task-financial-planning.ts";
import { defaultTaskOrganizationConfig, normalizeTaskOrganizationConfig, type TaskOrganizationConfig } from "../task-organization.ts";

export type Task = {
  id: string; parentId: string | null; title: string; description: string; priority: string;
  effort: string; owner: string; areaId: string | null; projectId: string | null; startDate: string; scheduledDate: string; scheduledStartTime: string; scheduledEndTime: string; dueDate: string; createdAt: string | null; updatedAt: string;
  completedAt: string | null; done: boolean; archived: boolean; estimate: number | null;
  estimatedExpenseMinor: number | null; expenseCategoryId: string | null; expenseConceptId: string | null; financeSpaceId?: string | null; expenseAdjustmentPending: boolean;
  actual: number | null; tags: string[]; dependencies: string[]; risk: string; order: number;
};
export type Note = { id: string; taskId: string; text: string; author: string; createdAt: string; updatedAt: string };
export type Movement = { id: string; taskId: string; amount: number; description: string; date: string; createdAt: string };
const priorities = new Set(["P+++", "P++", "P+", "P", "NP++", "NP+", "NP"]);
const efforts = new Set(["baja", "media", "alta"]);
const now = domainNow;
const uid = () => crypto.randomUUID();
const n = (v: unknown) => v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const date = (v: unknown) => { const value=String(v ?? "").trim(); if(!value) return ""; if(!isCalendarDate(value)) throw new Error("Una fecha no es válida"); return value; };
const arr = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const json = (v: unknown) => { try { return JSON.parse(String(v ?? "[]")); } catch { return []; } };
const db = domainDatabase;

export function userId(request: Request) {
  const id = request.headers.get("oai-authenticated-user-id");
  // The managed Sites preview intentionally does not emulate dispatch identity.
  // This isolated fallback only makes local QA possible; deployed requests never use it.
  if (!id && ["127.0.0.1", "localhost"].includes(new URL(request.url).hostname)) return "local_preview_owner";
  if (!id) throw new Response("Acceso no autorizado", { status: 401 });
  return id;
}
export function userName(request: Request) {
  const value = request.headers.get("oai-authenticated-user-full-name");
  return value && request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8" ? decodeURIComponent(value) : request.headers.get("oai-authenticated-user-email") || "Propietario";
}

export async function ensureSeed() {
  const database = db();
  const scope = domainHomeScope();
  const stamp = now();
  await database.prepare("INSERT OR IGNORE INTO home_workspaces (user_id,budget_limit,sort_mode,created_at,updated_at) VALUES (?,?,?,?,?)")
    .bind(scope, null, "manual", stamp, stamp).run();
}

function taskRow(r: Record<string, unknown>): Task { return { id:String(r.id), parentId:r.parent_id ? String(r.parent_id) : null, title:String(r.title), description:String(r.description||""), priority:String(r.priority), effort:String(r.effort), owner:String(r.owner||""), areaId:r.area_id?String(r.area_id):null, projectId:r.project_id?String(r.project_id):null, startDate:String(r.start_date||""), scheduledDate:String(r.scheduled_date||""), scheduledStartTime:String(r.scheduled_start_time||""), scheduledEndTime:String(r.scheduled_end_time||""), dueDate:String(r.due_date||""), createdAt:r.created_at ? String(r.created_at) : null, updatedAt:String(r.updated_at), completedAt:r.completed_at ? String(r.completed_at) : null, done:Number(r.done)===1, archived:Number(r.archived)===1, estimate:n(r.estimate), estimatedExpenseMinor:r.estimated_expense_minor==null?null:Number(r.estimated_expense_minor), expenseCategoryId:r.expense_category_id?String(r.expense_category_id):null, expenseConceptId:r.expense_concept_id?String(r.expense_concept_id):null, financeSpaceId:r.finance_space_id?String(r.finance_space_id):null, expenseAdjustmentPending:Number(r.expense_adjustment_pending)===1, actual:n(r.actual), tags:arr(json(r.tags)), dependencies:arr(json(r.dependencies)), risk:String(r.risk||""), order:Number(r.order_index)||0 }; }
function noteRow(r: Record<string, unknown>): Note { return { id:String(r.id), taskId:String(r.task_id), text:String(r.text), author:String(r.author||""), createdAt:String(r.created_at), updatedAt:String(r.updated_at) }; }
function movementRow(r: Record<string, unknown>): Movement { return { id:String(r.id), taskId:String(r.task_id), amount:Number(r.amount), description:String(r.description||""), date:String(r.date), createdAt:String(r.created_at) }; }

export async function stateFor(preferenceUserId = domainHomeScope()) {
  const database = db();
  const scope = domainHomeScope();
  const [workspace,tasks,notes,movements] = await Promise.all([
    database.prepare("SELECT * FROM home_workspaces WHERE user_id=?").bind(scope).first<Record<string,unknown>>(),
    database.prepare("SELECT * FROM home_tasks WHERE user_id=? ORDER BY order_index ASC").bind(scope).all<Record<string,unknown>>(),
    database.prepare("SELECT * FROM home_notes WHERE user_id=? ORDER BY created_at DESC").bind(scope).all<Record<string,unknown>>(),
    database.prepare("SELECT * FROM home_movements WHERE user_id=? ORDER BY date DESC, created_at DESC").bind(scope).all<Record<string,unknown>>(),
  ]);
  const preferenceColumns = await database.prepare("PRAGMA table_info(home_user_preferences)").all<Record<string, unknown>>().catch(() => ({ results: [] }));
  const preferencesReady = preferenceColumns.results.some((row) => String(row.name) === "task_organization_json");
  const preferences = preferencesReady ? await database.prepare("SELECT task_organization_json FROM home_user_preferences WHERE user_id=?").bind(preferenceUserId).first<{ task_organization_json: string }>() : null;
  let taskOrganization = defaultTaskOrganizationConfig();
  if (preferences?.task_organization_json) { try { taskOrganization = normalizeTaskOrganizationConfig(JSON.parse(preferences.task_organization_json)); } catch { taskOrganization = defaultTaskOrganizationConfig(); } }
  return { budgetLimit:n(workspace?.budget_limit), sort:String(workspace?.sort_mode || "manual"), taskOrganization, taskOrganizationReady: preferencesReady, tasks:tasks.results.map(taskRow), notes:notes.results.map(noteRow), movements:movements.results.map(movementRow) };
}

async function ownedTasks(user: string) { const rows = await db().prepare("SELECT * FROM home_tasks WHERE user_id=?").bind(user).all<Record<string,unknown>>(); const tasks=rows.results.map(taskRow); assertTaskHierarchy(tasks); return tasks; }
function children(tasks: Task[], id: string | null) { return tasks.filter(t => t.parentId === id); }
function dateNodes(tasks: Task[]) { return tasks.map(({ id, parentId, title, startDate, scheduledDate, dueDate, completedAt, done }) => ({ id, parentId, title, startDate, scheduledDate, dueDate, completedAt, done })); }
function descendants(tasks: Task[], id: string) { const out:string[]=[],pending=[id],seen=new Set([id]); const byParent=new Map<string,Task[]>();for(const task of tasks)if(task.parentId){const siblings=byParent.get(task.parentId)||[];siblings.push(task);byParent.set(task.parentId,siblings);}while(pending.length){for(const child of byParent.get(pending.pop()!)||[]){if(seen.has(child.id))throw new Error("La jerarquía contiene un ciclo");seen.add(child.id);out.push(child.id);pending.push(child.id);}}return out; }
function ancestors(tasks: Task[], id: string) { const out:string[]=[]; let cur=tasks.find(t=>t.id===id); const seen=new Set<string>(); while(cur?.parentId && !seen.has(cur.parentId)){seen.add(cur.parentId);out.push(cur.parentId);cur=tasks.find(t=>t.id===cur!.parentId);} return out; }
async function touch(user: string) { await db().prepare("UPDATE home_workspaces SET updated_at=? WHERE user_id=?").bind(now(),user).run(); }
function scheduling(body:Record<string,unknown>, task?:Task) { const startDate=body.startDate===undefined?task?.startDate||"":date(body.startDate); const scheduledDate=body.scheduledDate===undefined?task?.scheduledDate||"":date(body.scheduledDate); const dueDate=body.dueDate===undefined?task?.dueDate||"":date(body.dueDate); if(startDate&&dueDate&&startDate>dueDate) throw new Error("La fecha de inicio no puede ser posterior a la fecha límite"); if(scheduledDate&&startDate&&scheduledDate<startDate) throw new Error("La fecha programada no puede ser anterior al inicio"); if(scheduledDate&&dueDate&&scheduledDate>dueDate) throw new Error("La fecha programada no puede ser posterior a la fecha límite"); return {startDate,scheduledDate,dueDate}; }
function clock(v: unknown) { const value=String(v??"").trim(); if(value&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error("La hora no es válida"); return value; }
function context(body:Record<string,unknown>, task?:Task, parent?:Task) { const scheduledStartTime=body.scheduledStartTime===undefined?task?.scheduledStartTime||"":clock(body.scheduledStartTime); const scheduledEndTime=body.scheduledEndTime===undefined?task?.scheduledEndTime||"":clock(body.scheduledEndTime); if(scheduledStartTime&&scheduledEndTime&&scheduledEndTime<=scheduledStartTime) throw new Error("La hora final debe ser posterior a la hora de inicio"); return {areaId:body.areaId===undefined?task?.areaId||parent?.areaId||null:(body.areaId?String(body.areaId):null),projectId:body.projectId===undefined?task?.projectId||parent?.projectId||null:(body.projectId?String(body.projectId):null),scheduledStartTime,scheduledEndTime}; }
async function validateTaskContext(scope: string, value: ReturnType<typeof context>) {
  if (value.areaId) {
    const area = await db().prepare("SELECT id FROM home_areas WHERE id=? AND scope_id=?").bind(value.areaId, scope).first();
    if (!area) throw new DomainReferenceError("El área seleccionada no existe o no pertenece a este espacio");
  }
  if (value.projectId) {
    const project = await db().prepare("SELECT id FROM home_projects WHERE id=? AND scope_id=?").bind(value.projectId, scope).first();
    if (!project) throw new DomainReferenceError("El proyecto seleccionado no existe o no pertenece a este espacio");
  }
}
async function cascadeAncestors(user: string, tasks: Task[], startingParent: string | null, completedStamp = now()) { let cursor=startingParent; const statements=[]; const stamp=now(); while(cursor){ const t=tasks.find(x=>x.id===cursor); if(!t) break; const direct=children(tasks,cursor),yes=direct.length>0 && direct.every(x=>x.done); const latest=direct.filter(x=>x.completedAt).map(x=>x.completedAt!).sort().at(-1)||completedStamp; const parentStamp=yes?latest:null; const completionNeedsUpdate=yes && (!t.completedAt || t.completedAt.slice(0,10)<latest.slice(0,10)); if(yes!==t.done || completionNeedsUpdate){ t.done=yes; t.completedAt=parentStamp; statements.push(db().prepare("UPDATE home_tasks SET done=?, completed_at=?, updated_at=? WHERE id=? AND user_id=?").bind(yes?1:0,parentStamp,stamp,t.id,user)); } cursor=t.parentId; } if(statements.length) await db().batch(statements); }

function validateDependencies(tasks: Task[], id: string, dependencies: string[]) {
  const graph = new Map(tasks.map((task) => [task.id, task.dependencies]));
  graph.set(id, dependencies);
  if (new Set(dependencies).size !== dependencies.length) throw new Error("Las dependencias no pueden repetirse");
  for (const dependency of dependencies) if (!graph.has(dependency)) throw new DomainReferenceError("La dependencia no existe");
  const pending = [...dependencies], seen = new Set<string>();
  while (pending.length) {
    const node = pending.pop()!;
    if (node === id) throw new Error("Las dependencias no pueden contener ciclos");
    if (seen.has(node)) continue;
    seen.add(node); pending.push(...(graph.get(node) || []));
  }
}

async function auditDomain(actorId: string, entityType: "task" | "note" | "movement", entityId: string, action: string, metadata: Record<string, unknown> = {}) {
  await db().prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)")
    .bind(uid(), actorId, entityType, entityId, action, JSON.stringify(metadata), now()).run();
}

function plannedMinor(value: unknown, fallback: number | null) {
  if (value === undefined) return fallback;
  if (value === null || value === "") return null;
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error("El estimado total debe ser un importe válido en centavos");
  return result;
}

const taskFinanceSchemaCache = new WeakMap<DomainDatabase, Promise<boolean>>();
function taskFinanceSchemaReady(database: DomainDatabase) {
  const cached = taskFinanceSchemaCache.get(database);
  if (cached) return cached;
  const check = Promise.all([
    database.prepare("PRAGMA table_info(home_tasks)").all<Record<string, unknown>>(),
    database.prepare("PRAGMA table_info(finance_task_budget_allocations)").all<Record<string, unknown>>(),
  ]).then(([taskColumns, allocations]) => {
    const taskNames = new Set(taskColumns.results.map((row) => String(row.name)));
    const allocationNames = new Set(allocations.results.map((row) => String(row.name)));
    const ready = ["estimated_expense_minor", "expense_category_id", "expense_concept_id", "expense_adjustment_pending"].every((name) => taskNames.has(name))
      && ["owner_id", "task_id", "budget_id", "amount_minor"].every((name) => allocationNames.has(name));
    if (!ready) taskFinanceSchemaCache.delete(database);
    return ready;
  });
  taskFinanceSchemaCache.set(database, check);
  return check;
}

const taskFinanceSpaceSchemaCache = new WeakMap<DomainDatabase, Promise<boolean>>();
function taskFinanceSpaceSchemaReady(database: DomainDatabase) {
  const cached = taskFinanceSpaceSchemaCache.get(database);
  if (cached) return cached;
  const check = Promise.all([
    database.prepare("PRAGMA table_info(home_tasks)").all<Record<string, unknown>>(),
    database.prepare("PRAGMA table_info(finance_budgets)").all<Record<string, unknown>>(),
  ]).then(([tasks, budgets]) => {
    const ready = tasks.results.some((row) => String(row.name) === "finance_space_id")
      && budgets.results.some((row) => String(row.name) === "space_id");
    if (!ready) taskFinanceSpaceSchemaCache.delete(database);
    return ready;
  });
  taskFinanceSpaceSchemaCache.set(database, check);
  return check;
}

const scheduleMonth = (value: string) => /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(value) ? value.slice(0, 7) : "";

export async function taskBudgetPlanLinks(database: DomainDatabase, ownerId: string, taskId: string) {
  const spaceReady = await taskFinanceSpaceSchemaReady(database);
  const rows = await database.prepare(`SELECT a.id,a.task_id,a.budget_id,a.amount_minor,b.month,b.category_id,b.concept_id,${spaceReady ? "b.space_id" : "NULL AS space_id"} FROM finance_task_budget_allocations a JOIN finance_budgets b ON b.id=a.budget_id AND b.owner_id=a.owner_id WHERE a.owner_id=? AND a.task_id=?`)
    .bind(ownerId, taskId).all<Record<string, unknown>>();
  return rows.results.map((row) => ({ id: String(row.id), taskId: String(row.task_id), budgetId: String(row.budget_id), amountMinor: Number(row.amount_minor || 0), month: String(row.month), categoryId: String(row.category_id), conceptId: row.concept_id ? String(row.concept_id) : null, spaceId: row.space_id ? String(row.space_id) : null }));
}

export async function taskBudgetSpendByMonth(database: DomainDatabase, ownerId: string, taskId: string) {
  const transactionColumns = await database.prepare("PRAGMA table_info(finance_transactions)").all<Record<string, unknown>>();
  const hasTax = transactionColumns.results.some((row) => String(row.name) === "recharge_tax_minor");
  const distributionColumns = await database.prepare("PRAGMA table_info(finance_transaction_distributions)").all<Record<string, unknown>>();
  const hasDistributions = ["transaction_id", "amount_minor", "task_id"].every((name) => distributionColumns.results.some((row) => String(row.name) === name));
  const transactions = await database.prepare(`SELECT id,occurred_on,amount_minor,${hasTax ? "recharge_tax_minor" : "0 AS recharge_tax_minor"},task_id FROM finance_transactions WHERE owner_id=? AND type='expense' AND status='confirmed' AND (task_id=?${hasDistributions ? " OR EXISTS (SELECT 1 FROM finance_transaction_distributions d WHERE d.owner_id=finance_transactions.owner_id AND d.transaction_id=finance_transactions.id AND d.task_id=?)" : ""})`)
    .bind(ownerId, taskId, ...(hasDistributions ? [taskId] : [])).all<Record<string, unknown>>();
  const distributions = hasDistributions
    ? await database.prepare(`SELECT d.transaction_id,d.amount_minor,d.task_id FROM finance_transaction_distributions d JOIN finance_transactions t ON t.owner_id=d.owner_id AND t.id=d.transaction_id WHERE d.owner_id=? AND t.type='expense' AND t.status='confirmed' AND (t.task_id=? OR d.task_id=?) ORDER BY d.transaction_id,d.position,d.id`).bind(ownerId, taskId, taskId).all<Record<string, unknown>>()
    : { results: [] as Record<string, unknown>[] };
  const linesByTransaction = new Map<string, Record<string, unknown>[]>();
  for (const line of distributions.results) {
    const key = String(line.transaction_id), lines = linesByTransaction.get(key) || [];
    lines.push(line); linesByTransaction.set(key, lines);
  }
  const spend = new Map<string, number>();
  for (const transaction of transactions.results) {
    const lines = linesByTransaction.get(String(transaction.id)) || [];
    const principal = lines.length
      ? lines.filter((line) => String(line.task_id || "") === taskId).reduce((sum, line) => sum + Number(line.amount_minor || 0), 0)
      : String(transaction.task_id || "") === taskId ? Number(transaction.amount_minor || 0) : 0;
    const tax = String(transaction.task_id || "") === taskId ? Number(transaction.recharge_tax_minor || 0) : 0;
    const amount = principal + tax;
    if (amount <= 0) continue;
    const month = String(transaction.occurred_on).slice(0, 7);
    spend.set(month, (spend.get(month) || 0) + amount);
  }
  return spend;
}

async function taskFinanceFields(database: DomainDatabase, ownerId: string, taskId: string, body: Record<string, unknown>, existing?: Task, scheduledDate = existing?.scheduledDate || "", financeUnlocked = true) {
  const schemaReady=await taskFinanceSchemaReady(database);
  const spaceReady=await taskFinanceSpaceSchemaReady(database);
  if (body.financeSpaceId !== undefined && !financeUnlocked) throw new Error("Desbloquea Finanzas para cambiar el espacio de la previsión.");
  if (body.financeSpaceId !== undefined && !spaceReady) throw new Error("La asignación de previsiones requiere instalar el esquema de espacios financieros.");
  let financeSpaceId = existing?.financeSpaceId ?? null;
  if (body.financeSpaceId !== undefined) {
    financeSpaceId = body.financeSpaceId ? String(body.financeSpaceId) : null;
    if (financeSpaceId && !await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(financeSpaceId, ownerId).first()) {
      throw new DomainReferenceError("El espacio financiero no existe o está archivado");
    }
  }
  if (!schemaReady) {
    const requested=Object.keys(body).some((key)=>["estimatedExpenseMinor","expenseCategoryId","expenseConceptId","financeSpaceId"].includes(key));
    if(requested)throw new Error("La planificación financiera de tareas requiere instalar el esquema v18; no se guardó ningún cambio.");
    return {estimatedExpenseMinor:existing?.estimatedExpenseMinor??null,expenseCategoryId:existing?.expenseCategoryId??null,expenseConceptId:existing?.expenseConceptId??null,financeSpaceId,expenseAdjustmentPending:existing?.expenseAdjustmentPending??false,financialChanged:false,warning:undefined,schemaReady:false};
  }
  let estimatedExpenseMinor = plannedMinor(body.estimatedExpenseMinor, existing?.estimatedExpenseMinor ?? null);
  if (spaceReady && estimatedExpenseMinor !== null && !financeSpaceId) {
    if (body.financeSpaceId !== undefined) throw new Error("Selecciona un espacio para la previsión de esta tarea.");
    const preferences = await database.prepare("SELECT selected_space_id,default_space_id FROM finance_space_preferences WHERE owner_id=?").bind(ownerId).first<Record<string, unknown>>();
    const preferred = preferences?.selected_space_id || preferences?.default_space_id;
    if (!preferred || !await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(String(preferred), ownerId).first()) {
      throw new Error("Selecciona un espacio financiero antes de guardar una previsión de tarea.");
    }
    financeSpaceId = String(preferred);
  }
  if (!financeUnlocked) {
    // Estimates and dates remain ordinary planning fields. Validate only the
    // existing estimate/ledger invariant server-side; never return ledger values.
    let warning: string | undefined;
    let allocationCount = 0;
    const requestedEstimateChanged = !!existing && estimatedExpenseMinor !== existing.estimatedExpenseMinor;
    const scheduledDateChanged = !!existing && scheduleMonth(scheduledDate) !== scheduleMonth(existing.scheduledDate || "");
    if (existing && (requestedEstimateChanged || scheduledDateChanged)) {
      const allocations = await database.prepare("SELECT COUNT(*) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND task_id=?")
        .bind(ownerId, taskId).first<{ total: number }>();
      allocationCount = Number(allocations?.total || 0);
    }
    if (existing && requestedEstimateChanged) {
      const executed = await database.prepare("SELECT COALESCE(SUM(amount_minor+recharge_tax_minor),0) AS total FROM finance_transactions WHERE owner_id=? AND task_id=? AND type='expense' AND status='confirmed'")
        .bind(ownerId, taskId).first<{ total: number }>();
      const spentMinor = Number(executed?.total || 0);
      if (estimatedExpenseMinor !== null && estimatedExpenseMinor < spentMinor) {
        estimatedExpenseMinor = existing.estimatedExpenseMinor;
        warning = "No se cambió el estimado porque no es compatible con la ejecución registrada; los demás cambios ordinarios sí se guardaron.";
      }
      if (estimatedExpenseMinor === null) {
        const executedCount = await database.prepare("SELECT COUNT(*) AS total FROM finance_transactions WHERE owner_id=? AND task_id=? AND type='expense' AND status='confirmed'")
          .bind(ownerId, taskId).first<{ total: number }>();
        if (allocationCount > 0 || Number(executedCount?.total || 0) > 0)
          throw new Error("No se puede quitar el estimado mientras tenga movimientos o asignaciones vinculados.");
      }
    }
    const financialChanged = !!existing && (estimatedExpenseMinor !== existing.estimatedExpenseMinor || scheduledDateChanged || financeSpaceId !== (existing.financeSpaceId || null));
    const links = existing ? await taskBudgetPlanLinks(database, ownerId, taskId) : [];
    const expenseAdjustmentPending = existing ? (warning ? existing.expenseAdjustmentPending : taskBudgetAdjustmentPending({
      id: taskId, scheduledDate, estimatedExpenseMinor,
      expenseCategoryId: existing.expenseCategoryId, expenseConceptId: existing.expenseConceptId, financeSpaceId,
      expenseAdjustmentPending: existing.expenseAdjustmentPending,
    }, links, { deriveFromLinks: financialChanged, ...(financialChanged ? { spendByMonth: await taskBudgetSpendByMonth(database, ownerId, taskId) } : {}) })) : false;
    return {
      estimatedExpenseMinor,
      expenseCategoryId: existing?.expenseCategoryId ?? null,
      expenseConceptId: existing?.expenseConceptId ?? null,
      financeSpaceId,
      expenseAdjustmentPending,
      financialChanged,
      warning,
      schemaReady: true,
    };
  }
  const expenseCategoryId = body.expenseCategoryId === undefined ? existing?.expenseCategoryId ?? null : body.expenseCategoryId ? String(body.expenseCategoryId) : null;
  let expenseConceptId = body.expenseConceptId === undefined ? existing?.expenseConceptId ?? null : body.expenseConceptId ? String(body.expenseConceptId) : null;
  if (body.expenseCategoryId !== undefined && !expenseCategoryId && body.expenseConceptId === undefined) expenseConceptId = null;
  if (expenseConceptId && !expenseCategoryId) throw new Error("Selecciona una partida antes de elegir un concepto");
  const classificationChanged = expenseCategoryId !== (existing?.expenseCategoryId ?? null) || expenseConceptId !== (existing?.expenseConceptId ?? null);
  if (expenseCategoryId) {
    const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(expenseCategoryId, ownerId).first<Record<string, unknown>>();
    if (!category || String(category.kind) !== "expense") throw new Error("La partida prevista no existe o no es una partida de gasto");
  }
  if (expenseConceptId && classificationChanged) {
    const concept = await database.prepare("SELECT id FROM finance_concepts WHERE id=? AND owner_id=? AND active=1").bind(expenseConceptId, ownerId).first();
    const relation = await database.prepare("SELECT id FROM finance_concept_categories WHERE owner_id=? AND concept_id=? AND category_id=? AND active=1").bind(ownerId, expenseConceptId, expenseCategoryId).first();
    if (!concept || !relation) throw new Error("El concepto no está activo o no está habilitado para esta partida");
  }
  let warning: string | undefined;
  if (existing && estimatedExpenseMinor !== existing.estimatedExpenseMinor) {
    const executed = await database.prepare("SELECT COALESCE(SUM(amount_minor+recharge_tax_minor),0) AS total FROM finance_transactions WHERE owner_id=? AND task_id=? AND type='expense' AND status='confirmed'")
      .bind(ownerId, taskId).first<{ total: number }>();
    const spentMinor = Number(executed?.total || 0);
    if (estimatedExpenseMinor !== null && estimatedExpenseMinor < spentMinor) {
      estimatedExpenseMinor = existing.estimatedExpenseMinor;
      warning = "No se cambió el estimado: no puede quedar por debajo del gasto confirmado vinculado. Los demás cambios de la tarea sí se guardaron.";
    }
  }
  const financialChanged = estimatedExpenseMinor !== (existing?.estimatedExpenseMinor ?? null)
    || expenseCategoryId !== (existing?.expenseCategoryId ?? null)
    || expenseConceptId !== (existing?.expenseConceptId ?? null)
    || scheduleMonth(scheduledDate) !== scheduleMonth(existing?.scheduledDate || "")
    || financeSpaceId !== (existing?.financeSpaceId || null);
  const links = await database.prepare("SELECT COUNT(*) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND task_id=?").bind(ownerId, taskId).first<{ total: number }>();
  if (existing && estimatedExpenseMinor === null && existing.estimatedExpenseMinor !== null && (Number(links?.total || 0) > 0 || Number((await database.prepare("SELECT COUNT(*) AS total FROM finance_transactions WHERE owner_id=? AND task_id=? AND type='expense' AND status='confirmed'").bind(ownerId, taskId).first<{ total: number }>())?.total || 0) > 0)) {
    throw new Error("No se puede quitar el estimado mientras existan gastos o asignaciones presupuestarias vinculadas. Ajusta primero las relaciones desde la tarea.");
  }
  const linkedPlans = existing ? await taskBudgetPlanLinks(database, ownerId, taskId) : [];
  const expenseAdjustmentPending = existing ? taskBudgetAdjustmentPending({
    id: taskId, scheduledDate, estimatedExpenseMinor, expenseCategoryId, expenseConceptId, financeSpaceId,
    expenseAdjustmentPending: existing.expenseAdjustmentPending,
  }, linkedPlans, { deriveFromLinks: financialChanged, ...(financialChanged ? { spendByMonth: await taskBudgetSpendByMonth(database, ownerId, taskId) } : {}) }) : false;
  return { estimatedExpenseMinor, expenseCategoryId, expenseConceptId, financeSpaceId, expenseAdjustmentPending, financialChanged, warning, schemaReady:true };
}

async function taskBudgetHasUnspentRemainder(database: DomainDatabase, ownerId: string, taskId: string) {
  if (!(await taskFinanceSchemaReady(database))) return false;
  const [links, spendByMonth] = await Promise.all([taskBudgetPlanLinks(database, ownerId, taskId), taskBudgetSpendByMonth(database, ownerId, taskId)]);
  const assignedByMonth = new Map<string, number>();
  for (const link of links) if (link.amountMinor > 0) assignedByMonth.set(link.month, (assignedByMonth.get(link.month) || 0) + link.amountMinor);
  return [...assignedByMonth].some(([month, assigned]) => assigned > (spendByMonth.get(month) || 0));
}

async function importBackup(user: string, ownerId: string, value: unknown, validateOnly = false) {
  const data = value as Record<string, unknown> | null;
  if (!data || !Array.isArray(data.tasks)) throw new Error("El respaldo no tiene tareas válidas");
  const incoming = data.tasks as Record<string, unknown>[];
  const ids = incoming.map((task) => String(task.id || ""));
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) throw new Error("El respaldo tiene identificadores repetidos o vacíos");
  const byId = new Map(incoming.map((task) => [String(task.id), task]));
  for (const task of incoming) {
    const parentId = task.parentId ? String(task.parentId) : null;
    if (parentId && !byId.has(parentId)) throw new DomainReferenceError("El respaldo contiene una tarea madre inexistente");
    let current = parentId;
    const seen = new Set([String(task.id)]);
    while (current) {
      if (seen.has(current)) throw new Error("El respaldo contiene un ciclo de subtareas");
      seen.add(current);
      current = byId.get(current)?.parentId ? String(byId.get(current)?.parentId) : null;
    }
  }
  const database = db(), stamp = now(), financeReady = await taskFinanceSchemaReady(database), spaceReady = await taskFinanceSpaceSchemaReady(database);
  if (!financeReady && incoming.some((task) => task.estimatedExpenseMinor != null || task.expenseCategoryId || task.expenseConceptId || task.expenseAdjustmentPending === true || Number(task.expenseAdjustmentPending) === 1)) {
    throw new Error("Este respaldo contiene clasificación financiera de tareas que requiere el esquema v18; no se aplicó ningún cambio.");
  }
  if (!spaceReady && incoming.some((task) => task.financeSpaceId != null)) throw new Error("Este respaldo incluye espacios financieros en tareas y requiere el esquema actualizado; no se aplicó ningún cambio.");
  if (spaceReady) for (const task of incoming) if (task.financeSpaceId && !await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(String(task.financeSpaceId), ownerId).first()) throw new DomainReferenceError("El respaldo referencia un espacio financiero inexistente o archivado.");
  const statements: D1PreparedStatement[] = [
    database.prepare("DELETE FROM home_notes WHERE user_id=?").bind(user),
    database.prepare("DELETE FROM home_movements WHERE user_id=?").bind(user),
    database.prepare("DELETE FROM home_tasks WHERE user_id=?").bind(user),
    database.prepare("UPDATE home_workspaces SET budget_limit=?,sort_mode=?,updated_at=? WHERE user_id=?")
      .bind(n(data.budgetLimit), ["manual", "priority", "effort"].includes(String(data.sort)) ? String(data.sort) : "manual", stamp, user),
  ];
  for (let index = 0; index < incoming.length; index++) {
    const task = incoming[index], plan = scheduling(task), id = String(task.id);
    statements.push(database.prepare("INSERT INTO home_tasks (id,user_id,parent_id,title,description,priority,effort,owner,start_date,scheduled_date,due_date,created_at,updated_at,completed_at,done,archived,estimate,actual,tags,dependencies,risk,order_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, user, task.parentId ? String(task.parentId) : null, String(task.title || "Sin título"), String(task.description || ""), priorities.has(String(task.priority)) ? String(task.priority) : "P", efforts.has(String(task.effort)) ? String(task.effort) : "media", String(task.owner || ""), plan.startDate, plan.scheduledDate, plan.dueDate, task.createdAt ? String(task.createdAt) : null, task.updatedAt ? String(task.updatedAt) : stamp, task.completedAt ? String(task.completedAt) : null, task.done ? 1 : 0, task.archived ? 1 : 0, n(task.estimate), n(task.actual), JSON.stringify(arr(task.tags)), JSON.stringify(arr(task.dependencies)), String(task.risk || ""), Number.isFinite(Number(task.order)) ? Number(task.order) : index));
    if (financeReady) statements.push(database.prepare("UPDATE home_tasks SET estimated_expense_minor=?,expense_category_id=?,expense_concept_id=?,expense_adjustment_pending=? WHERE id=? AND user_id=?")
      .bind(plannedMinor(task.estimatedExpenseMinor, null), task.expenseCategoryId || null, task.expenseConceptId || null, task.expenseAdjustmentPending === true || Number(task.expenseAdjustmentPending) === 1 ? 1 : 0, id, user));
    if (spaceReady) statements.push(database.prepare("UPDATE home_tasks SET finance_space_id=? WHERE id=? AND user_id=?").bind(task.financeSpaceId || null, id, user));
  }
  for (const note of (Array.isArray(data.notes) ? data.notes : []) as Record<string, unknown>[]) {
    if (byId.has(String(note.taskId))) statements.push(database.prepare("INSERT INTO home_notes (id,user_id,task_id,text,author,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(String(note.id || uid()), user, String(note.taskId), String(note.text || ""), String(note.author || ""), String(note.createdAt || stamp), String(note.updatedAt || note.createdAt || stamp)));
  }
  for (const movement of (Array.isArray(data.movements) ? data.movements : []) as Record<string, unknown>[]) {
    if (byId.has(String(movement.taskId))) statements.push(database.prepare("INSERT INTO home_movements (id,user_id,task_id,amount,description,date,created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(String(movement.id || uid()), user, String(movement.taskId), n(movement.amount) || 0, String(movement.description || ""), String(movement.date || stamp.slice(0, 10)), String(movement.createdAt || stamp)));
  }
  if (!validateOnly) await database.batch(statements);
  return {};
}

export async function action(requestUser: string, author: string, body: Record<string, unknown>, options: { financeUnlocked?: boolean } = {}) {
  if (!requestUser) throw new Error("Acceso no autorizado");
  const financeUnlocked = options.financeUnlocked !== false;
  const type=String(body.action||""); const database=db(); await ensureSeed(); const user=domainHomeScope();
  if (type === "createTask") {
    const title = String(body.title || "").trim();
    if (!title) throw new Error("El título es obligatorio");
    const tasks = await ownedTasks(user);
    const parentId = body.parentId ? String(body.parentId) : null;
    if (parentId && !tasks.some((task) => task.id === parentId)) throw new DomainReferenceError("La tarea madre no existe");
    const plan = scheduling(body);
    const parent = tasks.find((task) => task.id === parentId);
    const ctx = context(body, undefined, parent);
    await validateTaskContext(user, ctx);
    const stamp = now(), id = uid(), siblings = children(tasks, parentId);
    validateDependencies(tasks, id, arr(body.dependencies));
    assertTaskDateRelations({ id, parentId, title, startDate: plan.startDate, scheduledDate: plan.scheduledDate, dueDate: plan.dueDate, completedAt: null, done: false }, dateNodes(tasks));
    const financial = await taskFinanceFields(database, requestUser, id, body, undefined, plan.scheduledDate, financeUnlocked);
    const financeSpaceReady = await taskFinanceSpaceSchemaReady(database);
    const insert = financial.schemaReady
      ? database.prepare("INSERT INTO home_tasks (id,user_id,parent_id,title,description,priority,effort,owner,area_id,project_id,start_date,scheduled_date,scheduled_start_time,scheduled_end_time,due_date,created_at,updated_at,completed_at,done,archived,estimate,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,actual,tags,dependencies,risk,order_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(id,user,parentId,title,String(body.description||""),priorities.has(String(body.priority))?String(body.priority):"P",efforts.has(String(body.effort))?String(body.effort):"media",String(body.owner||""),ctx.areaId,ctx.projectId,plan.startDate,plan.scheduledDate,ctx.scheduledStartTime,ctx.scheduledEndTime,plan.dueDate,stamp,stamp,null,0,0,n(body.estimate),financial.estimatedExpenseMinor,financial.expenseCategoryId,financial.expenseConceptId,0,null,JSON.stringify(arr(body.tags)),JSON.stringify(arr(body.dependencies)),String(body.risk||""),Math.max(-1,...siblings.map((task)=>task.order))+1)
      : database.prepare("INSERT INTO home_tasks (id,user_id,parent_id,title,description,priority,effort,owner,area_id,project_id,start_date,scheduled_date,scheduled_start_time,scheduled_end_time,due_date,created_at,updated_at,completed_at,done,archived,estimate,actual,tags,dependencies,risk,order_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(id,user,parentId,title,String(body.description||""),priorities.has(String(body.priority))?String(body.priority):"P",efforts.has(String(body.effort))?String(body.effort):"media",String(body.owner||""),ctx.areaId,ctx.projectId,plan.startDate,plan.scheduledDate,ctx.scheduledStartTime,ctx.scheduledEndTime,plan.dueDate,stamp,stamp,null,0,0,n(body.estimate),null,JSON.stringify(arr(body.tags)),JSON.stringify(arr(body.dependencies)),String(body.risk||""),Math.max(-1,...siblings.map((task)=>task.order))+1);
    await database.batch([insert, ...(financeSpaceReady && financeUnlocked ? [database.prepare("UPDATE home_tasks SET finance_space_id=? WHERE id=? AND user_id=?").bind(financial.financeSpaceId || null,id,user)] : []), database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),requestUser,"task",id,"created",JSON.stringify({parentId,areaId:ctx.areaId,projectId:ctx.projectId,estimatedExpenseMinor:financial.estimatedExpenseMinor,expenseCategoryId:financial.expenseCategoryId,expenseConceptId:financial.expenseConceptId,financeSpaceId:financial.financeSpaceId||null}),stamp), database.prepare("UPDATE home_workspaces SET updated_at=? WHERE user_id=?").bind(stamp,user)]);
    if (parentId) { const parentTask=tasks.find((task)=>task.id===parentId)!; if(parentTask.done) await database.prepare("UPDATE home_tasks SET done=0,completed_at=NULL,updated_at=? WHERE id=? AND user_id=?").bind(stamp,parentTask.id,user).run(); parentTask.done=false; await cascadeAncestors(user,tasks,parentTask.parentId); }
    return { id };
  }
  if(type === "archiveTask") {
    const id=String(body.id||""), archived=Boolean(body.archived), tasks=await ownedTasks(user), task=tasks.find(t=>t.id===id);
    if(!task) throw new DomainReferenceError("Tarea no encontrada");
    const financeReady=await taskFinanceSchemaReady(database);
    const hasRemainder=financeUnlocked && archived && await taskBudgetHasUnspentRemainder(database,requestUser,id);
    const reviewPending=task.expenseAdjustmentPending||hasRemainder;
    const stamp=now();
    const update=financeReady
      ? financeUnlocked
        ? database.prepare("UPDATE home_tasks SET archived=?,expense_adjustment_pending=?,updated_at=? WHERE id=? AND user_id=?").bind(archived?1:0,reviewPending?1:0,stamp,id,user)
        : database.prepare("UPDATE home_tasks SET archived=?,updated_at=? WHERE id=? AND user_id=?").bind(archived?1:0,stamp,id,user)
      : database.prepare("UPDATE home_tasks SET archived=?,updated_at=? WHERE id=? AND user_id=?").bind(archived?1:0,stamp,id,user);
    const auditMetadata = financeUnlocked ? {budgetRemainderReviewPending:archived&&reviewPending,assignmentsPreserved:true} : {assignmentsPreserved:true};
    await database.batch([update,database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),requestUser,"task",id,archived?"archived":"unarchived",JSON.stringify(auditMetadata),stamp)]);
    task.archived=archived; task.expenseAdjustmentPending=reviewPending;
    await touch(user);
    return financeUnlocked&&archived&&reviewPending?{warning:"La tarea se archivó y sus asignaciones se conservaron para revisar el remanente desde Finanzas > Presupuesto."}:{};
  }
  if (type === "duplicateTask") {
    const source = String(body.id || ""), tasks = await ownedTasks(user), task = tasks.find((item) => item.id === source);
    if (!task) throw new DomainReferenceError("Tarea no encontrada");
    const stamp = now(), siblings = children(tasks, task.parentId), copyId = uid(), financeReady=await taskFinanceSchemaReady(database);
    const insert=financeReady
      ? database.prepare("INSERT INTO home_tasks (id,user_id,parent_id,title,description,priority,effort,owner,area_id,project_id,start_date,scheduled_date,scheduled_start_time,scheduled_end_time,due_date,created_at,updated_at,completed_at,done,archived,estimate,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,actual,tags,dependencies,risk,order_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(copyId,user,task.parentId,`${task.title} (copia)`,task.description,task.priority,task.effort,task.owner,task.areaId,task.projectId,task.startDate,task.scheduledDate,task.scheduledStartTime,task.scheduledEndTime,task.dueDate,stamp,stamp,null,0,0,task.estimate,null,null,null,0,null,JSON.stringify(task.tags),JSON.stringify(task.dependencies),task.risk,Math.max(-1,...siblings.map((item)=>item.order))+1)
      : database.prepare("INSERT INTO home_tasks (id,user_id,parent_id,title,description,priority,effort,owner,area_id,project_id,start_date,scheduled_date,scheduled_start_time,scheduled_end_time,due_date,created_at,updated_at,completed_at,done,archived,estimate,actual,tags,dependencies,risk,order_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(copyId,user,task.parentId,`${task.title} (copia)`,task.description,task.priority,task.effort,task.owner,task.areaId,task.projectId,task.startDate,task.scheduledDate,task.scheduledStartTime,task.scheduledEndTime,task.dueDate,stamp,stamp,null,0,0,task.estimate,null,JSON.stringify(task.tags),JSON.stringify(task.dependencies),task.risk,Math.max(-1,...siblings.map((item)=>item.order))+1);
    await database.batch([
      insert,
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),requestUser,"task",copyId,"duplicated",JSON.stringify({sourceId:source,financialPlanCopied:false}),stamp),
      database.prepare("UPDATE home_workspaces SET updated_at=? WHERE user_id=?").bind(stamp,user),
    ]);
    return {};
  }
  if (type === "updateTask") {
    const id=String(body.id||""), tasks=await ownedTasks(user), task=tasks.find((item)=>item.id===id);
    if(!task) throw new DomainReferenceError("Tarea no encontrada");
    const parentId=body.parentId===undefined?task.parentId:(body.parentId?String(body.parentId):null);
    if(parentId===id||(parentId&&descendants(tasks,id).includes(parentId))) throw new Error("Una tarea no puede depender de sí misma ni de un descendiente");
    if(parentId&&!tasks.some((item)=>item.id===parentId)) throw new DomainReferenceError("La tarea madre no existe");
    const plan=scheduling(body,task), targetParent=tasks.find((item)=>item.id===parentId), ctx=context(body,task,targetParent);
    await validateTaskContext(user, ctx);
    if(body.scheduledDate!==undefined&&parentId===task.parentId&&body.areaId===undefined&&body.projectId===undefined){ctx.areaId=task.areaId;ctx.projectId=task.projectId;}
    if(body.scheduledDate!==undefined&&plan.scheduledDate&&plan.scheduledDate!==task.scheduledDate){for(const dependencyId of task.dependencies){const dependency=tasks.find((item)=>item.id===dependencyId);if(dependency&&!dependency.done&&dependency.scheduledDate&&dependency.scheduledDate>plan.scheduledDate)throw new Error(`La fecha debe ser igual o posterior a la dependencia «${dependency.title}» (${dependency.scheduledDate})`);}}
    const stamp=now(), title=body.title===undefined?task.title:String(body.title).trim();
    if(!title) throw new Error("El título es obligatorio");
    validateDependencies(tasks,id,body.dependencies===undefined?task.dependencies:arr(body.dependencies));
    assertTaskDateRelations({...task,parentId,title,startDate:plan.startDate,scheduledDate:plan.scheduledDate,dueDate:plan.dueDate},dateNodes(tasks));
    const financial=await taskFinanceFields(database,requestUser,id,body,task,plan.scheduledDate,financeUnlocked);
    const financeSpaceReady=await taskFinanceSpaceSchemaReady(database);
    const update=financial.schemaReady && financeUnlocked
      ? database.prepare("UPDATE home_tasks SET parent_id=?,title=?,description=?,priority=?,effort=?,owner=?,area_id=?,project_id=?,start_date=?,scheduled_date=?,scheduled_start_time=?,scheduled_end_time=?,due_date=?,estimate=?,estimated_expense_minor=?,expense_category_id=?,expense_concept_id=?,expense_adjustment_pending=?,tags=?,dependencies=?,risk=?,updated_at=? WHERE id=? AND user_id=?")
        .bind(parentId,title,body.description===undefined?task.description:String(body.description),priorities.has(String(body.priority))?String(body.priority):task.priority,efforts.has(String(body.effort))?String(body.effort):task.effort,body.owner===undefined?task.owner:String(body.owner),ctx.areaId,ctx.projectId,plan.startDate,plan.scheduledDate,ctx.scheduledStartTime,ctx.scheduledEndTime,plan.dueDate,body.estimate===undefined?task.estimate:n(body.estimate),financial.estimatedExpenseMinor,financial.expenseCategoryId,financial.expenseConceptId,financial.expenseAdjustmentPending?1:0,JSON.stringify(body.tags===undefined?task.tags:arr(body.tags)),JSON.stringify(body.dependencies===undefined?task.dependencies:arr(body.dependencies)),body.risk===undefined?task.risk:String(body.risk),stamp,id,user)
      : financial.schemaReady
        ? database.prepare("UPDATE home_tasks SET parent_id=?,title=?,description=?,priority=?,effort=?,owner=?,area_id=?,project_id=?,start_date=?,scheduled_date=?,scheduled_start_time=?,scheduled_end_time=?,due_date=?,estimate=?,estimated_expense_minor=?,expense_adjustment_pending=?,tags=?,dependencies=?,risk=?,updated_at=? WHERE id=? AND user_id=?")
          .bind(parentId,title,body.description===undefined?task.description:String(body.description),priorities.has(String(body.priority))?String(body.priority):task.priority,efforts.has(String(body.effort))?String(body.effort):task.effort,body.owner===undefined?task.owner:String(body.owner),ctx.areaId,ctx.projectId,plan.startDate,plan.scheduledDate,ctx.scheduledStartTime,ctx.scheduledEndTime,plan.dueDate,body.estimate===undefined?task.estimate:n(body.estimate),financial.estimatedExpenseMinor,financial.expenseAdjustmentPending?1:0,JSON.stringify(body.tags===undefined?task.tags:arr(body.tags)),JSON.stringify(body.dependencies===undefined?task.dependencies:arr(body.dependencies)),body.risk===undefined?task.risk:String(body.risk),stamp,id,user)
        : database.prepare("UPDATE home_tasks SET parent_id=?,title=?,description=?,priority=?,effort=?,owner=?,area_id=?,project_id=?,start_date=?,scheduled_date=?,scheduled_start_time=?,scheduled_end_time=?,due_date=?,estimate=?,tags=?,dependencies=?,risk=?,updated_at=? WHERE id=? AND user_id=?")
        .bind(parentId,title,body.description===undefined?task.description:String(body.description),priorities.has(String(body.priority))?String(body.priority):task.priority,efforts.has(String(body.effort))?String(body.effort):task.effort,body.owner===undefined?task.owner:String(body.owner),ctx.areaId,ctx.projectId,plan.startDate,plan.scheduledDate,ctx.scheduledStartTime,ctx.scheduledEndTime,plan.dueDate,body.estimate===undefined?task.estimate:n(body.estimate),JSON.stringify(body.tags===undefined?task.tags:arr(body.tags)),JSON.stringify(body.dependencies===undefined?task.dependencies:arr(body.dependencies)),body.risk===undefined?task.risk:String(body.risk),stamp,id,user);
    const auditMetadata=financeUnlocked
      ? {fields:Object.keys(body).filter((key)=>key!=="action"&&key!=="id").sort(),estimatedExpenseMinorBefore:task.estimatedExpenseMinor,estimatedExpenseMinorAfter:financial.estimatedExpenseMinor,expenseCategoryIdBefore:task.expenseCategoryId,expenseCategoryIdAfter:financial.expenseCategoryId,expenseConceptIdBefore:task.expenseConceptId,expenseConceptIdAfter:financial.expenseConceptId,financeSpaceIdBefore:task.financeSpaceId||null,financeSpaceIdAfter:financial.financeSpaceId||null,expenseAdjustmentPending:financial.expenseAdjustmentPending}
      : {fields:Object.keys(body).filter((key)=>key!=="action"&&key!=="id").sort(),estimateUpdated:body.estimatedExpenseMinor!==undefined};
    await database.batch([update,...(financeSpaceReady&&financeUnlocked?[database.prepare("UPDATE home_tasks SET finance_space_id=? WHERE id=? AND user_id=?").bind(financial.financeSpaceId||null,id,user)]:[]),database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),requestUser,"task",id,"updated",JSON.stringify(auditMetadata),stamp),database.prepare("UPDATE home_workspaces SET updated_at=? WHERE user_id=?").bind(stamp,user)]);
    const oldParentId=task.parentId; task.parentId=parentId; if(parentId!==oldParentId){await cascadeAncestors(user,tasks,oldParentId);await cascadeAncestors(user,tasks,parentId);}
    return financial.warning ? { warning: financial.warning } : {};
  }
  if(type === "setDone") {
    const id=String(body.id||""), done=Boolean(body.done), tasks=await ownedTasks(user), task=tasks.find(t=>t.id===id);
    if(!task) throw new DomainReferenceError("Tarea no encontrada");
    if(done && children(tasks,id).some(x=>!x.done)) throw new Error("Primero completa todas las subtareas directas");
    const parent=task.parentId?tasks.find(item=>item.id===task.parentId):undefined;
    const parentWillComplete=done && !!parent && children(tasks,parent.id).every(item=>item.id===id || item.done);
    if(parentWillComplete && typeof body.keepParentPending!=="boolean") throw new Error("Indica explícitamente si la tarea madre debe seguir pendiente");
    const supplied=String(body.completedAt||""),todayDate=dateInTimeZone(new Date(now()),"America/Santo_Domingo");
    if(done && supplied && supplied>todayDate) throw new Error("La fecha de completado no puede ser futura");
    if(done && supplied && task.createdAt && supplied<dateInTimeZone(new Date(task.createdAt),"America/Santo_Domingo")) throw new Error("La tarea no puede completarse antes de su fecha de creación");
    const latestChildDate=latestChildCompletionDate(id,dateNodes(tasks));
    if(done && supplied && latestChildDate && supplied<latestChildDate) throw new Error(`La tarea madre no puede finalizarse antes de la última subtarea completada (${latestChildDate})`);
    const completedStamp=done&&supplied?`${supplied}T12:00:00.000Z`:now(),stamp=now(),financeReady=await taskFinanceSchemaReady(database);
    const reviewPending=task.expenseAdjustmentPending||(financeUnlocked&&done&&await taskBudgetHasUnspentRemainder(database,requestUser,id));
    const update=financeReady
      ? financeUnlocked
        ? database.prepare("UPDATE home_tasks SET done=?,completed_at=?,expense_adjustment_pending=?,updated_at=? WHERE id=? AND user_id=?").bind(done?1:0,done?completedStamp:null,reviewPending?1:0,stamp,id,user)
        : database.prepare("UPDATE home_tasks SET done=?,completed_at=?,updated_at=? WHERE id=? AND user_id=?").bind(done?1:0,done?completedStamp:null,stamp,id,user)
      : database.prepare("UPDATE home_tasks SET done=?,completed_at=?,updated_at=? WHERE id=? AND user_id=?").bind(done?1:0,done?completedStamp:null,stamp,id,user);
    const keepParentPending=done && body.keepParentPending===true && !!task.parentId;
    const auditMetadata=financeUnlocked
      ? {completedAt:done?completedStamp.slice(0,10):null,keepParentPending,budgetRemainderReviewPending:done&&reviewPending,assignmentsPreserved:true}
      : {completedAt:done?completedStamp.slice(0,10):null,keepParentPending,assignmentsPreserved:true};
    await database.batch([update,database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),requestUser,"task",id,done?"completed":"reopened",JSON.stringify(auditMetadata),stamp)]);
    task.done=done; task.completedAt=done?completedStamp:null; task.expenseAdjustmentPending=reviewPending;
    if(!done || keepParentPending){ const ids=ancestors(tasks,id); for(const ancestor of ids){const item=tasks.find(t=>t.id===ancestor)!;item.done=false;item.completedAt=null;} if(ids.length) await database.batch(ids.map(ancestor=>database.prepare("UPDATE home_tasks SET done=0,completed_at=NULL,updated_at=? WHERE id=? AND user_id=?").bind(stamp,ancestor,user))); }
    if(done && !keepParentPending) await cascadeAncestors(user,tasks,task.parentId,completedStamp);
    await touch(user);
    return financeUnlocked&&done&&reviewPending?{warning:"La tarea quedó completa y se conservaron asignaciones con remanente para revisión."}:{};
  }
  if(type === "deleteTask") { const id=String(body.id||""), tasks=await ownedTasks(user), task=tasks.find(t=>t.id===id); if(!task) throw new DomainReferenceError("Tarea no encontrada"); const ids=[id,...descendants(tasks,id)], idsJson=JSON.stringify(ids), taskIds="SELECT value FROM json_each(?)"; const [transactions,allocations]=await Promise.all([database.prepare(`SELECT COUNT(*) AS total FROM finance_transactions WHERE task_id IN (${taskIds})`).bind(idsJson).first<{total:number}>(),database.prepare(`SELECT COUNT(*) AS total FROM finance_task_budget_allocations WHERE task_id IN (${taskIds})`).bind(idsJson).first<{total:number}>()]); if(Number(transactions?.total||0)>0||Number(allocations?.total||0)>0)throw new Error("No se puede eliminar una tarea con gastos o asignaciones presupuestarias vinculadas. Archívala para conservar sus relaciones financieras."); await database.batch([database.prepare(`DELETE FROM home_notes WHERE user_id=? AND task_id IN (${taskIds})`).bind(user,idsJson),database.prepare(`DELETE FROM home_movements WHERE user_id=? AND task_id IN (${taskIds})`).bind(user,idsJson),database.prepare(`DELETE FROM home_tasks WHERE user_id=? AND id IN (${taskIds})`).bind(user,idsJson)]); await auditDomain(requestUser,"task",id,"deleted",{deletedTasks:ids.length}); await cascadeAncestors(user,tasks.filter(t=>!ids.includes(t.id)),task.parentId); await touch(user); return {}; }
  if(type === "reorder") { const ordered=arr(body.ids); const tasks=await ownedTasks(user); if(!ordered.length || new Set(ordered).size!==ordered.length || ordered.some(id=>!tasks.some(t=>t.id===id))) throw new Error("Orden inválido"); await database.batch([...ordered.map((id,i)=>database.prepare("UPDATE home_tasks SET order_index=?,updated_at=? WHERE id=? AND user_id=?").bind(i,now(),id,user)),database.prepare("UPDATE home_workspaces SET sort_mode='manual',updated_at=? WHERE user_id=?").bind(now(),user)]); for(let i=0;i<ordered.length;i++) await auditDomain(requestUser,"task",ordered[i],"reordered",{position:i}); return {}; }
  if(type === "workspace") {
    const nextSort = ["manual", "priority", "effort"].includes(String(body.sort)) ? String(body.sort) : null;
    if (Object.prototype.hasOwnProperty.call(body, "budgetLimit") || nextSort) {
      const current = await database.prepare("SELECT budget_limit,sort_mode FROM home_workspaces WHERE user_id=?").bind(user).first<Record<string, unknown>>();
      const budget = Object.prototype.hasOwnProperty.call(body, "budgetLimit") ? n(body.budgetLimit) : n(current?.budget_limit);
      await database.prepare("UPDATE home_workspaces SET budget_limit=?,sort_mode=?,updated_at=? WHERE user_id=?").bind(budget, nextSort || String(current?.sort_mode || "manual"), now(), user).run();
    }
    if (Object.prototype.hasOwnProperty.call(body, "taskOrganization")) {
      const columns = await database.prepare("PRAGMA table_info(home_user_preferences)").all<Record<string, unknown>>().catch(() => ({ results: [] }));
      if (!columns.results.some((row) => String(row.name) === "task_organization_json")) throw new Error("La configuración de organización requiere la actualización de esquema 0032; no se guardó ningún cambio.");
      const encoded = JSON.stringify(normalizeTaskOrganizationConfig(body.taskOrganization as TaskOrganizationConfig));
      if (encoded.length > 128_000) throw new Error("La configuración supera el tamaño permitido.");
      await database.prepare("INSERT INTO home_user_preferences (user_id,task_organization_json,updated_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET task_organization_json=excluded.task_organization_json,updated_at=excluded.updated_at").bind(requestUser, encoded, now()).run();
    }
    return {};
  }
  if(type === "addNote") { const taskId=String(body.taskId||""), text=String(body.text||"").trim(); if(!text) throw new Error("La nota está vacía"); const tasks=await ownedTasks(user); if(!tasks.some(t=>t.id===taskId)) throw new DomainReferenceError("Tarea no encontrada"); const stamp=now(),noteId=uid(); await database.prepare("INSERT INTO home_notes (id,user_id,task_id,text,author,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(noteId,user,taskId,text,author,stamp,stamp).run(); await auditDomain(requestUser,"note",noteId,"created",{taskId}); await touch(user); return {}; }
  if(type === "editNote" || type === "deleteNote") { const id=String(body.id||""); const existing=await database.prepare("SELECT id FROM home_notes WHERE id=? AND user_id=?").bind(id,user).first(); if(!existing) throw new DomainReferenceError("Nota no encontrada"); if(type==="editNote"){const text=String(body.text||"").trim();if(!text)throw new Error("La nota está vacía");await database.prepare("UPDATE home_notes SET text=?,updated_at=? WHERE id=? AND user_id=?").bind(text,now(),id,user).run();}else await database.prepare("DELETE FROM home_notes WHERE id=? AND user_id=?").bind(id,user).run(); await auditDomain(requestUser,"note",id,type==="editNote"?"updated":"deleted"); await touch(user); return {}; }
  if(type === "addMovement") { const taskId=String(body.taskId||""), amount=n(body.amount); if(amount===null) throw new Error("El importe debe ser válido"); const tasks=await ownedTasks(user); if(!tasks.some(t=>t.id===taskId)) throw new DomainReferenceError("Tarea no encontrada"); const stamp=now(),movementId=uid(),movementDate=String(body.date||stamp.slice(0,10)); await database.prepare("INSERT INTO home_movements (id,user_id,task_id,amount,description,date,created_at) VALUES (?,?,?,?,?,?,?)").bind(movementId,user,taskId,amount,String(body.description||""),movementDate,stamp).run(); await auditDomain(requestUser,"movement",movementId,"created",{taskId,amount,date:movementDate}); await touch(user); return {}; }
  if(type === "deleteMovement") { const id=String(body.id||""); const existing=await database.prepare("SELECT id FROM home_movements WHERE id=? AND user_id=?").bind(id,user).first(); await database.prepare("DELETE FROM home_movements WHERE id=? AND user_id=?").bind(id,user).run(); if(existing) await auditDomain(requestUser,"movement",id,"deleted"); await touch(user); return {}; }
  if (type === "importBackup" || type === "validateBackup") return importBackup(user, requestUser, body.data, type === "validateBackup");
  throw new Error("Acción no reconocida");
}
