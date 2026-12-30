import { economicRecordSpace, financeScopeContext, transactionEconomicSpace } from "../finance-space-attribution.ts";
import { isCalendarDate } from "./validation.ts";
import { readFundFlowAccounting, readFundFlowHistory } from "./fund-flow-read.ts";
import { fundFlowAccounting as calculateFundFlows, type FundFlow, type FundFlowLink, type FundLedgerTransaction } from "../finance-funds-in-transit.ts";
import { domainDatabase, domainNow, isProposalDomainExecution, type DomainDatabase } from "./context.ts";
import { DomainReferenceError, DomainValidationError } from "./errors.ts";
import { shoppingAction, shoppingStateFor } from "./shopping-service.ts";
import { assertRestorableLogicalBackupReferences } from "../backup/logical.ts";
import { effectiveTransactionDistributions, inspectTransactionDistribution, validateExpenseDistribution, type TransactionDistributionLine } from "./transaction-distribution.ts";
import { domainHomeScope } from "./context.ts";
import { calculateSafetyBuffer } from "../finance-safety-buffer.ts";
import { readBudgetCoverageScope, readPaymentCoverageSnapshot, paymentCoverageSnapshot } from "../budget-coverage.ts";
import { deriveTaskFinancialSummary, taskBudgetAdjustmentPending } from "../task-financial-planning.ts";
import { taskBudgetPlanLinks, taskBudgetSpendByMonth } from "./home-service.ts";
import {
  calculateAccountBalance,
  calculateCommitments,
  calculateIncomeBudgetRows,
  calculateRateMinor,
  consumeReservation,
  dateInTimeZone,
  normalizeBankName,
  nextRecurringDate,
  transferFeeFromTerms,
  transferFeeTermsFor,
  type BudgetExpenseCommitment,
} from "../finance-math.ts";

const now = domainNow;
const today = () => dateInTimeZone(new Date(now()), "America/Santo_Domingo");
const uid = () => crypto.randomUUID();
async function deterministicTaskBudgetId(ownerId: string, taskId: string, month: string, categoryId: string, conceptId: string, spaceId?: string | null) {
  const key = [ownerId, taskId, month, categoryId, conceptId, ...(spaceId ? [spaceId] : [])].join("\u0000");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `task-budget-${hex.slice(0, 40)}`;
}
const db = domainDatabase;
const shiftMonth = (value: string, delta: number) => {
  const [year, month] = value.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
};
const paymentMode = (value: unknown) => String(value) === "variable" ? "variable" : "fixed";

function text(value: unknown, label: string, required = false) {
  const result = String(value ?? "").trim();
  if (required && !result) throw new Error(`${label} es obligatorio`);
  return result;
}

function date(value: unknown, label: string, required = false) {
  const result = text(value, label, required);
  if (!result) return "";
  if (!isCalendarDate(result)) {
    throw new Error(`${label} no es válida`);
  }
  return result;
}

function time(value: unknown, label: string) {
  const result = text(value, label);
  if (result && !/^([01]\d|2[0-3]):[0-5]\d$/.test(result)) throw new Error(`${label} no es válida`);
  return result;
}

function minor(value: unknown, label: string, allowZero = true) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0 || (!allowZero && result === 0)) {
    throw new Error(`${label} debe ser un importe válido`);
  }
  return result;
}

async function tableHasColumn(database: DomainDatabase, table: "finance_transactions" | "finance_settings" | "mcp_stage_finance_transactions" | "mcp_stage_finance_settings" | "finance_accounts" | "finance_obligations", column: "recharge_tax_minor" | "recharge_tax_rate_bps" | "safety_buffer_minor" | "bank_id" | "concept_id" | "budget_coverage_scope" | "obligation_coverage_snapshot") {
  const result = await database.prepare(`PRAGMA table_info(${table})`).all<Row>();
  return result.results.some((item) => String(item.name) === column);
}

const obligationConceptSchemaCache = new WeakMap<DomainDatabase, Promise<boolean>>();
function financeObligationConceptSchemaReady(database = db()) {
  const cached = obligationConceptSchemaCache.get(database);
  if (cached) return cached;
  // A staged database rewrites the base-table PRAGMA to its proposal-owned
  // partition. Querying mcp_stage_* directly would escape that boundary.
  const check = Promise.all([
    tableHasColumn(database, "finance_obligations", "concept_id"),
    tableHasColumn(database, "finance_obligations", "budget_coverage_scope"),
    tableHasColumn(database, "finance_transactions", "obligation_coverage_snapshot"),
  ]).then(([conceptReady, scopeReady, snapshotReady]) => {
    const ready = conceptReady && scopeReady && snapshotReady;
    // A v32 Site can install v33 without restarting the Worker. Do not cache a
    // negative schema check across that additive installation.
    if (!ready) obligationConceptSchemaCache.delete(database);
    return ready;
  });
  obligationConceptSchemaCache.set(database, check);
  return check;
}

function obligationBudgetCoverageScope(value: unknown, kind: string, conceptId: string | null) {
  if (kind !== "expense") {
    if (value === "general" || value === "additional") throw new DomainValidationError("obligation_coverage_scope_invalid", "La cobertura presupuestaria solo se aplica a obligaciones de gasto.");
    return null;
  }
  if (value !== undefined && value !== null && value !== "general" && value !== "additional") {
    throw new DomainValidationError("obligation_coverage_scope_invalid", "El alcance debe ser general, adicional o quedar por clasificar.");
  }
  if (conceptId && value === "general") {
    throw new DomainValidationError("obligation_coverage_scope_conflict", "Una obligación con concepto específico no puede usar cobertura general.");
  }
  return readBudgetCoverageScope(value);
}

async function rechargeSchemaReady(database: DomainDatabase) {
  const [transactionTax, settingRate, stageTransactionTax, stageSettingRate] = await Promise.all([
    tableHasColumn(database, "finance_transactions", "recharge_tax_minor"),
    tableHasColumn(database, "finance_settings", "recharge_tax_rate_bps"),
    tableHasColumn(database, "mcp_stage_finance_transactions", "recharge_tax_minor"),
    tableHasColumn(database, "mcp_stage_finance_settings", "recharge_tax_rate_bps"),
  ]);
  return transactionTax && settingRate && stageTransactionTax && stageSettingRate;
}

function rateBps(value: unknown, label: string) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error(`${label} debe ser un porcentaje válido`);
  return result;
}

function boolean(value: unknown) {
  return value === true || value === 1 || value === "1";
}

function nullableBoolean(value: unknown, label: string) {
  if (value === null || value === undefined) return null;
  if (value === true || value === 1 || value === "1") return true;
  if (value === false || value === 0 || value === "0") return false;
  throw new Error(`${label} debe ser confiable, incierto o quedar por clasificar`);
}

function transferProfiles(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {} as Record<string, { achRateBps: number; lbtrSurchargeMinor: number }>;
  const result: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }> = {};
  for (const [name, profile] of Object.entries(value as Record<string, unknown>)) {
    const cleanName = text(name, "El banco");
    if (!cleanName || !profile || typeof profile !== "object" || Array.isArray(profile)) continue;
    const row = profile as Record<string, unknown>;
    result[cleanName] = {
      achRateBps: rateBps(row.achRateBps ?? 0, "El porcentaje ACH"),
      lbtrSurchargeMinor: minor(row.lbtrSurchargeMinor ?? 0, "El cargo adicional LBTR"),
    };
  }
  return result;
}

function settingsTransferFees(row: Row | null | undefined) {
  let profiles: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }> = {};
  try { profiles = transferProfiles(JSON.parse(String(row?.transfer_bank_fees_json || "{}"))); } catch { profiles = {}; }
  return {
    transferSameBankRateBps: Number(row?.transfer_same_bank_rate_bps || 0),
    transferAchRateBps: Number(row?.transfer_ach_rate_bps || 0),
    transferLbtrSurchargeMinor: Number(row?.transfer_lbtr_surcharge_minor || 0),
    transferBankFees: profiles,
  };
}

type BankTransferProfile = { sameBankRateBps?: number; default?: { achRateBps: number; lbtrSurchargeMinor: number }; destinations?: Record<string, { achRateBps: number; lbtrSurchargeMinor: number }> };
function transferOverrides(row: Row): BankTransferProfile {
  try {
    const parsed = JSON.parse(String(row.transfer_fees_json || "{}"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as BankTransferProfile;
  } catch { return {}; }
}

function restorableBankFees(value: unknown, bankIds: Set<string>, sourceBankId: string): BankTransferProfile {
  if (value == null) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DomainValidationError("invalid_backup", "Una configuración de comisiones bancarias no es válida.");
  const source = value as Record<string, unknown>;
  const profile: BankTransferProfile = {};
  if (source.sameBankRateBps != null) {
    const rate = rateBps(source.sameBankRateBps, "La comisión del mismo banco");
    if (rate > 10_000) throw new DomainValidationError("invalid_backup", "La comisión del mismo banco supera el 100 %.");
    profile.sameBankRateBps = rate;
  }
  if (source.default != null) {
    if (!source.default || typeof source.default !== "object" || Array.isArray(source.default)) throw new DomainValidationError("invalid_backup", "La tarifa bancaria predeterminada no es válida.");
    const fallback = source.default as Record<string, unknown>;
    const achRateBps = rateBps(fallback.achRateBps ?? 0, "La comisión ACH");
    if (achRateBps > 10_000) throw new DomainValidationError("invalid_backup", "La comisión ACH supera el 100 %.");
    profile.default = { achRateBps, lbtrSurchargeMinor: minor(fallback.lbtrSurchargeMinor ?? 0, "El cargo LBTR") };
  }
  if (source.destinations != null) {
    if (!source.destinations || typeof source.destinations !== "object" || Array.isArray(source.destinations)) throw new DomainValidationError("invalid_backup", "Las excepciones por banco destino no son válidas.");
    const destinations: NonNullable<BankTransferProfile["destinations"]> = {};
    for (const [destinationId, raw] of Object.entries(source.destinations as Record<string, unknown>)) {
      if (!bankIds.has(destinationId) || destinationId === sourceBankId || !raw || typeof raw !== "object" || Array.isArray(raw)) throw new DomainValidationError("invalid_backup", "Una comisión apunta a un banco destino inexistente o incompatible.");
      const destination = raw as Record<string, unknown>;
      const achRateBps = rateBps(destination.achRateBps ?? 0, "La comisión ACH");
      if (achRateBps > 10_000) throw new DomainValidationError("invalid_backup", "La comisión ACH supera el 100 %.");
      destinations[destinationId] = { achRateBps, lbtrSurchargeMinor: minor(destination.lbtrSurchargeMinor ?? 0, "El cargo LBTR") };
    }
    profile.destinations = destinations;
  }
  return profile;
}

async function budgetAllocationDetailReady(database: DomainDatabase) {
  const columns = await database.prepare("PRAGMA table_info(finance_budgets)").all<Row>();
  return columns.results.some((column) => String(column.name) === "allocation_detail");
}

async function financeWorkspaceSchemaReady(database: DomainDatabase) {
  const [accounts, budgets, banks, spaces, assignments, preferences, obligations, goals, transactions, tasks] = await Promise.all([
    database.prepare("PRAGMA table_info(finance_accounts)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_budgets)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_banks)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_spaces)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_space_accounts)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_space_preferences)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_obligations)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_goals)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_transactions)").all<Row>(),
    database.prepare("PRAGMA table_info(home_tasks)").all<Row>(),
  ]);
  const has = (rows: { results: Row[] }, required: string[]) => required.every((name) => rows.results.some((row) => String(row.name) === name));
  return has(accounts, ["bank_id", "holder_name", "holder_identification", "account_number", "account_type"])
    && has(budgets, ["space_id"])
    && has(banks, ["id", "owner_id", "display_name", "normalized", "active", "transfer_fees_json"])
    && has(spaces, ["id", "owner_id", "name", "safety_buffer_minor", "active"])
    && has(assignments, ["owner_id", "space_id", "account_id"])
    && has(preferences, ["owner_id", "default_space_id", "selected_space_id"])
    && has(obligations, ["space_id"])
    && has(goals, ["space_id"])
    && has(tasks, ["finance_space_id"])
    && has(transactions, ["source_account_name_snapshot", "source_bank_name_snapshot", "source_bank_id_snapshot", "destination_account_name_snapshot", "destination_bank_name_snapshot", "destination_bank_id_snapshot", "transfer_fee_rate_bps_snapshot", "transfer_fee_surcharge_minor_snapshot"]);
}

async function transferSettingsFor(database: DomainDatabase, ownerId: string, settings: Row | null) {
  const legacy = settingsTransferFees(settings);
  const columns = await database.prepare("PRAGMA table_info(finance_banks)").all<Row>();
  if (!columns.results.some((row) => String(row.name) === "transfer_fees_json")) return legacy;
  const rows = await database.prepare("SELECT id,transfer_fees_json FROM finance_banks WHERE owner_id=? AND active=1").bind(ownerId).all<Row>();
  return { ...legacy, bankTransferFees: Object.fromEntries(rows.results.map((row) => [String(row.id), transferOverrides(row)])) };
}

async function bankIdForName(database: DomainDatabase, ownerId: string, name: string) {
  const columns = await database.prepare("PRAGMA table_info(finance_banks)").all<Row>();
  if (!columns.results.some((row) => String(row.name) === "normalized")) return null;
  const row = await database.prepare("SELECT id FROM finance_banks WHERE owner_id=? AND normalized=? AND active=1").bind(ownerId, normalizeBankName(name)).first<Row>();
  return row?.id ? String(row.id) : null;
}

async function bankIdForAccount(database: DomainDatabase, ownerId: string, account: Row | null | undefined) {
  if (!account) return null;
  if (account.bank_id) return String(account.bank_id);
  return bankIdForName(database, ownerId, String(account.bank_name || ""));
}

async function bankIdForHistoricalBank(database: DomainDatabase, ownerId: string, bankId: unknown, bankName: string) {
  return bankId ? String(bankId) : bankIdForName(database, ownerId, bankName);
}

async function financeBudgetSpaceId(database: DomainDatabase, ownerId: string, requested: unknown, fallback?: unknown) {
  const requestedSpace = requested !== undefined ? requested : fallback;
  let spaceId: string | null;
  if (requestedSpace !== undefined) spaceId = requestedSpace == null || requestedSpace === "" ? null : text(requestedSpace, "El espacio financiero", true);
  else {
    const preferences = await database.prepare("SELECT default_space_id,selected_space_id FROM finance_space_preferences WHERE owner_id=?").bind(ownerId).first<Row>();
    spaceId = preferences?.selected_space_id ? String(preferences.selected_space_id) : preferences?.default_space_id ? String(preferences.default_space_id) : null;
  }
  if (!spaceId) {
    throw new DomainValidationError("finance_space_required", "Selecciona un espacio financiero para esta asignación.");
  }
  if (spaceId && !(await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(spaceId, ownerId).first<Row>())) throw new DomainReferenceError("El espacio financiero no existe o está archivado");
  return spaceId;
}

async function requireAccountSpace(database: DomainDatabase, ownerId: string, accountId: unknown) {
  if (!(await financeWorkspaceSchemaReady(database))) return;
  if (!(await database.prepare("SELECT id FROM finance_spaces WHERE owner_id=? AND active=1 LIMIT 1").bind(ownerId).first<Row>())) {
    throw new DomainValidationError("finance_space_required", "Crea primero un espacio financiero.");
  }
  if (!accountId || !(await database.prepare("SELECT a.id FROM finance_space_accounts a JOIN finance_spaces s ON s.id=a.space_id AND s.owner_id=a.owner_id AND s.active=1 WHERE a.owner_id=? AND a.account_id=? LIMIT 1").bind(ownerId, String(accountId)).first<Row>())) {
    throw new DomainValidationError("finance_account_space_required", "Selecciona una cuenta vinculada a un espacio financiero.");
  }
}

async function accountCreationSpace(database: DomainDatabase, ownerId: string, requested: unknown) {
  if (!(await financeWorkspaceSchemaReady(database))) return null;
  const spaceId = requested ? text(requested, "El espacio", true) : null;
  if (!spaceId) throw new DomainValidationError("finance_space_required", "Selecciona un espacio para la cuenta.");
  if (spaceId && !(await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(spaceId, ownerId).first<Row>())) throw new DomainReferenceError("El espacio no existe o está archivado");
  return spaceId;
}

async function audit(ownerId: string, entityType: string, entityId: string, action: string, metadata: unknown = {}) {
  await db().prepare(
    "INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)",
  ).bind(uid(), ownerId, entityType, entityId, action, JSON.stringify(metadata), now()).run();
}

async function owned(table: string, id: string, ownerId: string) {
  const row = await db().prepare(`SELECT id FROM ${table} WHERE id=? AND owner_id=?`).bind(id, ownerId).first();
  if (!row) throw new DomainReferenceError("Registro no encontrado o sin acceso");
}

async function shared(table: "home_areas" | "home_projects", id: unknown) {
  if (!id) return;
  const row=await db().prepare(`SELECT id FROM ${table} WHERE id=? AND scope_id=?`).bind(String(id),domainHomeScope()).first();
  if(!row) throw new DomainReferenceError("El área o proyecto seleccionado no existe");
}

async function sharedTask(id: unknown) {
  if (!id) return;
  const row=await db().prepare("SELECT id FROM home_tasks WHERE id=? AND user_id=?").bind(String(id),domainHomeScope()).first();
  if(!row) throw new DomainReferenceError("La tarea seleccionada no existe");
}

function normalizeConcept(value: unknown) {
  return text(value, "El concepto").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

const conceptSchemaCache = new WeakMap<DomainDatabase, Promise<void>>();
function ensureConceptSchema(database = db()) {
  const cached = conceptSchemaCache.get(database);
  if (cached) return cached;
  const check = Promise.all([
    database.prepare("PRAGMA table_info(finance_concepts)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_obligations)").all<Row>(),
  ]).then(([concepts, obligationColumns]) => {
    if (!concepts.results.some((row) => String(row.name) === "concept") || !obligationColumns.results.some((row) => String(row.name) === "concept")) {
      throw new Error("El esquema financiero requiere una actualización autenticada; no se ejecutó DDL automáticamente.");
    }
  });
  conceptSchemaCache.set(database, check);
  return check;
}

const financeSchemaV18Cache = new WeakMap<DomainDatabase, Promise<boolean>>();
function financeSchemaV18Ready(database = db()) {
  const cached = financeSchemaV18Cache.get(database);
  if (cached) return cached;
  const required: Record<string, string[]> = {
    finance_concepts: ["active"],
    finance_concept_categories: ["id", "owner_id", "concept_id", "category_id", "active"],
    finance_transactions: ["concept_id", "detail", "concept_review_status"],
    finance_budgets: ["concept_id", "source_task_id"],
    finance_task_budget_allocations: ["id", "owner_id", "task_id", "budget_id", "amount_minor"],
    home_tasks: ["estimated_expense_minor", "expense_category_id", "expense_concept_id", "expense_adjustment_pending"],
  };
  const check = Promise.all(Object.entries(required).map(async ([table, columns]) => {
    const result = await database.prepare(`PRAGMA table_info(${table})`).all<Row>();
    const actual = new Set(result.results.map((row) => String(row.name)));
    return columns.every((column) => actual.has(column));
  })).then((checks) => {
    const ready = checks.every(Boolean);
    if (!ready) financeSchemaV18Cache.delete(database);
    return ready;
  });
  financeSchemaV18Cache.set(database, check);
  return check;
}

const transactionDistributionSchemaCache = new WeakMap<DomainDatabase, Promise<boolean>>();
function transactionDistributionSchemaReady(database = db()) {
  const cached = transactionDistributionSchemaCache.get(database);
  if (cached) return cached;
  const check = Promise.all([
    database.prepare("PRAGMA table_info(finance_transaction_distributions)").all<Row>(),
    database.prepare("PRAGMA table_info(finance_transactions)").all<Row>(),
  ]).then(([distribution, transaction]) =>
    distribution.results.some((row) => String(row.name) === "transaction_id") && transaction.results.some((row) => String(row.name) === "distribution_revision"),
  );
  transactionDistributionSchemaCache.set(database, check);
  return check;
}

async function ensureDefaults(ownerId: string, seedPersonalDefaults = true) {
  const database = db();
  await ensureConceptSchema();
  const stamp = now();
  const settings = await database.prepare("SELECT owner_id FROM finance_settings WHERE owner_id=?").bind(ownerId).first();
  if (!settings) {
    const defaults = seedPersonalDefaults ? [
      ["Alimentación", "expense", "#2a9769"], ["Hogar", "expense", "#2463eb"],
      ["Transporte", "expense", "#7c5ce7"], ["Hijos", "expense", "#e48c2a"],
      ["Compromisos", "expense", "#c24247"], ["Ocio y salidas", "expense", "#d45fa8"],
      ["Emergencias", "expense", "#6b7787"], ["Metas", "expense", "#1e8397"], ["Comisiones bancarias", "expense", "#a86a22"],
      ["Salario", "income", "#21835a"], ["Otros ingresos", "income", "#3f9f69"],
    ] : [];
    await database.batch([
      database.prepare("INSERT INTO finance_settings (owner_id,currency,timezone,safety_buffer_minor,transfer_same_bank_rate_bps,transfer_ach_rate_bps,transfer_lbtr_surcharge_minor,transfer_bank_fees_json,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
        .bind(ownerId, "DOP", "America/Santo_Domingo", 0, 0, 0, 0, "{}", stamp),
      ...defaults.map(([name, kind, color]) => database.prepare(
        "INSERT INTO finance_categories (id,owner_id,name,kind,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
      ).bind(uid(), ownerId, name, kind, color, stamp, stamp)),
    ]);
  }
  if (!seedPersonalDefaults) return;
  const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first();
  if (!feeCategory) await database.prepare("INSERT INTO finance_categories (id,owner_id,name,kind,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(uid(), ownerId, "Comisiones bancarias", "expense", "#a86a22", stamp, stamp).run();
  let goalsCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Metas").first<Row>();
  if (!goalsCategory) {
    const id = uid();
    await database.prepare("INSERT INTO finance_categories (id,owner_id,name,kind,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(id, ownerId, "Metas", "expense", "#1e8397", stamp, stamp).run();
    goalsCategory = { id };
  }
  await database.batch([
    database.prepare("UPDATE finance_goals SET category_id=?,covered_by_budget=1 WHERE owner_id=? AND (category_id IS NULL OR category_id='')").bind(goalsCategory.id, ownerId),
    database.prepare("UPDATE finance_goal_entries SET concept=COALESCE(NULLIF(concept,''),(SELECT title FROM finance_goals WHERE finance_goals.id=finance_goal_entries.goal_id),''),updated_at=CASE WHEN updated_at='' THEN created_at ELSE updated_at END WHERE owner_id=?").bind(ownerId),
  ]);
  // Legacy descriptions can contain either a concept or a free-form detail.
  // Do not turn them into catalog entries by inference; the owner reviews each row.
  const areas = await database.prepare("SELECT id FROM home_areas WHERE scope_id=? LIMIT 1").bind(domainHomeScope()).first();
  if (!areas) {
    await database.prepare("INSERT INTO home_areas (id,scope_id,name,color,order_index,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(uid(), domainHomeScope(), "Hogar", "#2463eb", 0, stamp, stamp).run();
  }
}

type Row = Record<string, unknown>;

async function prepareObligationUpdate(
  ownerId: string,
  stamp: string,
  body: Record<string, unknown>,
  existing: Row,
  pendingOverride?: Row | null,
  validateConceptForCategory?: (categoryId: string, conceptId: string) => Promise<unknown>,
) {
  const database = db();
  const id = text(body.id, "La obligación", true);
  const amount = minor(body.expectedAmountMinor, "El importe", false);
  const concept = Object.prototype.hasOwnProperty.call(body, "concept") ? text(body.concept, "El concepto") : text(existing.concept || existing.title, "El concepto", true);
  const due = date(body.nextDueDate, "El vencimiento", true);
  const frequency = ["once", "weekly", "monthly", "yearly"].includes(String(body.frequency)) ? String(body.frequency) : "monthly";
  const kind = String(body.kind) === "income" ? "income" : "expense";
  const incomeMode = Object.prototype.hasOwnProperty.call(body, "incomePaymentMode") ? paymentMode(body.incomePaymentMode) : paymentMode(existing.income_payment_mode);
  const expenseMode = Object.prototype.hasOwnProperty.call(body, "expensePaymentMode") ? paymentMode(body.expensePaymentMode) : paymentMode(existing.expense_payment_mode);
  const incomeReliable = kind !== "income" ? null : Object.prototype.hasOwnProperty.call(body, "incomeReliable")
    ? nullableBoolean(body.incomeReliable, "La certeza del ingreso")
    : nullableBoolean(existing.income_reliable, "La certeza del ingreso");
  const incomeReliableValue = incomeReliable === null ? null : Number(incomeReliable);
  const reserved = kind === "expense" ? minor(body.reservedMinor || 0, "La reserva") : 0;
  if (reserved > amount) throw new Error("La reserva no puede superar el importe esperado del próximo vencimiento");
  await requireAccountSpace(database, ownerId, body.accountId);
  if (body.accountId) await owned("finance_accounts", String(body.accountId), ownerId);
  let categoryId = body.categoryId ? String(body.categoryId) : "";
  if (kind === "expense" && !categoryId) {
    const fallback = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND kind='expense' AND name='Compromisos' LIMIT 1").bind(ownerId).first<Row>();
    categoryId = fallback ? String(fallback.id) : "";
  }
  if (categoryId) {
    const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId, ownerId).first<Row>();
    if (!category || String(category.kind) !== kind) throw new Error("La categoría no corresponde al tipo de obligación");
  }
  if (kind === "expense" && !categoryId) throw new Error("Toda obligación de gasto necesita una categoría presupuestaria");
  const workspaceReady = await financeWorkspaceSchemaReady(database);
  const obligationConceptReady = await financeObligationConceptSchemaReady(database);
  const requestedConceptId = Object.prototype.hasOwnProperty.call(body, "conceptId") ? body.conceptId : existing.concept_id;
  if (requestedConceptId && kind !== "expense") throw new DomainValidationError("obligation_concept_invalid", "El concepto presupuestario solo se aplica a obligaciones de gasto.");
  const conceptId = kind === "expense" && requestedConceptId ? text(requestedConceptId, "El concepto presupuestario", true) : null;
  const requestedCoverageScope = Object.prototype.hasOwnProperty.call(body, "budgetCoverageScope") ? body.budgetCoverageScope : existing.budget_coverage_scope;
  const budgetCoverageScope = obligationBudgetCoverageScope(requestedCoverageScope, kind, conceptId);
  if (conceptId && !obligationConceptReady) throw new DomainValidationError("obligation_concept_schema_required", "La relación explícita con conceptos requiere el esquema financiero v33; no se guardó ningún cambio.");
  if (budgetCoverageScope && !obligationConceptReady) throw new DomainValidationError("obligation_coverage_schema_required", "El alcance explícito de cobertura requiere el esquema financiero v33; no se guardó ningún cambio.");
  if (conceptId) {
    if (!categoryId || !validateConceptForCategory) throw new DomainReferenceError("El concepto presupuestario requiere una categoría de gasto válida");
    await validateConceptForCategory(categoryId, conceptId);
  }
  const requestedSpace = Object.prototype.hasOwnProperty.call(body, "spaceId") ? body.spaceId : existing.space_id || undefined;
  const spaceId = workspaceReady ? await financeBudgetSpaceId(database, ownerId, requestedSpace) : null;
  if (String(existing.kind) !== kind) {
    const linkedPayment = await database.prepare("SELECT id FROM finance_transactions WHERE owner_id=? AND obligation_occurrence_id IN (SELECT id FROM finance_obligation_occurrences WHERE obligation_id=? ) LIMIT 1").bind(ownerId, id).first<Row>();
    if (linkedPayment) throw new Error("No se puede cambiar el tipo de una obligación que ya tiene cobros o pagos registrados");
  }
  const pending = pendingOverride === undefined
    ? await database.prepare("SELECT id,paid_minor FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=? AND status IN ('pending','partial') ORDER BY due_date,created_at LIMIT 1").bind(ownerId, id).first<Row>()
    : pendingOverride;
  const variableMode = kind === "income" ? incomeMode === "variable" : expenseMode === "variable";
  if (pending && Number(pending.paid_minor) > amount && !variableMode) throw new Error("El importe no puede ser menor que lo ya pagado o cobrado en el próximo vencimiento fijo");
  const coveredByBudget = kind === "expense" && budgetCoverageScope !== "additional" ? 1 : 0;
  const reserveMonth = reserved ? today().slice(0, 7) : "";
  const assignments = ["title=?", "concept=?", "kind=?", "expected_amount_minor=?", "reserved_minor=?", "account_id=?", "category_id=?"];
  const values: unknown[] = [text(body.title, "El título", true), concept, kind, amount, reserved, body.accountId || null, categoryId || null];
  if (obligationConceptReady) { assignments.push("concept_id=?", "budget_coverage_scope=?"); values.push(conceptId, budgetCoverageScope); }
  if (workspaceReady) { assignments.push("space_id=?"); values.push(spaceId); }
  assignments.push("frequency=?", "covered_by_budget=?", "reserve_month=?", "income_payment_mode=?", "expense_payment_mode=?", "income_reliable=?", "next_due_date=?", "updated_at=?");
  values.push(frequency, coveredByBudget, reserveMonth, incomeMode, expenseMode, incomeReliableValue, due, stamp, id, ownerId);
  const statements: D1PreparedStatement[] = [database.prepare(`UPDATE finance_obligations SET ${assignments.join(",")} WHERE id=? AND owner_id=?`).bind(...values)];
  if (pending) {
    const paidMinor = Number(pending.paid_minor || 0);
    statements.push(database.prepare("UPDATE finance_obligation_occurrences SET due_date=?,expected_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?")
      .bind(due, amount, paidMinor >= amount ? "paid" : paidMinor > 0 ? "partial" : "pending", stamp, pending.id, ownerId));
  } else if (Number(existing.active) === 1 && frequency !== "once") {
    statements.push(database.prepare("INSERT INTO finance_obligation_occurrences (id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .bind(uid(), ownerId, id, due, amount, 0, "pending", null, stamp, stamp));
  }
  return {
    statements,
    concept,
    amount,
    due,
    frequency,
    kind,
    reserved,
    incomeMode,
    expenseMode,
    incomeReliable,
    accountId: body.accountId || null,
    categoryId: categoryId || null,
    conceptId,
    budgetCoverageScope,
  };
}

export async function v2StateFor(ownerId: string, options: { includeAllAuditsForBackup?: boolean; includeAllFinanceSpacesForBackup?: boolean } = {}) {
  const database = db();
  const month = today().slice(0, 7);
  const [schemaV18Ready, distributionSchemaReady, spaceSchemaReady, accountBufferSchemaReady, rechargeReady, shopping, obligationConceptSchemaReady] = await Promise.all([
    financeSchemaV18Ready(database), transactionDistributionSchemaReady(database), financeWorkspaceSchemaReady(database),
    tableHasColumn(database, "finance_accounts", "safety_buffer_minor"), rechargeSchemaReady(database), shoppingStateFor(ownerId),
    financeObligationConceptSchemaReady(database),
  ]);
  const [areas, projects, events, accounts, categories, concepts, transactions, budgets, obligations, occurrences, goals, goalEntries, settings, audits] = await Promise.all([
    database.prepare("SELECT * FROM home_areas WHERE scope_id=? ORDER BY order_index,name").bind(domainHomeScope()).all<Row>(),
    database.prepare("SELECT * FROM home_projects WHERE scope_id=? ORDER BY status,name").bind(domainHomeScope()).all<Row>(),
    database.prepare("SELECT * FROM calendar_events WHERE owner_id=? ORDER BY start_date,start_time").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_accounts WHERE owner_id=? ORDER BY archived,name").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_categories WHERE owner_id=? ORDER BY kind,name").bind(ownerId).all<Row>(),
    database.prepare(`SELECT id,concept${schemaV18Ready ? ",active" : ""} FROM finance_concepts WHERE owner_id=? ORDER BY concept COLLATE NOCASE`).bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_transactions WHERE owner_id=? ORDER BY occurred_on DESC,created_at DESC").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_budgets WHERE owner_id=? ORDER BY month DESC").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_obligations WHERE owner_id=? ORDER BY next_due_date").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_obligation_occurrences WHERE owner_id=? ORDER BY due_date").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_goals WHERE owner_id=? ORDER BY status,target_date").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_goal_entries WHERE owner_id=? ORDER BY occurred_on DESC").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>(),
    options.includeAllAuditsForBackup
      ? database.prepare("SELECT * FROM audit_log WHERE owner_id=? ORDER BY occurred_at DESC,id DESC").bind(ownerId).all<Row>()
      : database.prepare("SELECT * FROM audit_log WHERE owner_id=? ORDER BY occurred_at DESC,id DESC LIMIT 100").bind(ownerId).all<Row>(),
  ]);
  const [bankRows, spaceRows, spaceAccountRows, spacePreferences] = spaceSchemaReady ? await Promise.all([
    database.prepare("SELECT * FROM finance_banks WHERE owner_id=? ORDER BY active DESC,display_name COLLATE NOCASE").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_spaces WHERE owner_id=? ORDER BY active DESC,name COLLATE NOCASE").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_space_accounts WHERE owner_id=?").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_space_preferences WHERE owner_id=?").bind(ownerId).first<Row>(),
  ]) : [{ results: [] as Row[] }, { results: [] as Row[] }, { results: [] as Row[] }, null];
  const accountIdsBySpace = new Map<string, string[]>();
  for (const row of spaceAccountRows.results) {
    const accountId = String(row.account_id), spaceId = String(row.space_id);
    const values = accountIdsBySpace.get(spaceId) || [];
    values.push(accountId); accountIdsBySpace.set(spaceId, values);
  }
  const activeSpaceRows = spaceRows.results.filter((row) => Number(row.active) === 1);
  const validSpace = (id: unknown) => activeSpaceRows.find((row) => String(row.id) === String(id || ""));
  const accountSpaceById = new Map<string, string>();
  for (const row of spaceAccountRows.results) if (validSpace(row.space_id)) accountSpaceById.set(String(row.account_id), String(row.space_id));
  const effectiveRecordSpace = (row: Row) => {
    const explicit = row.space_id ? validSpace(row.space_id) : null;
    return explicit ? String(explicit.id) : row.account_id ? accountSpaceById.get(String(row.account_id)) || null : null;
  };
  const defaultSpaceRow = validSpace(spacePreferences?.default_space_id);
  const selectedSpaceRow = spacePreferences
    ? (spacePreferences.selected_space_id ? validSpace(spacePreferences.selected_space_id) || defaultSpaceRow : null)
    : defaultSpaceRow;
  const selectedSpaceId = selectedSpaceRow ? String(selectedSpaceRow.id) : null;
  const allSpaceAccountRows = accounts.results.slice();
  const allSpaceBudgetRows = budgets.results.slice();
  const allSpaceObligationRows = obligations.results.slice();
  const allOccurrenceRows = occurrences.results.slice();
  const allSpaceGoalRows = goals.results.slice();
  const unassignedSpaceCounts = {
    accounts: accounts.results.filter((row) => Number(row.archived) !== 1 && !spaceAccountRows.results.some((assignment) => String(assignment.account_id) === String(row.id) && !!validSpace(assignment.space_id))).length,
    budgets: allSpaceBudgetRows.filter((row) => !validSpace(row.space_id)).length,
    obligations: allSpaceObligationRows.filter((row) => !validSpace(row.space_id)).length,
    goals: allSpaceGoalRows.filter((row) => !validSpace(row.space_id)).length,
    taskForecasts: 0,
  };
  if (spaceSchemaReady) {
    const taskForecasts = await database.prepare("SELECT COUNT(*) AS total FROM home_tasks t LEFT JOIN finance_spaces s ON s.id=t.finance_space_id AND s.owner_id=? AND s.active=1 WHERE t.user_id=? AND t.estimated_expense_minor IS NOT NULL AND t.archived=0 AND t.done=0 AND s.id IS NULL").bind(ownerId, domainHomeScope()).first<Row>();
    unassignedSpaceCounts.taskForecasts = Number(taskForecasts?.total || 0);
  }
  if (selectedSpaceId && !options.includeAllFinanceSpacesForBackup) {
    const allowedAccountIds = new Set(accountIdsBySpace.get(selectedSpaceId) || []);
    const allowedObligationIds = new Set(allSpaceObligationRows.filter((row) => effectiveRecordSpace(row) === selectedSpaceId).map((row) => String(row.id)));
    const allowedGoalIds = new Set(allSpaceGoalRows.filter((row) => effectiveRecordSpace(row) === selectedSpaceId).map((row) => String(row.id)));
    accounts.results = accounts.results.filter((row) => allowedAccountIds.has(String(row.id)));
    budgets.results = budgets.results.filter((row) => String(row.space_id || "") === selectedSpaceId);
    obligations.results = obligations.results.filter((row) => allowedObligationIds.has(String(row.id)));
    occurrences.results = occurrences.results.filter((row) => allowedObligationIds.has(String(row.obligation_id)));
    goals.results = goals.results.filter((row) => allowedGoalIds.has(String(row.id)));
    goalEntries.results = goalEntries.results.filter((row) => allowedGoalIds.has(String(row.goal_id)));
  }
  const [conceptCategories, taskAllocations] = schemaV18Ready ? await Promise.all([
    database.prepare("SELECT * FROM finance_concept_categories WHERE owner_id=? ORDER BY category_id,concept_id").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_task_budget_allocations WHERE owner_id=? ORDER BY task_id,budget_id").bind(ownerId).all<Row>(),
  ]) : [{ results: [] as Row[] }, { results: [] as Row[] }];
  const distributionRows = distributionSchemaReady
    ? await database.prepare("SELECT * FROM finance_transaction_distributions WHERE owner_id=? ORDER BY transaction_id,position,id").bind(ownerId).all<Row>()
    : { results: [] as Row[] };
  const distributionMap = new Map<string, import("../app-types.ts").FinanceDistributionLine[]>();
  for (const row of distributionRows.results) {
    const transactionId = String(row.transaction_id);
    const lines = distributionMap.get(transactionId) || [];
    lines.push({ id: String(row.id), categoryId: String(row.category_id), conceptId: String(row.concept_id), amountMinor: Number(row.amount_minor), detail: String(row.detail || ""), taskId: row.task_id ? String(row.task_id) : null, projectId: row.project_id ? String(row.project_id) : null, position: Number(row.position || 0) });
    distributionMap.set(transactionId, lines);
  }
  const tx = transactions.results.map((r) => ({
    id: String(r.id), type: String(r.type), accountId: String(r.account_id),
    destinationAccountId: r.destination_account_id ? String(r.destination_account_id) : null,
    amountMinor: Number(r.amount_minor), transferMode: r.transfer_mode ? String(r.transfer_mode) : null, feeMinor: Number(r.fee_minor || 0), rechargeTaxMinor: Number(r.recharge_tax_minor || 0),
    paymentMethod: String(r.payment_method || "standard"), counterpartyBank: String(r.counterparty_bank || ""), feeCategoryId: r.fee_category_id ? String(r.fee_category_id) : null,
    sourceAccountNameSnapshot: r.source_account_name_snapshot ? String(r.source_account_name_snapshot) : null,
    sourceBankNameSnapshot: r.source_bank_name_snapshot ? String(r.source_bank_name_snapshot) : null,
    sourceBankIdSnapshot: r.source_bank_id_snapshot ? String(r.source_bank_id_snapshot) : null,
    destinationAccountNameSnapshot: r.destination_account_name_snapshot ? String(r.destination_account_name_snapshot) : null,
    destinationBankNameSnapshot: r.destination_bank_name_snapshot ? String(r.destination_bank_name_snapshot) : null,
    destinationBankIdSnapshot: r.destination_bank_id_snapshot ? String(r.destination_bank_id_snapshot) : null,
    transferFeeRateBpsSnapshot: r.transfer_fee_rate_bps_snapshot == null ? null : Number(r.transfer_fee_rate_bps_snapshot),
    transferFeeSurchargeMinorSnapshot: r.transfer_fee_surcharge_minor_snapshot == null ? null : Number(r.transfer_fee_surcharge_minor_snapshot),
    occurredOn: String(r.occurred_on), status: String(r.status),
    categoryId: r.category_id ? String(r.category_id) : null, taskId: r.task_id ? String(r.task_id) : null,
    projectId: r.project_id ? String(r.project_id) : null, description: String(r.description || ""),
    obligationOccurrenceId: r.obligation_occurrence_id ? String(r.obligation_occurrence_id) : null,
    obligationCoverageSnapshot: r.obligation_occurrence_id ? readPaymentCoverageSnapshot(r.obligation_coverage_snapshot) : null,
    reservationConsumedMinor: Number(r.reservation_consumed_minor || 0),
    reservationMonth: String(r.reservation_month || ""),
    goalId: r.goal_id ? String(r.goal_id) : null, goalReservationConsumedMinor: Number(r.goal_reservation_consumed_minor || 0),
    conceptId: r.concept_id ? String(r.concept_id) : null, detail: String(r.detail || ""),
    distributionRevision: String(r.distribution_revision || ""),
    conceptReviewStatus: String(r.concept_review_status || "pending") === "reviewed" ? "reviewed" as const : "pending" as const,
    distributions: distributionMap.get(String(r.id)) || [],
    voidedAt: r.voided_at ? String(r.voided_at) : null, createdAt: String(r.created_at), updatedAt: String(r.updated_at || ""),
  }));
  // A future-dated movement belongs to the projection, never to today's available balance.
  const confirmed = tx.filter((t) => t.status === "confirmed" && t.occurredOn <= today());
  const fundFlowAccounting = await readFundFlowAccounting(
    async (sql, ...bindings) => (await database.prepare(sql).bind(...bindings).all<Row>()).results,
    ownerId, options.includeAllFinanceSpacesForBackup ? null : selectedSpaceId, today(),
  );
  const principalIds = new Set(fundFlowAccounting?.principalTransactionIds || []);
  const accountRows = accounts.results.map((r) => {
    const balanceMinor = calculateAccountBalance(
      String(r.id),
      Number(r.opening_balance_minor),
      String(r.opening_balance_date),
      today(),
      tx,
    );
    return {
      id: String(r.id), name: String(r.name), type: String(r.type), bankName: String(r.bank_name || ""), currency: String(r.currency),
      bankId: r.bank_id ? String(r.bank_id) : null, holderName: String(r.holder_name || ""), holderIdentification: String(r.holder_identification || ""),
      accountNumber: String(r.account_number || ""), accountType: String(r.account_type || ""),
      safetyBufferMinor: r.safety_buffer_minor == null ? null : Number(r.safety_buffer_minor),
      openingBalanceMinor: Number(r.opening_balance_minor), openingBalanceDate: String(r.opening_balance_date),
      archived: Number(r.archived) === 1, balanceMinor, createdAt: String(r.created_at), updatedAt: String(r.updated_at || ""),
    };
  });
  // Credit availability is not cash and must never inflate liquid funds.
  const liquid = accountRows.filter((a) => !a.archived && a.type !== "credit").reduce((sum, a) => sum + a.balanceMinor, 0);
  const currentBudgets = budgets.results.filter((r) => String(r.month) === month);
  const spendByCategory = new Map<string, number>();
  const spendByPeriod = new Map<string, number>();
  const expenseSpendsByPeriod = new Map<string, BudgetExpenseCommitment[]>();
  const spaceByAccount = new Map<string, string>();
  for (const row of spaceAccountRows.results) if (validSpace(row.space_id)) spaceByAccount.set(String(row.account_id), String(row.space_id));
  const goalSpendByCategory = new Map<string, number>();
  const goalSpendByPeriod = new Map<string, number>();
  const taskSpend = new Map<string, number>();
  const taskSpendByMonth = new Map<string, number>();
  const projectSpend = new Map<string, number>();
  const addSpend = (categoryId: string | null, occurredOn: string, amount: number, detail: Omit<BudgetExpenseCommitment, "categoryId" | "amountMinor"> = {}) => {
    if (categoryId === null || amount <= 0 || selectedSpaceId && !options.includeAllFinanceSpacesForBackup && detail.spaceId !== selectedSpaceId) return;
    if (occurredOn.startsWith(month)) spendByCategory.set(categoryId, (spendByCategory.get(categoryId) || 0) + amount);
    const key = `${occurredOn.slice(0, 7)}|${categoryId}`;
    spendByPeriod.set(key, (spendByPeriod.get(key) || 0) + amount);
    const periodRows = expenseSpendsByPeriod.get(occurredOn.slice(0, 7)) || [];
    periodRows.push({ categoryId, amountMinor: amount, ...detail });
    expenseSpendsByPeriod.set(occurredOn.slice(0, 7), periodRows);
  };
  const allObligationSpaces = new Map(allSpaceObligationRows.map(row => [String(row.id), effectiveRecordSpace(row)]));
  const occurrenceSpaces = new Map(allOccurrenceRows.map(row => [String(row.id), allObligationSpaces.get(String(row.obligation_id)) || null]));
  const economicSpaceFor = (t: (typeof tx)[number]) => transactionEconomicSpace(t, spaceByAccount, occurrenceSpaces);
  for (const t of confirmed.filter((x) => x.type === "expense" || (x.type === "transfer" && x.feeMinor > 0))) {
    if (t.type === "expense" && principalIds.has(t.id)) {
      addSpend(t.feeCategoryId, t.occurredOn, t.feeMinor, { spaceId: spaceByAccount.get(t.accountId) || null });
      continue;
    }
    if (t.type === "expense") {
      const lines = effectiveTransactionDistributions(t, t.distributions);
      let goalRemainingMinor = t.goalReservationConsumedMinor;
      for (const line of lines) {
        const goalSpendMinor = t.categoryId === line.categoryId ? Math.min(goalRemainingMinor, line.amountMinor) : 0;
        goalRemainingMinor -= goalSpendMinor;
        addSpend(line.categoryId, t.occurredOn, line.amountMinor, { conceptId: line.conceptId, spaceId: economicSpaceFor(t),
          taskId: line.taskId, obligationOccurrenceId: t.obligationOccurrenceId, goalSpendMinor });
      }
      addSpend(t.categoryId || (t.obligationOccurrenceId ? "" : null), t.occurredOn, t.rechargeTaxMinor || 0,
        { conceptId: t.conceptId, spaceId: economicSpaceFor(t), taskId: t.taskId, obligationOccurrenceId: t.obligationOccurrenceId });
      addSpend(t.feeCategoryId, t.occurredOn, t.feeMinor, { spaceId: spaceByAccount.get(t.accountId) || null });
    } else addSpend(t.feeCategoryId || t.categoryId, t.occurredOn, t.feeMinor, { spaceId: spaceByAccount.get(t.accountId) || null });
    if (selectedSpaceId && !options.includeAllFinanceSpacesForBackup && economicSpaceFor(t) !== selectedSpaceId) continue;
    if (t.type === "expense") {
      const allocations = effectiveTransactionDistributions(t, t.distributions);
      for (const line of allocations) {
        if (!line.taskId) continue;
        taskSpend.set(line.taskId, (taskSpend.get(line.taskId) || 0) + line.amountMinor);
        const taskMonthKey = `${line.taskId}|${t.occurredOn.slice(0, 7)}`;
        taskSpendByMonth.set(taskMonthKey, (taskSpendByMonth.get(taskMonthKey) || 0) + line.amountMinor);
      }
      const taxTaskId = t.taskId;
      if (taxTaskId && t.rechargeTaxMinor) {
        taskSpend.set(taxTaskId, (taskSpend.get(taxTaskId) || 0) + t.rechargeTaxMinor);
        const taskMonthKey = `${taxTaskId}|${t.occurredOn.slice(0, 7)}`;
        taskSpendByMonth.set(taskMonthKey, (taskSpendByMonth.get(taskMonthKey) || 0) + t.rechargeTaxMinor);
      }
    }
    if (t.type === "expense") {
      const allocations = effectiveTransactionDistributions(t, t.distributions);
      for (const line of allocations) if (line.projectId) projectSpend.set(line.projectId, (projectSpend.get(line.projectId) || 0) + line.amountMinor);
      const taxProjectId = t.projectId;
      if (taxProjectId) projectSpend.set(taxProjectId, (projectSpend.get(taxProjectId) || 0) + t.rechargeTaxMinor);
    }
    if (t.type === "expense" && t.categoryId && t.goalReservationConsumedMinor > 0) {
      if (t.occurredOn.startsWith(month)) goalSpendByCategory.set(t.categoryId, (goalSpendByCategory.get(t.categoryId) || 0) + t.goalReservationConsumedMinor);
      const key = `${t.occurredOn.slice(0, 7)}|${t.categoryId}`;
      goalSpendByPeriod.set(key, (goalSpendByPeriod.get(key) || 0) + t.goalReservationConsumedMinor);
    }
  }
  const safety = calculateSafetyBuffer({
    accounts: allSpaceAccountRows.map(r => ({ id: String(r.id), type: String(r.type), archived: Number(r.archived) === 1, safetyBufferMinor: r.safety_buffer_minor == null ? null : Number(r.safety_buffer_minor) })),
    spaces: spaceRows.results.map(r => ({ id: String(r.id), active: Number(r.active) === 1, safetyBufferMinor: r.safety_buffer_minor == null ? null : Number(r.safety_buffer_minor), accountIds: accountIdsBySpace.get(String(r.id)) || [] })),
    selectedSpaceId, legacyMinor: Number(settings?.safety_buffer_minor || 0),
  });
  const obligationInputs = obligations.results.map((row) => ({
    id: String(row.id), kind: String(row.kind), active: Number(row.active) === 1,
    reservedMinor: Number(row.reserved_minor), categoryId: row.category_id ? String(row.category_id) : null,
    conceptId: row.concept_id ? String(row.concept_id) : null,
    budgetCoverageScope: readBudgetCoverageScope(row.budget_coverage_scope),
    spaceId: effectiveRecordSpace(row),
    coveredByBudget: Number(row.covered_by_budget) === 1, reserveMonth: String(row.reserve_month || ""),
  }));
  const occurrenceInputs = occurrences.results.map((row) => ({
    id: String(row.id), obligationId: String(row.obligation_id), dueDate: String(row.due_date),
    expectedMinor: Number(row.expected_minor), paidMinor: Number(row.paid_minor), status: String(row.status),
  }));
  const historicalOccurrenceIds = new Set(fundFlowAccounting?.historicalOccurrenceIds || []);
  const obligationPaymentInputs = tx.filter((row) => row.obligationOccurrenceId && !historicalOccurrenceIds.has(row.obligationOccurrenceId)).map((row) => ({
    occurrenceId: String(row.obligationOccurrenceId), amountMinor: row.amountMinor, occurredOn: row.occurredOn, status: row.status,
    categoryId: row.categoryId, conceptId: row.conceptId, spaceId: economicSpaceFor(row), taskId: row.taskId, coverageSnapshot: row.obligationCoverageSnapshot,
  }));
  const goalInputs = goals.results.map((row) => ({
    id: String(row.id), status: String(row.status), reservedMinor: Number(row.reserved_minor),
    categoryId: row.category_id ? String(row.category_id) : null, spaceId: effectiveRecordSpace(row), coveredByBudget: Number(row.covered_by_budget) === 1,
  }));
  const goalSpaceById = new Map(goalInputs.map((goal) => [goal.id, goal.spaceId || null]));
  const goalContributionInputs = goalEntries.results.filter((row) => !row.voided_at).map((row) => ({ goalId: String(row.goal_id), amountMinor: Number(row.amount_minor), occurredOn: String(row.occurred_on), spaceId: goalSpaceById.get(String(row.goal_id)) || null }));
  const commitment = calculateCommitments({
    month,
    liquidMinor: liquid,
    safetyMinor: safety,
    thirdPartyOutstandingMinor: fundFlowAccounting?.thirdPartyOutstandingMinor || 0,
    budgets: currentBudgets.map((row) => ({ id: String(row.id), categoryId: String(row.category_id), assignedMinor: Number(row.assigned_minor),
      allocationType: String(row.allocation_type || "base") === "additional" ? "additional" as const : "base" as const,
      conceptId: row.concept_id ? String(row.concept_id) : null, spaceId: row.space_id ? String(row.space_id) : null })),
    expenseSpendByCategory: spendByCategory, expenseSpends: expenseSpendsByPeriod.get(month) || [], goalSpendByCategory,
    taskBudgetAllocations: taskAllocations.results.filter((row) => String(allSpaceBudgetRows.find((budget) => String(budget.id) === String(row.budget_id))?.month || "") === month)
      .map((row) => ({ taskId: String(row.task_id), budgetId: String(row.budget_id), amountMinor: Number(row.amount_minor || 0) })),
    obligations: obligationInputs,
    obligationOccurrences: occurrenceInputs.filter(row => !historicalOccurrenceIds.has(row.id)),
    obligationPayments: obligationPaymentInputs,
    goals: goalInputs,
    goalContributions: goalContributionInputs,
  });
  const budgetMonths = new Set<string>([
    month,
    ...budgets.results.map((row) => String(row.month)),
    ...occurrenceInputs.map((row) => row.dueDate.slice(0, 7)),
    ...goalContributionInputs.map((row) => row.occurredOn.slice(0, 7)),
  ]);
  const computedBudgets = [...budgetMonths].sort().flatMap((budgetMonth) => {
    const monthSpend = new Map<string, number>();
    const monthGoalSpend = new Map<string, number>();
    for (const [key, value] of spendByPeriod) {
      const [period, ...categoryParts] = key.split("|");
      if (period === budgetMonth) monthSpend.set(categoryParts.join("|"), value);
    }
    for (const [key, value] of goalSpendByPeriod) {
      const [period, ...categoryParts] = key.split("|");
      if (period === budgetMonth) monthGoalSpend.set(categoryParts.join("|"), value);
    }
    const manualRows = budgets.results.filter((row) => String(row.month) === budgetMonth);
    const monthlyManualRows = manualRows.map((row) => ({ id: String(row.id), categoryId: String(row.category_id), assignedMinor: Number(row.assigned_minor),
      allocationType: String(row.allocation_type || "base") === "additional" ? "additional" as const : "base" as const,
      conceptId: row.concept_id ? String(row.concept_id) : null, spaceId: row.space_id ? String(row.space_id) : null }));
    const result = calculateCommitments({
      month: budgetMonth,
      liquidMinor: liquid,
      safetyMinor: 0,
      budgets: monthlyManualRows,
      expenseSpendByCategory: monthSpend,
      expenseSpends: expenseSpendsByPeriod.get(budgetMonth) || [],
      goalSpendByCategory: monthGoalSpend,
      taskBudgetAllocations: taskAllocations.results.filter((row) => String(allSpaceBudgetRows.find((budget) => String(budget.id) === String(row.budget_id))?.month || "") === budgetMonth)
        .map((row) => ({ taskId: String(row.task_id), budgetId: String(row.budget_id), amountMinor: Number(row.amount_minor || 0) })),
      obligations: obligationInputs,
      obligationOccurrences: occurrenceInputs.filter(row => !historicalOccurrenceIds.has(row.id)),
      obligationPayments: obligationPaymentInputs,
      goals: goalInputs,
      goalContributions: goalContributionInputs,
    });
    return result.budgetRows.map((row) => {
      return { id: `summary-${budgetMonth}-${row.categoryId || "uncategorized"}`, month: budgetMonth, ...row };
    });
  });
  const incomeBudgetRows = calculateIncomeBudgetRows(
    obligations.results.map((row) => ({
      id: String(row.id), title: String(row.title), kind: String(row.kind),
      categoryId: row.category_id ? String(row.category_id) : null,
      active: Number(row.active) === 1,
      stoppedFromMonth: row.stopped_from_month ? String(row.stopped_from_month) : null,
      incomePaymentMode: String(row.income_payment_mode || "fixed"),
    })),
    occurrenceInputs.filter(row => !historicalOccurrenceIds.has(row.id)).map((row) => ({
      id: row.id, obligationId: row.obligationId, dueDate: row.dueDate,
      expectedMinor: row.expectedMinor, paidMinor: row.paidMinor, status: row.status,
    })),
  );
  const projected = new Map<string, number>();
  for (const r of occurrences.results.filter((x) => String(x.status) !== "paid")) {
    const obligation = obligations.results.find((x) => x.id === r.obligation_id);
    if (!obligation || Number(obligation.active) !== 1) continue;
    const signed = String(obligation.kind) === "income" ? Number(r.expected_minor) - Number(r.paid_minor) : -(Number(r.expected_minor) - Number(r.paid_minor));
    const projectionDate = String(r.due_date) < today() ? today() : String(r.due_date);
    projected.set(projectionDate, (projected.get(projectionDate) || 0) + signed);
  }
  for (const t of tx.filter((x) => x.status === "confirmed" && x.occurredOn > today()
      && (!selectedSpaceId || options.includeAllFinanceSpacesForBackup || spaceByAccount.get(x.accountId) === selectedSpaceId))) {
    const signed = t.type === "income" || t.type === "adjustment" ? t.amountMinor : t.type === "expense" ? -(t.amountMinor + (t.rechargeTaxMinor || 0) + t.feeMinor) : t.type === "transfer" ? -t.feeMinor : 0;
    if (signed) projected.set(t.occurredOn, (projected.get(t.occurredOn) || 0) + signed);
  }
  let running = liquid;
  const cashflow = [...projected.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([dateValue, changeMinor]) => {
    running += changeMinor;
    return { date: dateValue, changeMinor, balanceMinor: running };
  });

  const mapObligations = (rows: Row[]) => rows.map((r) => ({ id: String(r.id), title: String(r.title), concept: String(r.concept || r.title || ""), conceptId: r.concept_id ? String(r.concept_id) : null, budgetCoverageScope: readBudgetCoverageScope(r.budget_coverage_scope), kind: String(r.kind), expectedAmountMinor: Number(r.expected_amount_minor), reservedMinor: Number(r.reserved_minor), accountId: r.account_id ? String(r.account_id) : null, categoryId: r.category_id ? String(r.category_id) : null, spaceId: validSpace(r.space_id) ? String(r.space_id) : null, effectiveSpaceId: effectiveRecordSpace(r), frequency: String(r.frequency), coveredByBudget: Number(r.covered_by_budget) === 1, reserveMonth: String(r.reserve_month || ""), incomePaymentMode: String(r.income_payment_mode || "fixed") === "variable" ? "variable" as const : "fixed" as const, expensePaymentMode: String(r.expense_payment_mode || "fixed") === "variable" ? "variable" as const : "fixed" as const, incomeReliable: r.income_reliable == null ? null : Number(r.income_reliable) === 1, nextDueDate: String(r.next_due_date), active: Number(r.active) === 1, stoppedFromMonth: r.stopped_from_month ? String(r.stopped_from_month) : null, createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || "") }));
  const mapOccurrences = (rows: Row[]) => rows.map((r) => ({ id: String(r.id), obligationId: String(r.obligation_id), dueDate: String(r.due_date), expectedMinor: Number(r.expected_minor), paidMinor: Number(r.paid_minor), status: String(r.status), transactionId: r.transaction_id ? String(r.transaction_id) : null, createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || "") }));
  const projectionContext = financeScopeContext(mapObligations(allSpaceObligationRows), mapOccurrences(allOccurrenceRows), tx, spaceByAccount,
    options.includeAllFinanceSpacesForBackup ? null : selectedSpaceId);
  const visibleTx = selectedSpaceId && !options.includeAllFinanceSpacesForBackup
    ? tx.filter(row => spaceByAccount.get(row.accountId) === selectedSpaceId || !!row.destinationAccountId && spaceByAccount.get(row.destinationAccountId) === selectedSpaceId) : tx;

  return {
    areas: areas.results.map((r) => ({ id: String(r.id), name: String(r.name), color: String(r.color), order: Number(r.order_index) })),
    projects: projects.results.map((r) => ({
      id: String(r.id), areaId: r.area_id ? String(r.area_id) : null, name: String(r.name),
      description: String(r.description || ""), status: String(r.status), startDate: String(r.start_date || ""),
      targetDate: String(r.target_date || ""), budgetMinor: r.budget_minor == null ? null : Number(r.budget_minor),
      spentMinor: projectSpend.get(String(r.id)) || 0,
    })),
    events: events.results.map((r) => ({
      id: String(r.id), title: String(r.title), description: String(r.description || ""), location: String(r.location || ""),
      startDate: String(r.start_date), endDate: String(r.end_date), startTime: String(r.start_time || ""), endTime: String(r.end_time || ""),
      allDay: Number(r.all_day) === 1, timezone: String(r.timezone), status: String(r.status), recurrence: String(r.recurrence),
      recurrenceUntil: String(r.recurrence_until || ""), areaId: r.area_id ? String(r.area_id) : null,
      projectId: r.project_id ? String(r.project_id) : null, linkedTaskId: r.linked_task_id ? String(r.linked_task_id) : null,
      notes: String(r.notes || ""),
    })),
    finance: {
      accounts: accountRows,
      fundFlowAccounting, projectionContext,
      accountBufferSchemaReady, legacySafetyBufferMinor: Number(settings?.safety_buffer_minor || 0),
      spaceAccounts: allSpaceAccountRows.map((row) => ({ id: String(row.id), name: String(row.name), type: String(row.type), bankName: String(row.bank_name || ""), bankId: row.bank_id ? String(row.bank_id) : null, archived: Number(row.archived) === 1, currency: String(row.currency || "DOP") })),
      spaceObligations: allSpaceObligationRows.map((r) => ({ id: String(r.id), title: String(r.title), concept: String(r.concept || r.title || ""), conceptId: r.concept_id ? String(r.concept_id) : null, budgetCoverageScope: readBudgetCoverageScope(r.budget_coverage_scope), kind: String(r.kind), expectedAmountMinor: Number(r.expected_amount_minor), reservedMinor: Number(r.reserved_minor), accountId: r.account_id ? String(r.account_id) : null, categoryId: r.category_id ? String(r.category_id) : null, spaceId: validSpace(r.space_id) ? String(r.space_id) : null, effectiveSpaceId: effectiveRecordSpace(r), frequency: String(r.frequency), coveredByBudget: Number(r.covered_by_budget) === 1, reserveMonth: String(r.reserve_month || ""), incomePaymentMode: String(r.income_payment_mode || "fixed") === "variable" ? "variable" as const : "fixed" as const, expensePaymentMode: String(r.expense_payment_mode || "fixed") === "variable" ? "variable" as const : "fixed" as const, incomeReliable: r.income_reliable == null ? null : Number(r.income_reliable) === 1, nextDueDate: String(r.next_due_date), active: Number(r.active) === 1, stoppedFromMonth: r.stopped_from_month ? String(r.stopped_from_month) : null, createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || "") })),
      spaceGoals: allSpaceGoalRows.map((r) => ({ id: String(r.id), title: String(r.title), targetMinor: Number(r.target_minor), reservedMinor: Number(r.reserved_minor), usedMinor: Number(r.used_minor || 0), targetDate: String(r.target_date || ""), priority: String(r.priority), accountId: r.account_id ? String(r.account_id) : null, categoryId: r.category_id ? String(r.category_id) : null, spaceId: validSpace(r.space_id) ? String(r.space_id) : null, effectiveSpaceId: effectiveRecordSpace(r), coveredByBudget: Number(r.covered_by_budget) === 1, linkedTaskId: r.linked_task_id ? String(r.linked_task_id) : null, linkedProjectId: r.linked_project_id ? String(r.linked_project_id) : null, status: String(r.status), createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || "") })),
      spaceBudgetAllocations: allSpaceBudgetRows.map((row) => ({ id: String(row.id), month: String(row.month), categoryId: String(row.category_id), assignedMinor: Number(row.assigned_minor), concept: String(row.concept || "Asignación base"), allocationDetail: String(row.allocation_detail || ""), allocationType: String(row.allocation_type || "base") === "additional" ? "additional" : "base", conceptId: row.concept_id ? String(row.concept_id) : null, sourceTaskId: row.source_task_id ? String(row.source_task_id) : null, spaceId: row.space_id ? String(row.space_id) : null })),
      banks: bankRows.results.map((row) => ({ id: String(row.id), displayName: String(row.display_name), active: Number(row.active) === 1, transferFees: transferOverrides(row) })),
      spaces: spaceRows.results.map((row) => ({ id: String(row.id), name: String(row.name), active: Number(row.active) === 1, safetyBufferMinor: row.safety_buffer_minor == null ? null : Number(row.safety_buffer_minor), accountIds: accountIdsBySpace.get(String(row.id)) || [] })),
      selectedSpaceId,
      defaultSpaceId: defaultSpaceRow ? String(defaultSpaceRow.id) : null,
      spaceSchemaReady,
      unassignedSpaceCounts,
      categories: categories.results.map((r) => ({ id: String(r.id), name: String(r.name), kind: String(r.kind), color: String(r.color) })),
      concepts: concepts.results.map((r) => ({ id: String(r.id), concept: String(r.concept), active: Number(r.active ?? 1) === 1 })),
      conceptCategories: conceptCategories.results.map((r) => ({ id: String(r.id), conceptId: String(r.concept_id), categoryId: String(r.category_id), active: Number(r.active) === 1 })),
      transactions: visibleTx,
      budgets: computedBudgets,
      budgetAllocations: budgets.results.map((r) => ({ id: String(r.id), month: String(r.month), categoryId: String(r.category_id), assignedMinor: Number(r.assigned_minor), concept: String(r.concept || "Asignación base"), allocationDetail: String(r.allocation_detail || ""), allocationType: String(r.allocation_type || "base") === "additional" ? "additional" : "base", conceptId: r.concept_id ? String(r.concept_id) : null, sourceTaskId: r.source_task_id ? String(r.source_task_id) : null, createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || ""), spaceId: r.space_id ? String(r.space_id) : null })),
      taskBudgetAllocations: taskAllocations.results.map((r) => {
        const budget = allSpaceBudgetRows.find((candidate) => String(candidate.id) === String(r.budget_id));
        return { id: String(r.id), taskId: String(r.task_id), budgetId: String(r.budget_id), amountMinor: Number(r.amount_minor), month: String(budget?.month || ""), categoryId: String(budget?.category_id || ""), conceptId: budget?.concept_id ? String(budget.concept_id) : null, allocationType: String(budget?.allocation_type || "base") === "additional" ? "additional" as const : "base" as const, spaceId: budget?.space_id ? String(budget.space_id) : null };
      }),
      incomeBudgets: incomeBudgetRows,
      obligations: mapObligations(obligations.results),
      occurrences: mapOccurrences(occurrences.results),
      goals: goals.results.map((r) => ({ id: String(r.id), title: String(r.title), targetMinor: Number(r.target_minor), reservedMinor: Number(r.reserved_minor), usedMinor: Number(r.used_minor || 0), targetDate: String(r.target_date || ""), priority: String(r.priority), accountId: r.account_id ? String(r.account_id) : null, categoryId: r.category_id ? String(r.category_id) : null, spaceId: validSpace(r.space_id) ? String(r.space_id) : null, effectiveSpaceId: effectiveRecordSpace(r), coveredByBudget: Number(r.covered_by_budget) === 1, linkedTaskId: r.linked_task_id ? String(r.linked_task_id) : null, linkedProjectId: r.linked_project_id ? String(r.linked_project_id) : null, status: String(r.status), createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || "") })),
      goalEntries: goalEntries.results.map((r) => ({ id: String(r.id), goalId: String(r.goal_id), amountMinor: Number(r.amount_minor), occurredOn: String(r.occurred_on), concept: String(r.concept || ""), note: String(r.note || ""), voidedAt: r.voided_at ? String(r.voided_at) : null, createdAt: String(r.created_at || ""), updatedAt: String(r.updated_at || "") })),
      settings: { currency: String(settings?.currency || "DOP"), timezone: String(settings?.timezone || "America/Santo_Domingo"), safetyBufferMinor: safety, rechargeTaxRateBps: Number(settings?.recharge_tax_rate_bps ?? 20), rechargeSchemaReady: rechargeReady, schemaV18Ready, obligationConceptSchemaReady, distributionSchemaReady, updatedAt: String(settings?.updated_at || ""), ...settingsTransferFees(settings), bankTransferFees: Object.fromEntries(bankRows.results.map((row) => [String(row.id), transferOverrides(row)])) },
      summary: { liquidMinor: liquid, budgetRemainingMinor: commitment.budgetRemainingMinor, obligationReservedMinor: commitment.obligationReservedMinor, goalReservedMinor: commitment.goalReservedMinor, coveredByBudgetMinor: commitment.coveredByBudgetMinor, obligationCoverageMinor: commitment.obligationCoverageMinor, obligationUncoveredMinor: commitment.obligationUncoveredMinor, obligationCoverageUnknownMinor: commitment.obligationCoverageUnknownMinor, committedMinor: commitment.committedMinor, safetyBufferMinor: safety, uncommittedMinor: commitment.uncommittedMinor },
      taskSpend: Object.fromEntries(taskSpend),
      taskSpendByMonth: Object.fromEntries(taskSpendByMonth),
      projectSpend: Object.fromEntries(projectSpend),
      cashflow,
      audits: audits.results.map((r) => ({ id: String(r.id), entityType: String(r.entity_type), entityId: String(r.entity_id), action: String(r.action), metadata: String(r.metadata), occurredAt: String(r.occurred_at) })),
    },
    shopping,
  };
}

async function assertFundTransactionUnlinked(database: DomainDatabase, ownerId: string, transactionId: string) {
  const columns = await database.prepare("PRAGMA table_info(finance_fund_flows)").all<Row>();
  if (!columns.results.length) return;
  const link = await database.prepare("SELECT id FROM finance_fund_flow_links WHERE owner_id=? AND transaction_id=? LIMIT 1").bind(ownerId, transactionId).first<Row>();
  if (link) throw new DomainValidationError("fund_flow_linked", "Desvincula primero el principal mediante una propuesta autorizada de fondos.");
}

async function assertFundAccountUnlinked(database: DomainDatabase, ownerId: string, accountId: string) {
  const columns = await database.prepare("PRAGMA table_info(finance_fund_flows)").all<Row>();
  if (!columns.results.length) return;
  const transactions = await database.prepare("SELECT id FROM finance_transactions WHERE owner_id=? AND account_id=?").bind(ownerId, accountId).all<Row>();
  const ids = new Set(transactions.results.map(row => String(row.id)));
  const links = await database.prepare("SELECT transaction_id FROM finance_fund_flow_links WHERE owner_id=?").bind(ownerId).all<Row>();
  if (links.results.some(row => ids.has(String(row.transaction_id)))) throw new DomainValidationError("fund_flow_linked", "Desvincula primero los fondos de esta cuenta mediante una propuesta autorizada.");
}

async function reconcileFundFlowProposal(ownerId: string, body: Record<string, unknown>) {
  if (!isProposalDomainExecution()) throw new DomainValidationError("proposal_required", "La conciliación de fondos requiere una propuesta MCP autorizada.");
  const database = db();
  const columns = await database.prepare("PRAGMA table_info(finance_fund_flows)").all<Row>();
  if (!columns.results.length) throw new DomainValidationError("migration_required", "Instala el esquema de fondos antes de preparar la propuesta.");
  const existingId = body.id ? text(body.id, "El flujo", true) : null;
  const existing = existingId ? await database.prepare("SELECT * FROM finance_fund_flows WHERE owner_id=? AND id=?").bind(ownerId, existingId).first<Row>() : null;
  if (existingId && !existing) throw new DomainReferenceError("Flujo no encontrado");
  if (existing && String(body.expectedUpdatedAt || "") !== String(existing.updated_at)) throw new DomainValidationError("stale_fund_flow", "El flujo cambió; prepara una nueva revisión.");
  const kind = String(body.kind) as FundFlow["kind"];
  if (kind !== "own_transit" && kind !== "third_party") throw new DomainValidationError("invalid_fund_flow", "Tipo de flujo inválido.");
  const spaceId = text(body.spaceId, "El espacio", true);
  const currency = text(body.currency, "La moneda", true).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new DomainValidationError("invalid_fund_flow", "Moneda inválida.");
  if (existing && (String(existing.kind) !== kind || String(existing.space_id) !== spaceId || String(existing.currency) !== currency)) {
    throw new DomainValidationError("invalid_fund_flow", "El tipo, espacio y moneda de un flujo existente no se cambian.");
  }
  const settings = await database.prepare("SELECT currency FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>();
  if (currency !== String(settings?.currency || "DOP")) throw new DomainValidationError("invalid_fund_flow", "La moneda del flujo debe coincidir con la moneda de los indicadores.");
  const space = await database.prepare("SELECT id FROM finance_spaces WHERE owner_id=? AND id=? AND active=1").bind(ownerId, spaceId).first<Row>();
  if (!space) throw new DomainReferenceError("Espacio financiero activo no encontrado");
  if (!Array.isArray(body.movements) || body.movements.length > 50 || (!existing && !body.movements.length)) {
    throw new DomainValidationError("invalid_fund_flow", "Selecciona hasta 50 movimientos explícitos.");
  }
  const flowId = existingId || uid();
  const requested = (body.movements as Record<string, unknown>[]).map(row => ({
    transactionId: text(row.transactionId, "El movimiento", true), role: String(row.role) as FundFlowLink["role"],
  }));
  if (new Set(requested.map(row => row.transactionId)).size !== requested.length) throw new DomainValidationError("duplicate_fund_link", "Hay movimientos duplicados.");
  const [transactionRows, accountRows, assignmentRows, linkRows, distributions] = await Promise.all([
    database.prepare("SELECT * FROM finance_transactions WHERE owner_id=?").bind(ownerId).all<Row>(),
    database.prepare("SELECT id,currency,type FROM finance_accounts WHERE owner_id=?").bind(ownerId).all<Row>(),
    database.prepare("SELECT account_id,space_id FROM finance_space_accounts WHERE owner_id=?").bind(ownerId).all<Row>(),
    database.prepare("SELECT * FROM finance_fund_flow_links WHERE owner_id=?").bind(ownerId).all<Row>(),
    database.prepare("SELECT transaction_id FROM finance_transaction_distributions WHERE owner_id=?").bind(ownerId).all<Row>(),
  ]);
  const accounts = new Map(accountRows.results.map(row => [String(row.id), row]));
  const spaces = new Map(assignmentRows.results.map(row => [String(row.account_id), String(row.space_id)]));
  const priorLinks = new Map(linkRows.results.map(row => [String(row.transaction_id), row]));
  const distributed = new Set(distributions.results.map(row => String(row.transaction_id)));
  const requestedIds = new Set(requested.map(item => item.transactionId));
  const ledger: FundLedgerTransaction[] = transactionRows.results.map(row => {
    const item = { transactionId: String(row.id) };
    const account = accounts.get(String(row.account_id));
    const prior = priorLinks.get(item.transactionId);
    if (requestedIds.has(item.transactionId) && (!account || account.type === "credit" || row.payment_method === "recharge" || Number(row.recharge_tax_minor || 0) !== 0 ||
        (row.type === "income" && Number(row.fee_minor || 0) !== 0) ||
        (prior && String(prior.flow_id) !== flowId))) throw new DomainValidationError("invalid_fund_link", "El movimiento no es elegible o ya pertenece a otro flujo.");
    return { id: item.transactionId, type: String(row.type), status: String(row.status), amountMinor: Number(row.amount_minor),
      occurredOn: String(row.occurred_on), currency: String(account?.currency || ""), spaceId: spaces.get(String(row.account_id)) || null,
      accountType: String(account?.type || ""), paymentMethod: String(row.payment_method || "standard"),
      rechargeTaxMinor: Number(row.recharge_tax_minor || 0), feeMinor: Number(row.fee_minor || 0),
      obligationOccurrenceId: row.obligation_occurrence_id ? String(row.obligation_occurrence_id) : null,
      taskId: row.task_id ? String(row.task_id) : null, projectId: row.project_id ? String(row.project_id) : null,
      goalId: row.goal_id ? String(row.goal_id) : null, distributions: distributed.has(item.transactionId) ? [true] : [] };
  });
  const flow: FundFlow = { id: flowId, kind, spaceId, currency };
  const stamp = existing ? new Date(Math.max(Date.parse(now()), Date.parse(String(existing.updated_at)) + 1)).toISOString() : now();
  const links: FundFlowLink[] = requested.map(item => ({ ...item, flowId, id: priorLinks.get(item.transactionId) ? String(priorLinks.get(item.transactionId)!.id) : uid() }));
  let result: ReturnType<typeof calculateFundFlows>;
  try {
    const history = ledger.some(row => row.obligationOccurrenceId && requestedIds.has(row.id))
      ? await readFundFlowHistory(async (sql, ...args) => (await database.prepare(sql).bind(...args).all<Row>()).results, ownerId, spaces) : undefined;
    if (ledger.some(row => requestedIds.has(row.id) && row.occurredOn > today() && row.obligationOccurrenceId))
      throw new Error("El pago vinculado aún no es histórico.");
    result = calculateFundFlows([flow], links, ledger, "9999-12-31", history);
  }
  catch (error) { throw new DomainValidationError("invalid_fund_link", error instanceof Error ? error.message : "Vínculos inválidos."); }
  const statements: D1PreparedStatement[] = [];
  if (existing) {
    statements.push(database.prepare("UPDATE finance_fund_flows SET updated_at=? WHERE owner_id=? AND id=?").bind(stamp, ownerId, flowId));
    statements.push(database.prepare("DELETE FROM finance_fund_flow_links WHERE owner_id=? AND flow_id=?").bind(ownerId, flowId));
  } else {
    statements.push(database.prepare("INSERT INTO finance_fund_flows (id,owner_id,kind,currency,space_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(flowId, ownerId, kind, currency, spaceId, stamp, stamp));
  }
  for (const link of links) statements.push(database.prepare("INSERT INTO finance_fund_flow_links (id,owner_id,flow_id,transaction_id,role,created_at) VALUES (?,?,?,?,?,?)")
    .bind(link.id, ownerId, flowId, link.transactionId, link.role, String(priorLinks.get(link.transactionId)?.created_at || stamp)));
  statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)")
    .bind(uid(), ownerId, "fund_flow", flowId, existing ? "links_reconciled" : "created",
      JSON.stringify({ beforeTransactionIds: [...priorLinks.values()].filter(row => row.flow_id === flowId).map(row => row.transaction_id), links, kind, spaceId, currency }), stamp));
  await database.batch(statements);
  return { id: flowId, updatedAt: stamp, ...result };
}

export async function v2Action(ownerId: string, body: Record<string, unknown>, options: { seedPersonalDefaults?: boolean } = {}) {
  const database = db();
  const action = String(body.action || "");
  if (action.startsWith("shopping.")) return shoppingAction(ownerId, body);
  if (action === "finance.fund_flow.reconcile") return reconcileFundFlowProposal(ownerId, body);
  if(action==="finance.transaction.reclassify"&&!isProposalDomainExecution())throw new DomainValidationError("proposal_required","La reclasificación solo puede ejecutarse mediante una propuesta MCP autorizada.");
  if(action!=="finance.transaction.reclassify"&&action!=="backup.restoreV2"&&action!=="backup.validateV2")await ensureDefaults(ownerId, options.seedPersonalDefaults !== false);
  const stamp = now();
  const schemaV18Ready = await financeSchemaV18Ready(database);
  const distributionSchemaReady = await transactionDistributionSchemaReady(database);

  const requireV18 = async () => {
    if (!schemaV18Ready) throw new Error("El esquema financiero v18 debe instalarse mediante la autorización administrativa; no se ejecutó DDL.");
  };
  const validateConceptForCategory = async (categoryId: string, conceptId: string, allowInactiveHistoricalPair = false) => {
    const [category, concept, relation] = await Promise.all([
      database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId, ownerId).first<Row>(),
      database.prepare("SELECT id,concept,active FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId, ownerId).first<Row>(),
      database.prepare("SELECT id,active FROM finance_concept_categories WHERE owner_id=? AND concept_id=? AND category_id=?").bind(ownerId, conceptId, categoryId).first<Row>(),
    ]);
    if (!category || String(category.kind) !== "expense") throw new DomainReferenceError("La partida seleccionada no existe o no es de gastos");
    if (!concept || (!allowInactiveHistoricalPair && Number(concept.active) !== 1)) throw new DomainReferenceError("El concepto no existe o está inactivo");
    if (!relation || (!allowInactiveHistoricalPair && Number(relation.active) !== 1)) throw new DomainReferenceError("El concepto no está habilitado para esta partida");
    return concept;
  };
  const requireDistributions = async () => {
    await requireV18();
    if (!distributionSchemaReady) throw new DomainValidationError("distribution_schema_required", "El esquema de distribuciones no está instalado; no se guardó ningún cambio.");
  };
  const normalizeDistributionLines = async (value: unknown, header: { id: string; type: string; amountMinor: number; categoryId?: string | null; conceptId?: string | null; detail?: string | null; taskId?: string | null; projectId?: string | null; obligationOccurrenceId?: string | null; goalId?: string | null }) => {
    if (!Array.isArray(value)) throw new DomainValidationError("distribution_invalid", "Envía la lista completa de líneas de distribución.");
    const lines: TransactionDistributionLine[] = value.map((raw, index) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new DomainValidationError("distribution_invalid", `La línea ${index + 1} no es válida.`);
      const row = raw as Record<string, unknown>;
      return {
        ...(row.id ? { id: text(row.id, "El identificador de línea", true).slice(0, 160) } : {}),
        categoryId: text(row.categoryId, `La partida de la línea ${index + 1}`, true),
        conceptId: text(row.conceptId, `El concepto de la línea ${index + 1}`, true),
        amountMinor: minor(row.amountMinor, `El importe de la línea ${index + 1}`, false),
        detail: text(row.detail, `El detalle de la línea ${index + 1}`).slice(0, 2000),
        taskId: row.taskId ? text(row.taskId, `La tarea de la línea ${index + 1}`, true) : null,
        projectId: row.projectId ? text(row.projectId, `El proyecto de la línea ${index + 1}`, true) : null,
      };
    });
    try {
      validateExpenseDistribution(header, lines);
    } catch (error) {
      if (error instanceof Error) throw new DomainValidationError("distribution_invalid", error.message);
      throw error;
    }
    for (const line of lines) {
      let keepHistoricalClassification = header.categoryId === line.categoryId && header.conceptId === line.conceptId;
      if (!keepHistoricalClassification && line.id) {
        const previous = await database.prepare("SELECT category_id,concept_id FROM finance_transaction_distributions WHERE id=? AND owner_id=? AND transaction_id=?").bind(line.id, ownerId, header.id).first<Row>();
        keepHistoricalClassification = !!previous && String(previous.category_id) === line.categoryId && String(previous.concept_id) === line.conceptId;
      }
      await validateConceptForCategory(line.categoryId, line.conceptId, keepHistoricalClassification);
      await sharedTask(line.taskId);
      await shared("home_projects", line.projectId);
      if (line.taskId && line.projectId) {
        const task = await database.prepare("SELECT project_id FROM home_tasks WHERE id=? AND user_id=?").bind(line.taskId, domainHomeScope()).first<Row>();
        if (task?.project_id && String(task.project_id) !== line.projectId) throw new DomainValidationError("distribution_task_project_mismatch", "El proyecto de una línea no coincide con el proyecto de su tarea.");
      }
    }
    return lines;
  };

  if (action === "finance.concept.create") {
    await requireV18();
    const concept=text(body.concept,"El concepto",true).replace(/\s+/g," ").trim(), normalized=normalizeConcept(concept);
    const categoryIds=Array.isArray(body.categoryIds)?body.categoryIds.map((value)=>String(value)):[];
    if(new Set(categoryIds).size!==categoryIds.length)throw new Error("La lista de partidas contiene duplicados");
    for(const categoryId of categoryIds){const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();if(!category||String(category.kind)!=="expense")throw new DomainReferenceError("Una partida seleccionada no existe o no es de gastos");}
    const duplicate=await database.prepare("SELECT id FROM finance_concepts WHERE owner_id=? AND normalized=?").bind(ownerId,normalized).first<Row>();
    if(duplicate) throw new Error("Ya existe un concepto con ese nombre; selecciona el existente o corrige su nombre");
    const id=uid();
    const statements:D1PreparedStatement[]=[database.prepare("INSERT INTO finance_concepts (id,owner_id,concept,normalized,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?)").bind(id,ownerId,concept,normalized,stamp,stamp)];
    for(const categoryId of categoryIds)statements.push(database.prepare("INSERT INTO finance_concept_categories (id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?)").bind(uid(),ownerId,id,categoryId,stamp,stamp));
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"concept",id,"created",JSON.stringify({concept,active:true,categoryIds}),stamp));
    await database.batch(statements);
    return {id};
  }
  if (action === "finance.concept.update") {
    await requireV18();
    const id=text(body.id,"El concepto",true), concept=text(body.concept,"El concepto",true).replace(/\s+/g," ").trim(), normalized=normalizeConcept(concept);
    const existing=await database.prepare("SELECT id,concept,normalized FROM finance_concepts WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!existing) throw new DomainReferenceError("Concepto no encontrado");
    const duplicate=await database.prepare("SELECT id FROM finance_concepts WHERE owner_id=? AND normalized=? AND id!=?").bind(ownerId,normalized,id).first<Row>();
    if(duplicate) throw new Error("Ese nombre ya pertenece a otro concepto; los IDs no se fusionan automáticamente");
    const statements:D1PreparedStatement[]=[database.prepare("UPDATE finance_concepts SET concept=?,normalized=?,updated_at=? WHERE id=? AND owner_id=?").bind(concept,normalized,stamp,id,ownerId)];
    const categoryIds=body.categoryIds===undefined?null:Array.isArray(body.categoryIds)?body.categoryIds.map((value)=>String(value)):[];
    if(categoryIds){if(new Set(categoryIds).size!==categoryIds.length)throw new Error("La lista de partidas contiene duplicados");for(const categoryId of categoryIds){const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();if(!category||String(category.kind)!=="expense")throw new DomainReferenceError("Una partida seleccionada no existe o no es de gastos");}
      const current=await database.prepare("SELECT id,category_id,active FROM finance_concept_categories WHERE owner_id=? AND concept_id=?").bind(ownerId,id).all<Row>(),byCategory=new Map(current.results.map((row)=>[String(row.category_id),row]));
      for(const row of current.results){const categoryId=String(row.category_id),active=categoryIds.includes(categoryId)?1:0;if(Number(row.active)!==active)statements.push(database.prepare("UPDATE finance_concept_categories SET active=?,updated_at=? WHERE id=? AND owner_id=?").bind(active,stamp,row.id,ownerId));}
      for(const categoryId of categoryIds)if(!byCategory.has(categoryId))statements.push(database.prepare("INSERT INTO finance_concept_categories (id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?)").bind(uid(),ownerId,id,categoryId,stamp,stamp));
    }
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"concept",id,"updated",JSON.stringify({before:existing.concept,after:concept,stableId:true,activeCategoryIds:categoryIds}),stamp));
    await database.batch(statements);
    return;
  }
  if (action === "finance.concept.set_active") {
    await requireV18();
    const id=text(body.id,"El concepto",true), active=boolean(body.active);
    const existing=await database.prepare("SELECT id,active FROM finance_concepts WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!existing) throw new DomainReferenceError("Concepto no encontrado");
    await database.batch([
      database.prepare("UPDATE finance_concepts SET active=?,updated_at=? WHERE id=? AND owner_id=?").bind(active?1:0,stamp,id,ownerId),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"concept",id,active?"activated":"archived",JSON.stringify({before:Number(existing.active)===1,after:active,historyPreserved:true}),stamp),
    ]);
    return;
  }
  if (action === "finance.concept.relations.set") {
    await requireV18();
    const conceptId=text(body.conceptId,"El concepto",true), requested=Array.isArray(body.categoryIds)?body.categoryIds.map((value)=>String(value)):[];
    if(new Set(requested).size!==requested.length) throw new Error("La lista de partidas contiene duplicados");
    const concept=await database.prepare("SELECT id FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId,ownerId).first<Row>();
    if(!concept) throw new DomainReferenceError("Concepto no encontrado");
    for(const categoryId of requested){const row=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();if(!row||String(row.kind)!=="expense")throw new DomainReferenceError("Una partida seleccionada no existe o no es de gastos");}
    const current=await database.prepare("SELECT id,category_id,active FROM finance_concept_categories WHERE owner_id=? AND concept_id=?").bind(ownerId,conceptId).all<Row>();
    const currentByCategory=new Map(current.results.map((row)=>[String(row.category_id),row]));
    const statements:D1PreparedStatement[]=[];
    for(const row of current.results){const categoryId=String(row.category_id),active=requested.includes(categoryId)?1:0;if(Number(row.active)!==active)statements.push(database.prepare("UPDATE finance_concept_categories SET active=?,updated_at=? WHERE id=? AND owner_id=?").bind(active,stamp,row.id,ownerId));}
    for(const categoryId of requested){if(!currentByCategory.has(categoryId)){const relationId=uid();statements.push(database.prepare("INSERT INTO finance_concept_categories (id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?)").bind(relationId,ownerId,conceptId,categoryId,stamp,stamp));}}
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"concept",conceptId,"category_relations_updated",JSON.stringify({activeCategoryIds:requested,priorRelationshipsPreserved:true}),stamp));
    await database.batch(statements);
    return;
  }
  if (action === "finance.transaction.review_legacy") {
    await requireV18();
    const id=text(body.id,"El movimiento",true), categoryId=text(body.categoryId,"La partida",true), conceptId=text(body.conceptId,"El concepto",true);
    const transaction=await database.prepare("SELECT * FROM finance_transactions WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!transaction||String(transaction.type)!=="expense") throw new DomainReferenceError("Movimiento de gasto no encontrado");
    if(transaction.concept_id) throw new DomainValidationError("transaction_already_classified","Este movimiento ya tiene un concepto; usa finance.transaction.reclassify para cambiar su clasificación mediante una propuesta autorizada.");
    await validateConceptForCategory(categoryId,conceptId);
    const detail=String(body.detail===undefined?(transaction.detail||transaction.description||""):body.detail).trim().slice(0,2000);
    await database.batch([
      database.prepare("UPDATE finance_transactions SET category_id=?,concept_id=?,detail=?,concept_review_status='reviewed',updated_at=? WHERE id=? AND owner_id=? AND concept_id IS NULL").bind(categoryId,conceptId,detail,stamp,id,ownerId),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"transaction",id,"legacy_concept_reviewed",JSON.stringify({oldCategoryId:transaction.category_id||null,newCategoryId:categoryId,conceptId,detail,amountMinor:Number(transaction.amount_minor),legacyDescriptionPreserved:true}),stamp),
    ]);
    return;
  }
  if (action === "finance.transaction.redistribute") {
    await assertFundTransactionUnlinked(database, ownerId, text(body.id, "El movimiento", true));
    await requireDistributions();
    const id = text(body.id, "El movimiento", true);
    const transaction = await database.prepare("SELECT * FROM finance_transactions WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!transaction) throw new DomainReferenceError("Movimiento no encontrado");
    if (String(transaction.type) !== "expense" || String(transaction.status) !== "confirmed") throw new DomainValidationError("transaction_not_reclassifiable", "Solo se pueden distribuir gastos confirmados.");
    if (transaction.obligation_occurrence_id || transaction.goal_id) throw new DomainValidationError("distribution_link_unsupported", "No se puede distribuir un gasto vinculado a una obligación o a una reserva de meta.");
    const expectedUpdatedAt = text(body.expectedUpdatedAt, "La versión del movimiento", true);
    if (body.expectedDistributionRevision === undefined) throw new DomainValidationError("distribution_revision_required", "Indica la revisión de distribución que abriste.");
    const expectedRevision = text(body.expectedDistributionRevision, "La revisión de distribución");
    if (String(transaction.updated_at || "") !== expectedUpdatedAt || String(transaction.distribution_revision || "") !== expectedRevision) {
      throw new DomainValidationError("stale_transaction", "El movimiento cambió desde que abriste esta edición. Recarga el movimiento y revisa la distribución.");
    }
    const existing = await database.prepare("SELECT * FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position,id").bind(ownerId, id).all<Row>();
    const normalized = Array.isArray(body.distributions) && body.distributions.length === 0 ? [] : await normalizeDistributionLines(body.distributions, {
      id, type: String(transaction.type), amountMinor: Number(transaction.amount_minor), categoryId: transaction.category_id ? String(transaction.category_id) : null,
      conceptId: transaction.concept_id ? String(transaction.concept_id) : null, detail: String(transaction.detail || ""),
      taskId: transaction.task_id ? String(transaction.task_id) : null, projectId: transaction.project_id ? String(transaction.project_id) : null,
      obligationOccurrenceId: transaction.obligation_occurrence_id ? String(transaction.obligation_occurrence_id) : null,
      goalId: transaction.goal_id ? String(transaction.goal_id) : null,
    });
    if (!normalized.length && !existing.results.length) return { id, changed: false, lineCount: 0, amountMinor: Number(transaction.amount_minor), totalDebitMinor: Number(transaction.amount_minor) + Number(transaction.recharge_tax_minor || 0) + Number(transaction.fee_minor || 0) };
    const existingById = new Map(existing.results.map((row) => [String(row.id), row]));
    for (const line of normalized) if (line.id && !existingById.has(line.id)) throw new DomainReferenceError("Una línea seleccionada no pertenece a este movimiento");
    const stamp = new Date(Math.max(Date.parse(now()), Date.parse(expectedUpdatedAt) + 1)).toISOString();
    const revision = uid();
    const persisted = normalized.map((line, position) => ({ ...line, id: line.id || uid(), position }));
    const keep = new Set(persisted.filter((line) => existingById.has(line.id)).map((line) => line.id));
    const statements: D1PreparedStatement[] = [database.prepare("UPDATE finance_transactions SET concept_review_status='reviewed',updated_at=?,distribution_revision=? WHERE id=? AND owner_id=? AND type='expense' AND status='confirmed' AND updated_at=? AND distribution_revision=?")
      .bind(stamp, revision, id, ownerId, expectedUpdatedAt, expectedRevision)];
    if (existing.results.length) {
      const removal = existing.results.map((row) => String(row.id)).filter((lineId) => !keep.has(lineId));
      if (removal.length) statements.push(database.prepare("DELETE FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? AND id IN (SELECT value FROM json_each(?)) AND EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)")
        .bind(ownerId, id, JSON.stringify(removal), id, ownerId, revision));
    }
    for (const line of persisted) {
      if (existingById.has(line.id)) {
        statements.push(database.prepare("UPDATE finance_transaction_distributions SET category_id=?,concept_id=?,amount_minor=?,detail=?,position=?,task_id=?,project_id=?,updated_at=? WHERE id=? AND owner_id=? AND transaction_id=? AND EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)")
          .bind(line.categoryId, line.conceptId, line.amountMinor, line.detail || "", line.position, line.taskId || null, line.projectId || null, stamp, line.id, ownerId, id, id, ownerId, revision));
      } else {
        statements.push(database.prepare("INSERT INTO finance_transaction_distributions (id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,project_id,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)")
          .bind(line.id, ownerId, id, line.categoryId, line.conceptId, line.amountMinor, line.detail || "", line.position, line.taskId || null, line.projectId || null, stamp, stamp, id, ownerId, revision));
      }
    }
    const before = existing.results.length ? existing.results.map((row) => ({ id: String(row.id), categoryId: String(row.category_id), conceptId: String(row.concept_id), amountMinor: Number(row.amount_minor), taskId: row.task_id ? String(row.task_id) : null, projectId: row.project_id ? String(row.project_id) : null })) : [{ id: `${id}:implicit`, categoryId: transaction.category_id ? String(transaction.category_id) : null, conceptId: transaction.concept_id ? String(transaction.concept_id) : null, amountMinor: Number(transaction.amount_minor), taskId: transaction.task_id ? String(transaction.task_id) : null, projectId: transaction.project_id ? String(transaction.project_id) : null }];
    const after = persisted.map(({ id: lineId, categoryId, conceptId, amountMinor, taskId, projectId }) => ({ id: lineId, categoryId, conceptId, amountMinor, taskId: taskId || null, projectId: projectId || null }));
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)")
      .bind(uid(), ownerId, "transaction", id, "distribution_replaced", JSON.stringify({ amountMinor: Number(transaction.amount_minor), totalDebitMinor: Number(transaction.amount_minor) + Number(transaction.recharge_tax_minor || 0) + Number(transaction.fee_minor || 0), before, after, bankFieldsPreserved: true, headerClassificationAndLinksPreserved: true, taxKeepsHeaderClassification: true }), stamp, id, ownerId, revision));
    await database.batch(statements);
    const committed = await database.prepare("SELECT id FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=? AND updated_at=?").bind(id, ownerId, revision, stamp).first<Row>();
    if (!committed) throw new DomainValidationError("stale_transaction", "El movimiento cambió durante la operación; ninguna parte de la distribución fue aplicada.");
    return { id, changed: true, lineCount: persisted.length, amountMinor: Number(transaction.amount_minor), totalDebitMinor: Number(transaction.amount_minor) + Number(transaction.recharge_tax_minor || 0) + Number(transaction.fee_minor || 0) };
  }
  if (action === "finance.transaction.reclassify") {
    await requireV18();
    const id=text(body.id,"El movimiento",true),conceptId=text(body.conceptId,"El concepto",true);
    const transaction=await database.prepare("SELECT * FROM finance_transactions WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!transaction)throw new DomainReferenceError("Movimiento no encontrado");
    if (distributionSchemaReady && (await database.prepare("SELECT id FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? LIMIT 1").bind(ownerId,id).first<Row>())) throw new DomainValidationError("distribution_action_required", "Este movimiento ya está distribuido; usa finance.transaction.redistribute para reemplazar sus líneas sin cambiar el débito.");
    if(String(transaction.type)!=="expense"||String(transaction.status)!=="confirmed")throw new DomainValidationError("transaction_not_reclassifiable","Solo se pueden reclasificar gastos confirmados.");
    const categoryId=body.categoryId===undefined?String(transaction.category_id||""):text(body.categoryId,"La partida",true);
    if(!categoryId)throw new DomainValidationError("category_type_mismatch","Selecciona una partida de gastos para este concepto.");
    const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
    if(!category)throw new DomainReferenceError("Partida no encontrada");
    if(String(category.kind)!=="expense")throw new DomainValidationError("category_type_mismatch","La categoría seleccionada no corresponde al tipo de movimiento.");
    const concept=await database.prepare("SELECT id,active FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId,ownerId).first<Row>();
    if(!concept)throw new DomainReferenceError("Concepto no encontrado");
    if(Number(concept.active)!==1)throw new DomainValidationError("concept_not_assignable","El concepto está archivado y no puede asignarse a movimientos.");
    const relation=await database.prepare("SELECT active FROM finance_concept_categories WHERE owner_id=? AND concept_id=? AND category_id=?").bind(ownerId,conceptId,categoryId).first<Row>();
    if(!relation||Number(relation.active)!==1)throw new DomainValidationError("concept_not_assignable","El concepto no está habilitado para la partida seleccionada.");
    const oldDetail=String(transaction.detail??""),detail=body.detail===undefined?oldDetail:text(body.detail,"El detalle").slice(0,2000);
    const oldCategoryId=transaction.category_id?String(transaction.category_id):null,oldConceptId=transaction.concept_id?String(transaction.concept_id):null;
    if(oldCategoryId===categoryId&&oldConceptId===conceptId&&oldDetail===detail&&String(transaction.concept_review_status)==="reviewed")return {id,changed:false};
    await database.batch([
      database.prepare("UPDATE finance_transactions SET category_id=?,concept_id=?,detail=?,concept_review_status='reviewed',updated_at=? WHERE id=? AND owner_id=? AND type='expense' AND status='confirmed'").bind(categoryId,conceptId,detail,stamp,id,ownerId),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"transaction",id,"reclassified",JSON.stringify({before:{categoryId:oldCategoryId,conceptId:oldConceptId,detail:oldDetail,conceptReviewStatus:String(transaction.concept_review_status)},after:{categoryId,conceptId,detail,conceptReviewStatus:"reviewed"},amountMinorInvariant:Number(transaction.amount_minor),linksPreserved:{taskId:transaction.task_id||null,projectId:transaction.project_id||null,obligationOccurrenceId:transaction.obligation_occurrence_id||null,goalId:transaction.goal_id||null}}),stamp),
    ]);
    return {id,changed:true};
  }
  if (action === "finance.budget.review_legacy") {
    await requireV18();
    const id=text(body.id,"La asignación",true), conceptId=text(body.conceptId,"El concepto",true);
    const budgetRow=await database.prepare("SELECT * FROM finance_budgets WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!budgetRow) throw new DomainReferenceError("Asignación presupuestaria no encontrada");
    if(budgetRow.concept_id) throw new Error("Esta asignación ya tiene un concepto identificado");
    await validateConceptForCategory(String(budgetRow.category_id),conceptId);
    await database.batch([
      database.prepare("UPDATE finance_budgets SET concept_id=?,updated_at=? WHERE id=? AND owner_id=? AND concept_id IS NULL").bind(conceptId,stamp,id,ownerId),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"legacy_concept_reviewed",JSON.stringify({month:budgetRow.month,categoryId:budgetRow.category_id,conceptId,assignedMinor:Number(budgetRow.assigned_minor),textPreserved:true}),stamp),
    ]);
    return;
  }

  const taskBudgetSnapshot = async (taskId: string) => {
    const workspaceReady=await financeWorkspaceSchemaReady(database);
    const task=await database.prepare(`SELECT id,user_id,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,${workspaceReady ? "finance_space_id" : "NULL AS finance_space_id"} FROM home_tasks WHERE id=? AND user_id=?`).bind(taskId,domainHomeScope()).first<Row>();
    if(!task) throw new DomainReferenceError("La tarea no existe o no está disponible");
    const financialTask={
      id:taskId,scheduledDate:String(task.scheduled_date||""),estimatedExpenseMinor:task.estimated_expense_minor==null?null:Number(task.estimated_expense_minor),
      expenseCategoryId:task.expense_category_id?String(task.expense_category_id):null,
      expenseConceptId:task.expense_concept_id?String(task.expense_concept_id):null,
      financeSpaceId:task.finance_space_id?String(task.finance_space_id):null,
      expenseAdjustmentPending:Number(task.expense_adjustment_pending)===1,
    };
    const [allocationsForTask,linkRows,spendByMonth]=await Promise.all([
      taskBudgetPlanLinks(database,ownerId,taskId),
      database.prepare("SELECT id,task_id,budget_id,amount_minor FROM finance_task_budget_allocations WHERE owner_id=? AND task_id=?").bind(ownerId,taskId).all<Row>(),
      taskBudgetSpendByMonth(database,ownerId,taskId),
    ]);
    if(linkRows.results.length!==allocationsForTask.length)throw new DomainReferenceError("Una asignación presupuestaria vinculada ya no tiene una partida disponible");
    const budgetIds=[...new Set(allocationsForTask.map((link)=>link.budgetId))];
    const budgetRows=budgetIds.length
      ? await database.prepare("SELECT * FROM finance_budgets WHERE owner_id=? AND id IN (SELECT value FROM json_each(?))").bind(ownerId,JSON.stringify(budgetIds)).all<Row>()
      : {results:[] as Row[]};
    const budgetMap=new Map(budgetRows.results.map((row)=>[String(row.id),row]));
    if(budgetMap.size!==budgetIds.length)throw new DomainReferenceError("Una asignación presupuestaria vinculada ya no existe");
    const spendByMonthRecord=Object.fromEntries([...spendByMonth].map(([month,amount])=>[`${taskId}|${month}`,amount]));
    const spentMinor=[...spendByMonth.values()].reduce((sum,amount)=>sum+amount,0);
    const summary=deriveTaskFinancialSummary({task:financialTask,allocations:allocationsForTask,taskSpendMinor:spentMinor,taskSpendByMonth:spendByMonthRecord});
    const adjustmentPending=taskBudgetAdjustmentPending(financialTask,allocationsForTask,{deriveFromLinks:false});
    const unbudgetedByMonth=new Map<string,number>();
    if(summary.period&&(summary.uncoveredEstimateMinor||0)>0)unbudgetedByMonth.set(summary.period,summary.uncoveredEstimateMinor||0);
    for(const item of summary.executionCoverageByMonth)if(item.uncoveredMinor>0)unbudgetedByMonth.set(item.month,(unbudgetedByMonth.get(item.month)||0)+item.uncoveredMinor);
    return {task,adjustmentPending,spentMinor,spendByMonth,links:linkRows.results,budgets:budgetMap,estimateMinor:task.estimated_expense_minor==null?null:Number(task.estimated_expense_minor),remainingMinor:summary.estimatedRemainderMinor,coveredMinor:summary.effectiveCoveredMinor,unbudgetedByMonth};
  };

  if (action === "finance.task_budget.incorporate") {
    await requireV18();
    const taskId=text(body.taskId,"La tarea",true),month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true),conceptId=text(body.conceptId,"El concepto",true);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
    const portion=minor(body.amountMinor,"La porción presupuestada",false),snapshot=await taskBudgetSnapshot(taskId);
    if(snapshot.adjustmentPending)throw new Error("Revisa primero las asignaciones del mes anterior; no se incorporó presupuesto");
    const requestedCategory=snapshot.task.expense_category_id?String(snapshot.task.expense_category_id):categoryId;
    const requestedConcept=snapshot.task.expense_concept_id?String(snapshot.task.expense_concept_id):conceptId;
    if(requestedCategory!==categoryId||requestedConcept!==conceptId)throw new Error("La partida o concepto no coincide con la planificación actual de la tarea; guarda y revisa primero ese cambio");
    await validateConceptForCategory(categoryId,conceptId);
    const suppliedBudgetId=body.budgetId?text(body.budgetId,"La asignación",true):null;
    const suppliedBudget=suppliedBudgetId?await database.prepare("SELECT space_id FROM finance_budgets WHERE id=? AND owner_id=?").bind(suppliedBudgetId,ownerId).first<Row>():null;
    if(suppliedBudgetId&&!suppliedBudget)throw new DomainReferenceError("La asignación presupuestaria no existe o no está disponible");
    const targetSpaceId=(await financeWorkspaceSchemaReady(database))?await financeBudgetSpaceId(database,ownerId,body.spaceId,suppliedBudget?.space_id??undefined):null;
    const existingTaskSpaceId=snapshot.task.finance_space_id?String(snapshot.task.finance_space_id):null;
    const workspaceReady=await financeWorkspaceSchemaReady(database);
    if(workspaceReady&&existingTaskSpaceId&&existingTaskSpaceId!==targetSpaceId)throw new DomainValidationError("task_budget_space_mismatch","La asignación seleccionada pertenece a otro espacio financiero. Conserva el espacio configurado en la tarea o revisa sus relaciones explícitamente.");
    if(workspaceReady&&!existingTaskSpaceId&&snapshot.links.length&&snapshot.links.some((link)=>String(snapshot.budgets.get(String(link.budget_id))?.space_id||"")!==String(targetSpaceId||"")))throw new DomainValidationError("task_budget_historical_space_mismatch","La tarea conserva asignaciones de otro espacio o sin espacio. Revísalas explícitamente antes de incorporar cobertura.");
    const legacyBudgetId=await deterministicTaskBudgetId(ownerId,taskId,month,categoryId,conceptId);
    const legacyBudget=targetSpaceId?await database.prepare("SELECT space_id FROM finance_budgets WHERE id=? AND owner_id=?").bind(legacyBudgetId,ownerId).first<Row>():null;
    const budgetId=suppliedBudgetId|| (legacyBudget && String(legacyBudget.space_id)===String(targetSpaceId)?legacyBudgetId:await deterministicTaskBudgetId(ownerId,taskId,month,categoryId,conceptId,targetSpaceId));
    const existingBudget=await database.prepare("SELECT * FROM finance_budgets WHERE id=? AND owner_id=?").bind(budgetId,ownerId).first<Row>();
    if(existingBudget && workspaceReady && String(existingBudget.space_id||"")!==String(targetSpaceId||"")) throw new Error("La asignación pertenece a otro espacio financiero");
    const link=snapshot.links.find((row)=>String(row.budget_id)===budgetId);
    const priorPortion=Number(link?.amount_minor||0);
    if(portion<priorPortion)throw new Error("La incorporación no puede reducir una porción ya presupuestada; usa la revisión explícita de la tarea");
    const additional=Math.max(0,portion-priorPortion);
    const availableForMonth=snapshot.unbudgetedByMonth.get(month)||0;
    if(additional>availableForMonth)throw new DomainValidationError("task_budget_coverage_exceeds_shortfall","La porción supera el gasto ejecutado sin cobertura y el saldo estimado pendiente de ese período.");
    const statements:D1PreparedStatement[]=[];
    if(existingBudget){
      const categoryWideBase=String(existingBudget.allocation_type||"base")==="base"&&existingBudget.concept_id==null;
      if(String(existingBudget.month)!==month||String(existingBudget.category_id)!==categoryId||(!categoryWideBase&&String(existingBudget.concept_id||"")!==conceptId))throw new Error("La asignación existente no coincide por ID con el mes, partida y clasificación elegidos");
      const budgetLinks=await database.prepare("SELECT task_id,amount_minor FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").bind(ownerId,budgetId).all<Row>();
      const otherPortions=budgetLinks.results.filter((row)=>String(row.task_id)!==taskId).reduce((sum,row)=>sum+Number(row.amount_minor||0),0);
      if(otherPortions+portion>Number(existingBudget.assigned_minor||0))throw new DomainValidationError("task_budget_existing_coverage_insufficient","La porción supera el importe que ya está asignado en esa partida. No se aumentó el presupuesto; amplía la partida mediante una operación explícita si corresponde.");
      if(link)statements.push(database.prepare("UPDATE finance_task_budget_allocations SET amount_minor=?,updated_at=? WHERE id=? AND owner_id=? AND task_id=? AND budget_id=?").bind(portion,stamp,link.id,ownerId,taskId,budgetId));
      else statements.push(database.prepare("INSERT INTO finance_task_budget_allocations (id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,taskId,budgetId,portion,stamp,stamp));
    }else{
      const legacyConcept=String((await database.prepare("SELECT concept FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId,ownerId).first<Row>())?.concept||"");
      statements.push(workspaceReady
        ? database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").bind(budgetId,ownerId,month,categoryId,portion,targetSpaceId,legacyConcept,conceptId,taskId,"additional",stamp,stamp)
        : database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(budgetId,ownerId,month,categoryId,portion,legacyConcept,conceptId,taskId,"additional",stamp,stamp));
      statements.push(database.prepare("INSERT INTO finance_task_budget_allocations (id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,taskId,budgetId,portion,stamp,stamp));
    }
    if(!snapshot.task.expense_category_id||!snapshot.task.expense_concept_id){statements.push(database.prepare("UPDATE home_tasks SET expense_category_id=?,expense_concept_id=?,updated_at=? WHERE id=? AND user_id=?").bind(categoryId,conceptId,stamp,taskId,domainHomeScope()));}
    if(workspaceReady&&!existingTaskSpaceId)statements.push(database.prepare("UPDATE home_tasks SET finance_space_id=?,updated_at=? WHERE id=? AND user_id=? AND finance_space_id IS NULL").bind(targetSpaceId,stamp,taskId,domainHomeScope()));
    if(link&&portion===priorPortion&&snapshot.task.expense_category_id&&snapshot.task.expense_concept_id)return {id:budgetId};
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"task_budget_allocation",budgetId,"incorporated",JSON.stringify({taskId,budgetId,month,categoryId,conceptId,spaceId:targetSpaceId,portionMinor:portion,estimateMinor:snapshot.estimateMinor,spentMinor:snapshot.spentMinor,priorPortionMinor:priorPortion,idBound:true}),stamp));
    await database.batch(statements);
    return {id:budgetId};
  }
  if (action === "finance.task_budget.adjust") {
    await requireV18();
    const taskId=text(body.taskId,"La tarea",true),snapshot=await taskBudgetSnapshot(taskId),adjustments=Array.isArray(body.adjustments)?body.adjustments as Array<Record<string,unknown>>:[];
    const supplied=new Map(adjustments.map((item)=>[text(item.allocationId,"La relación de asignación",true),minor(item.amountMinor,"La porción presupuestada")]));
    if(supplied.size!==adjustments.length)throw new DomainValidationError("task_budget_duplicate_allocation","La revisión contiene una relación repetida; presenta cada asignación una sola vez.");
    if(supplied.size!==snapshot.links.length||snapshot.links.some((row)=>!supplied.has(String(row.id))))throw new DomainValidationError("task_budget_adjustment_incomplete","La revisión debe incluir todas las porciones presupuestarias vinculadas a la tarea.");
    const sumsByMonth=new Map<string,number>(),spentByMonth=snapshot.spendByMonth;
    const budgetAmounts=new Map<string,{row:Row; desired:number; other:number}>();
    const budgetIds=[...new Set(snapshot.links.map((link)=>String(link.budget_id)))];
    const sharedRows=budgetIds.length
      ? await database.prepare("SELECT budget_id,task_id,amount_minor FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id IN (SELECT value FROM json_each(?))").bind(ownerId,JSON.stringify(budgetIds)).all<Row>()
      : {results:[] as Row[]};
    const linksByBudget=new Map<string,Row[]>();
    for(const row of sharedRows.results){const key=String(row.budget_id),rows=linksByBudget.get(key)||[];rows.push(row);linksByBudget.set(key,rows);}
    for(const link of snapshot.links){
      const budget=snapshot.budgets.get(String(link.budget_id));if(!budget)throw new DomainReferenceError("Una asignación vinculada ya no existe");
      const desired=supplied.get(String(link.id))!,month=String(budget.month),budgetId=String(budget.id);
      sumsByMonth.set(month,(sumsByMonth.get(month)||0)+desired);
      const current=budgetAmounts.get(budgetId)||{row:budget,desired:0,other:0};current.desired+=desired;budgetAmounts.set(budgetId,current);
      current.other=(linksByBudget.get(budgetId)||[]).filter((row)=>String(row.task_id)!==taskId).reduce((sum,row)=>sum+Number(row.amount_minor||0),0);
    }
    for(const [month,spent] of spentByMonth)if((sumsByMonth.get(month)||0)<spent)throw new DomainValidationError("task_budget_below_confirmed_spend",`La asignación de ${month} no puede quedar por debajo del gasto confirmado vinculado (${spent} centavos). Aumenta una porción existente o incorpora cobertura para ese mes.`);
    for(const item of budgetAmounts.values()){
      const budgetTotal=Number(item.row.assigned_minor||0);
      if(item.other+item.desired>budgetTotal)throw new DomainValidationError("task_budget_exceeds_budget",`La porción propuesta supera el presupuesto ya asignado en ${String(item.row.month)}; amplía primero la partida o reduce la porción.`);
    }
    const statements:D1PreparedStatement[]=[];
    const adjustmentJson=JSON.stringify([...supplied].map(([allocationId,amountMinor])=>({allocationId,amountMinor})));
    if(supplied.size)statements.push(database.prepare("UPDATE finance_task_budget_allocations SET amount_minor=(SELECT CAST(json_extract(item.value,'$.amountMinor') AS INTEGER) FROM json_each(?) AS item WHERE json_extract(item.value,'$.allocationId')=finance_task_budget_allocations.id LIMIT 1),updated_at=? WHERE owner_id=? AND task_id=? AND id IN (SELECT json_extract(value,'$.allocationId') FROM json_each(?))").bind(adjustmentJson,stamp,ownerId,taskId,adjustmentJson));
    statements.push(database.prepare("UPDATE home_tasks SET expense_adjustment_pending=0,updated_at=? WHERE id=? AND user_id=?").bind(stamp,taskId,domainHomeScope()));
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"task_budget_allocation",taskId,"adjusted",JSON.stringify({adjustments:adjustments.map((item)=>({allocationId:item.allocationId,amountMinor:item.amountMinor})),spentMinor:snapshot.spentMinor,estimateMinor:snapshot.estimateMinor,budgetTotalsPreserved:true,sharedAssignmentRowsPreserved:true}),stamp));
    await database.batch(statements);
    return;
  }

  if (action === "area.create") {
    const id = uid();
    const name = text(body.name, "El nombre", true);
    const count = await database.prepare("SELECT COUNT(*) total FROM home_areas WHERE scope_id=?").bind(domainHomeScope()).first<{ total: number }>();
    await database.prepare("INSERT INTO home_areas (id,scope_id,name,color,order_index,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id, domainHomeScope(), name, text(body.color, "El color") || "#2463eb", Number(count?.total || 0), stamp, stamp).run();
    return { id };
  }
  if (action === "area.update") {
    const id = text(body.id, "El área", true);
    await shared("home_areas", id);
    await database.prepare("UPDATE home_areas SET name=?,color=?,updated_at=? WHERE id=? AND scope_id=?")
      .bind(text(body.name, "El nombre", true), text(body.color, "El color") || "#2463eb", stamp, id, domainHomeScope()).run();
    await audit(ownerId, "area", id, "updated", { name: body.name });
    return;
  }
  if (action === "project.create") {
    const id = uid();
    const name = text(body.name, "El nombre", true);
    const startDate = date(body.startDate, "La fecha de inicio");
    const targetDate = date(body.targetDate, "La fecha objetivo");
    if (startDate && targetDate && startDate > targetDate) throw new Error("La fecha objetivo debe ser posterior al inicio");
    await shared("home_areas",body.areaId);
    await database.prepare("INSERT INTO home_projects (id,scope_id,area_id,name,description,status,start_date,target_date,budget_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .bind(id, domainHomeScope(), body.areaId || null, name, text(body.description, "La descripción"), "active", startDate, targetDate, body.budgetMinor == null ? null : minor(body.budgetMinor, "El presupuesto"), stamp, stamp).run();
    return { id };
  }
  if (action === "project.update") {
    const id = text(body.id, "El proyecto", true);
    const row = await database.prepare("SELECT id,budget_minor FROM home_projects WHERE id=? AND scope_id=?").bind(id, domainHomeScope()).first<Record<string, unknown>>();
    if (!row) throw new DomainReferenceError("Proyecto no encontrado");
    await shared("home_areas",body.areaId);
    const startDate = date(body.startDate, "El inicio");
    const targetDate = date(body.targetDate, "La fecha objetivo");
    const status = ["active", "paused", "completed"].includes(String(body.status)) ? String(body.status) : "active";
    if (startDate && targetDate && startDate > targetDate) throw new Error("La fecha objetivo debe ser posterior al inicio");
    const budgetMinor = body.budgetMinor === undefined ? row.budget_minor : body.budgetMinor == null ? null : minor(body.budgetMinor, "El presupuesto");
    await database.prepare("UPDATE home_projects SET area_id=?,name=?,description=?,status=?,start_date=?,target_date=?,budget_minor=?,updated_at=? WHERE id=? AND scope_id=?")
      .bind(body.areaId || null, text(body.name, "El nombre", true), text(body.description, "La descripción"), status, startDate, targetDate, budgetMinor, stamp, id, domainHomeScope()).run();
    await audit(ownerId, "project", id, "updated", { name: body.name, status });
    return;
  }
  if (action === "event.create" || action === "event.update") {
    const startDate = date(body.startDate, "La fecha de inicio", true);
    const endDate = date(body.endDate || body.startDate, "La fecha final", true);
    const allDay = boolean(body.allDay);
    const startTime = allDay ? "" : time(body.startTime, "La hora de inicio");
    const endTime = allDay ? "" : time(body.endTime, "La hora final");
    if (endDate < startDate || (endDate === startDate && startTime && endTime && endTime <= startTime)) throw new Error("El final del evento debe ser posterior al inicio");
    const recurrence = ["none", "daily", "weekly", "monthly", "yearly"].includes(String(body.recurrence)) ? String(body.recurrence) : "none";
    const recurrenceUntil = date(body.recurrenceUntil, "El fin de recurrencia");
    if (recurrence !== "none" && recurrenceUntil && recurrenceUntil < startDate) throw new Error("La recurrencia no puede terminar antes del inicio");
    await shared("home_areas",body.areaId); await shared("home_projects",body.projectId); await sharedTask(body.linkedTaskId);
    if (action === "event.create") {
      const id = uid();
      await database.prepare("INSERT INTO calendar_events (id,owner_id,title,description,location,start_date,end_date,start_time,end_time,all_day,timezone,status,recurrence,recurrence_until,area_id,project_id,linked_task_id,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(id, ownerId, text(body.title, "El título", true), text(body.description, "La descripción"), text(body.location, "La ubicación"), startDate, endDate, startTime, endTime, allDay ? 1 : 0, text(body.timezone, "La zona horaria") || "America/Santo_Domingo", "scheduled", recurrence, date(body.recurrenceUntil, "El fin de recurrencia"), body.areaId || null, body.projectId || null, body.linkedTaskId || null, text(body.notes, "Las notas"), stamp, stamp).run();
      await audit(ownerId, "event", id, "created");
      return { id };
    } else {
      const id = text(body.id, "El evento", true);
      await owned("calendar_events", id, ownerId);
      await database.prepare("UPDATE calendar_events SET title=?,description=?,location=?,start_date=?,end_date=?,start_time=?,end_time=?,all_day=?,timezone=?,status=?,recurrence=?,recurrence_until=?,area_id=?,project_id=?,linked_task_id=?,notes=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(text(body.title, "El título", true), text(body.description, "La descripción"), text(body.location, "La ubicación"), startDate, endDate, startTime, endTime, allDay ? 1 : 0, text(body.timezone, "La zona horaria") || "America/Santo_Domingo", text(body.status, "El estado") || "scheduled", recurrence, date(body.recurrenceUntil, "El fin de recurrencia"), body.areaId || null, body.projectId || null, body.linkedTaskId || null, text(body.notes, "Las notas"), stamp, id, ownerId).run();
      await audit(ownerId, "event", id, "updated");
    }
    return;
  }
  if (action === "event.cancel") {
    const id = text(body.id, "El evento", true);
    await owned("calendar_events", id, ownerId);
    await database.prepare("UPDATE calendar_events SET status='cancelled',updated_at=? WHERE id=? AND owner_id=?").bind(stamp, id, ownerId).run();
    await audit(ownerId, "event", id, "cancelled");
    return;
  }
  if (action === "finance.account.create") {
    const id = uid();
    const type = ["bank", "cash", "savings", "credit"].includes(String(body.type)) ? String(body.type) : "bank";
    const openingBalanceDate = date(body.openingBalanceDate, "La fecha de corte", true);
    if (openingBalanceDate > today()) throw new Error("La fecha de corte no puede estar en el futuro");
    let bankName = text(body.bankName, "El banco");
    const bankId = body.bankId ? text(body.bankId, "El banco", true) : null;
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    if (bankId && !workspaceReady) throw new DomainValidationError("finance_workspace_schema_required", "Instala el esquema aditivo de bancos antes de asociar una cuenta.");
    if (bankId) {
      const bank = await database.prepare("SELECT display_name FROM finance_banks WHERE id=? AND owner_id=? AND active=1").bind(bankId, ownerId).first<Row>();
      if (!bank) throw new DomainReferenceError("El banco seleccionado no existe o está archivado.");
      bankName = String(bank.display_name);
    }
    const bufferReady = await tableHasColumn(database, "finance_accounts", "safety_buffer_minor");
    if (body.safetyBufferMinor != null && !bufferReady) throw new DomainValidationError("finance_buffer_schema_required", "Instala el esquema del colchón por cuenta.");
    const accountBuffer = body.safetyBufferMinor == null ? null : minor(body.safetyBufferMinor, "El colchón de la cuenta");
    const base = "INSERT INTO finance_accounts (id,owner_id,name,type,bank_name,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at";
    if (workspaceReady) {
      const spaceId = await accountCreationSpace(database, ownerId, body.spaceId);
      await database.batch([
        database.prepare(`${base},bank_id${bufferReady ? ",safety_buffer_minor" : ""}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?${bufferReady ? ",?" : ""})`).bind(id, ownerId, text(body.name, "El nombre", true), type, bankName, "DOP", minor(body.openingBalanceMinor, "El saldo inicial"), openingBalanceDate, 0, stamp, stamp, bankId, ...(bufferReady ? [accountBuffer] : [])),
        database.prepare("INSERT INTO finance_space_accounts (id,owner_id,space_id,account_id,created_at) VALUES (?,?,?,?,?)").bind(uid(), ownerId, spaceId, id, stamp),
      ]);
    }
    else await database.prepare(`${base}) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, ownerId, text(body.name, "El nombre", true), type, bankName, "DOP", minor(body.openingBalanceMinor, "El saldo inicial"), openingBalanceDate, 0, stamp, stamp).run();
    await audit(ownerId, "account", id, "created", { openingBalanceMinor: body.openingBalanceMinor });
    return { id: id };
  }
  if (action === "finance.account.update") {
    const id = text(body.id, "La cuenta", true);
    const account = await database.prepare("SELECT * FROM finance_accounts WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!account) throw new DomainReferenceError("Cuenta no encontrada");
    const type = ["bank", "cash", "savings", "credit"].includes(String(body.type)) ? String(body.type) : "bank";
    if (type !== String(account.type)) await assertFundAccountUnlinked(database, ownerId, id);
    let bankName = body.bankName === undefined ? String(account.bank_name || "") : text(body.bankName, "El banco");
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    if (body.bankId !== undefined && !workspaceReady) throw new DomainValidationError("finance_workspace_schema_required", "Instala el esquema aditivo de bancos antes de asociar una cuenta.");
    const bankId = body.bankId === undefined ? null : body.bankId ? text(body.bankId, "El banco", true) : null;
    if (bankId) {
      const bank = await database.prepare("SELECT display_name FROM finance_banks WHERE id=? AND owner_id=? AND active=1").bind(bankId, ownerId).first<Row>();
      if (!bank) throw new DomainReferenceError("El banco seleccionado no existe o está archivado.");
      bankName = String(bank.display_name);
    }
    const accountUpdate = workspaceReady && body.bankId !== undefined
      ? database.prepare("UPDATE finance_accounts SET name=?,type=?,bank_name=?,bank_id=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(text(body.name, "El nombre", true), type, bankName, bankId, stamp, id, ownerId)
      : database.prepare("UPDATE finance_accounts SET name=?,type=?,bank_name=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(text(body.name, "El nombre", true), type, bankName, stamp, id, ownerId);
    if (workspaceReady) {
      // Freeze the account identity on legacy movements immediately before
      // changing it. Existing snapshots always win, so later edits cannot
      // rewrite the historical bank/account used by an earlier transaction.
      const historicalBankId = await bankIdForAccount(database, ownerId, account);
      await database.batch([
        database.prepare("UPDATE finance_transactions SET source_account_name_snapshot=COALESCE(NULLIF(source_account_name_snapshot,''),?),source_bank_name_snapshot=COALESCE(NULLIF(source_bank_name_snapshot,''),?),source_bank_id_snapshot=COALESCE(source_bank_id_snapshot,?) WHERE owner_id=? AND account_id=?")
          .bind(String(account.name || ""), String(account.bank_name || ""), historicalBankId, ownerId, id),
        database.prepare("UPDATE finance_transactions SET destination_account_name_snapshot=COALESCE(NULLIF(destination_account_name_snapshot,''),?),destination_bank_name_snapshot=COALESCE(NULLIF(destination_bank_name_snapshot,''),?),destination_bank_id_snapshot=COALESCE(destination_bank_id_snapshot,?) WHERE owner_id=? AND destination_account_id=?")
          .bind(String(account.name || ""), String(account.bank_name || ""), historicalBankId, ownerId, id),
        accountUpdate,
      ]);
    } else await accountUpdate.run();
    await audit(ownerId, "account", id, "updated", { name: body.name, bankName });
    return;
  }
  if (action === "finance.account.details.update") {
    const id = text(body.id, "La cuenta", true);
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de detalles de cuentas aún no está instalado.");
    const account = await database.prepare("SELECT id,bank_id,bank_name,currency,holder_name,holder_identification,account_number,account_type FROM finance_accounts WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!account) throw new DomainReferenceError("Cuenta no encontrada");
    const bufferReady = await tableHasColumn(database, "finance_accounts", "safety_buffer_minor");
    if (body.safetyBufferMinor !== undefined && !bufferReady) throw new DomainValidationError("finance_buffer_schema_required", "Instala el esquema del colchón por cuenta.");
    const accountBuffer = body.safetyBufferMinor == null ? null : minor(body.safetyBufferMinor, "El colchón de la cuenta");
    const bankId = body.bankId === undefined ? (account.bank_id ? String(account.bank_id) : null) : body.bankId ? text(body.bankId, "El banco", true) : null;
    let bankName = body.bankName === undefined ? String(account.bank_name || "") : text(body.bankName, "El banco");
    if (bankId) {
      const bank = await database.prepare("SELECT display_name FROM finance_banks WHERE id=? AND owner_id=? AND active=1").bind(bankId, ownerId).first<Row>();
      if (!bank) throw new DomainReferenceError("El banco seleccionado no existe o está archivado.");
      bankName = String(bank.display_name);
    }
    const accountType = body.accountType === undefined ? "" : text(body.accountType, "El tipo de cuenta");
    if (!['', 'savings', 'current', 'other'].includes(accountType)) throw new DomainValidationError("invalid_account_type", "El tipo de cuenta no es válido.");
    const currency = body.currency === undefined ? String(account.currency || "DOP") : text(body.currency, "La moneda", true).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new DomainValidationError("invalid_currency", "Usa un código de moneda ISO de tres letras.");
    if (currency !== String(account.currency || "DOP")) await assertFundAccountUnlinked(database, ownerId, id);
    await database.prepare(`UPDATE finance_accounts SET bank_id=?,bank_name=?,holder_name=?,holder_identification=?,account_number=?,account_type=?,currency=?,updated_at=?${body.safetyBufferMinor !== undefined ? ",safety_buffer_minor=?" : ""} WHERE id=? AND owner_id=?`)
      .bind(bankId, bankName, body.holderName === undefined ? String(account.holder_name || "") : text(body.holderName, "El titular"), body.holderIdentification === undefined ? String(account.holder_identification || "") : text(body.holderIdentification, "La identificación"), body.accountNumber === undefined ? String(account.account_number || "") : text(body.accountNumber, "El número de cuenta"), body.accountType === undefined ? String(account.account_type || "") : accountType, currency, stamp, ...(body.safetyBufferMinor !== undefined ? [accountBuffer] : []), id, ownerId).run();
    await audit(ownerId, "account", id, "details_updated", { bankId });
    return;
  }
  if (action === "finance.account.archive") {
    const id = text(body.id, "La cuenta", true);
    await assertFundAccountUnlinked(database, ownerId, id);
    const account = await database.prepare("SELECT * FROM finance_accounts WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!account) throw new DomainReferenceError("Cuenta no encontrada");
    const transactionRows = await database.prepare("SELECT * FROM finance_transactions WHERE owner_id=? AND (account_id=? OR destination_account_id=?)").bind(ownerId, id, id).all<Row>();
    const balance = calculateAccountBalance(id, Number(account.opening_balance_minor), String(account.opening_balance_date), today(), transactionRows.results.map((row) => ({
      type: String(row.type), accountId: String(row.account_id), destinationAccountId: row.destination_account_id ? String(row.destination_account_id) : null,
      amountMinor: Number(row.amount_minor), rechargeTaxMinor: Number(row.recharge_tax_minor || 0), feeMinor: Number(row.fee_minor || 0), occurredOn: String(row.occurred_on), status: String(row.status),
    })));
    if (balance !== 0) throw new Error("Traslada o ajusta el saldo a cero antes de archivar la cuenta");
    await database.prepare("UPDATE finance_accounts SET archived=1,updated_at=? WHERE id=? AND owner_id=?").bind(stamp, id, ownerId).run();
    await audit(ownerId, "account", id, "archived");
    return;
  }
  if (action === "finance.bank.create" || action === "finance.bank.update" || action === "finance.bank.archive" || action === "finance.bank.restore" || action === "finance.bank.fees.update") {
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de bancos y comisiones aún no está instalado.");
    const id = action === "finance.bank.create" ? uid() : text(body.id, "El banco", true);
    const bank = action === "finance.bank.create" ? null : await database.prepare("SELECT * FROM finance_banks WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (action !== "finance.bank.create" && !bank) throw new DomainReferenceError("Banco no encontrado");
    if (action === "finance.bank.create" || action === "finance.bank.update") {
      const displayName = text(body.displayName, "El nombre del banco", true).slice(0, 120);
      const normalized = normalizeBankName(displayName);
      const duplicate = await database.prepare("SELECT id FROM finance_banks WHERE owner_id=? AND normalized=? AND id<>? LIMIT 1").bind(ownerId, normalized, id).first<Row>();
      if (duplicate) throw new DomainValidationError("duplicate_bank", "Ya existe un banco con ese nombre. Reactívalo o edítalo desde el catálogo.");
      if (action === "finance.bank.create") await database.prepare("INSERT INTO finance_banks (id,owner_id,display_name,normalized,active,transfer_fees_json,created_at,updated_at) VALUES (?,?,?,?,1,'{}',?,?)").bind(id, ownerId, displayName, normalized, stamp, stamp).run();
      else {
        await database.prepare("UPDATE finance_banks SET display_name=?,normalized=?,updated_at=? WHERE id=? AND owner_id=?").bind(displayName, normalized, stamp, id, ownerId).run();
        await database.prepare("UPDATE finance_accounts SET bank_name=?,updated_at=? WHERE owner_id=? AND bank_id=?").bind(displayName, stamp, ownerId, id).run();
      }
      await audit(ownerId, "bank", id, action === "finance.bank.create" ? "created" : "updated", { displayName });
      return { id };
    }
    if (action === "finance.bank.archive" || action === "finance.bank.restore") {
      const activeAccounts = await database.prepare("SELECT COUNT(*) total FROM finance_accounts WHERE owner_id=? AND bank_id=? AND archived=0").bind(ownerId, id).first<Row>();
      if (action === "finance.bank.archive" && Number(activeAccounts?.total || 0) > 0) throw new DomainValidationError("bank_in_use", "Reasigna o desvincula las cuentas activas antes de archivar este banco.");
      const active = action === "finance.bank.restore" ? 1 : 0;
      await database.prepare("UPDATE finance_banks SET active=?,updated_at=? WHERE id=? AND owner_id=?").bind(active, stamp, id, ownerId).run();
      await audit(ownerId, "bank", id, active ? "restored" : "archived");
      return;
    }
    const current = transferOverrides(bank!);
    const sameBankRateBps = body.sameBankRateBps === undefined ? current.sameBankRateBps : body.sameBankRateBps === null ? undefined : rateBps(body.sameBankRateBps, "La comisión del mismo banco");
    if (sameBankRateBps !== undefined && sameBankRateBps > 10_000) throw new DomainValidationError("invalid_transfer_fee", "La tasa no puede superar 100 %.");
    let defaultFee = current.default;
    if (body.defaultAchRateBps !== undefined || body.defaultLbtrSurchargeMinor !== undefined) {
      if (body.defaultAchRateBps === null && body.defaultLbtrSurchargeMinor === null) defaultFee = undefined;
      else {
        if (body.defaultAchRateBps == null || body.defaultLbtrSurchargeMinor == null) throw new DomainValidationError("incomplete_transfer_fee", "Define tanto la tasa ACH como el cargo LBTR o deja ambos campos vacíos para heredar la tarifa general.");
        const achRateBps = rateBps(body.defaultAchRateBps, "La tasa ACH");
        if (achRateBps > 10_000) throw new DomainValidationError("invalid_transfer_fee", "La tasa ACH no puede superar 100 %.");
        defaultFee = { achRateBps, lbtrSurchargeMinor: minor(body.defaultLbtrSurchargeMinor, "El cargo LBTR") };
      }
    }
    const destinations: NonNullable<BankTransferProfile["destinations"]> = body.destinations === undefined ? { ...(current.destinations || {}) } : {};
    if (Array.isArray(body.destinations)) {
      for (const raw of body.destinations) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new DomainValidationError("invalid_transfer_fee", "Una tarifa de destino no es válida.");
        const item = raw as Record<string, unknown>, destinationId = text(item.bankId, "El banco destino", true);
        if (destinationId === id) throw new DomainValidationError("invalid_transfer_fee", "La tarifa del mismo banco se define en su campo separado.");
        const destination = await database.prepare("SELECT id FROM finance_banks WHERE id=? AND owner_id=? AND active=1").bind(destinationId, ownerId).first<Row>();
        if (!destination) throw new DomainReferenceError("El banco destino no existe o está archivado.");
        const achRateBps = rateBps(item.achRateBps, "La tasa ACH del destino"), lbtrSurchargeMinor = minor(item.lbtrSurchargeMinor, "El cargo LBTR del destino");
        if (achRateBps > 10_000) throw new DomainValidationError("invalid_transfer_fee", "La tasa ACH no puede superar 100 %.");
        destinations[destinationId] = { achRateBps, lbtrSurchargeMinor };
      }
    }
    const profile: BankTransferProfile = { ...(sameBankRateBps === undefined ? {} : { sameBankRateBps }), ...(defaultFee ? { default: defaultFee } : {}), ...(Object.keys(destinations).length ? { destinations } : {}) };
    await database.prepare("UPDATE finance_banks SET transfer_fees_json=?,updated_at=? WHERE id=? AND owner_id=?").bind(JSON.stringify(profile), stamp, id, ownerId).run();
    await audit(ownerId, "bank", id, "fees_updated", { destinationCount: Object.keys(destinations).length });
    return;
  }
  if (action === "finance.space.create" || action === "finance.space.update" || action === "finance.space.archive") {
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de espacios financieros aún no está instalado.");
    const id = action === "finance.space.create" ? uid() : text(body.id, "El espacio", true);
    const current = action === "finance.space.create" ? null : await database.prepare("SELECT * FROM finance_spaces WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (action !== "finance.space.create" && !current) throw new DomainReferenceError("Espacio financiero no encontrado");
    if (action === "finance.space.archive") {
      const flowSchema = await database.prepare("PRAGMA table_info(finance_fund_flows)").all<Row>();
      if (flowSchema.results.length && await database.prepare("SELECT id FROM finance_fund_flows WHERE owner_id=? AND space_id=? LIMIT 1").bind(ownerId, id).first<Row>())
        throw new DomainValidationError("fund_flow_linked", "El espacio conserva flujos de fondos. Revísalos antes de archivarlo.");
      const [accountsInSpace, budgetsInSpace] = await Promise.all([
        database.prepare("SELECT COUNT(*) total FROM finance_space_accounts WHERE owner_id=? AND space_id=?").bind(ownerId, id).first<Row>(),
        database.prepare("SELECT COUNT(*) total FROM finance_budgets WHERE owner_id=? AND space_id=?").bind(ownerId, id).first<Row>(),
      ]);
      if (Number(accountsInSpace?.total || 0) || Number(budgetsInSpace?.total || 0)) throw new DomainValidationError("space_in_use", "Reasigna sus cuentas y presupuestos antes de archivar el espacio.");
      await database.prepare("UPDATE finance_spaces SET active=0,updated_at=? WHERE id=? AND owner_id=?").bind(stamp, id, ownerId).run();
      await database.prepare("UPDATE finance_space_preferences SET default_space_id=CASE WHEN default_space_id=? THEN NULL ELSE default_space_id END,selected_space_id=CASE WHEN selected_space_id=? THEN NULL ELSE selected_space_id END,updated_at=? WHERE owner_id=?").bind(id, id, stamp, ownerId).run();
      await audit(ownerId, "finance_space", id, "archived");
      return;
    }
    const name = text(body.name, "El nombre del espacio", true).slice(0, 100);
    const duplicate = await database.prepare("SELECT id FROM finance_spaces WHERE owner_id=? AND lower(name)=lower(?) AND id<>? LIMIT 1").bind(ownerId, name, id).first<Row>();
    if (duplicate) throw new DomainValidationError("duplicate_finance_space", "Ya existe un espacio con ese nombre.");
    const safetyBufferMinor = body.safetyBufferMinor === undefined ? current?.safety_buffer_minor ?? null : body.safetyBufferMinor == null ? null : minor(body.safetyBufferMinor, "El colchón del espacio");
    if (action === "finance.space.create") await database.prepare("INSERT INTO finance_spaces (id,owner_id,name,safety_buffer_minor,active,created_at,updated_at) VALUES (?,?,?,?,1,?,?)").bind(id, ownerId, name, safetyBufferMinor, stamp, stamp).run();
    else await database.prepare("UPDATE finance_spaces SET name=?,safety_buffer_minor=?,updated_at=? WHERE id=? AND owner_id=?").bind(name, safetyBufferMinor, stamp, id, ownerId).run();
    await audit(ownerId, "finance_space", id, action === "finance.space.create" ? "created" : "updated", { name });
    return { id };
  }
  if (action === "finance.space.assign_account") {
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de espacios financieros aún no está instalado.");
    const accountId = text(body.accountId, "La cuenta", true);
    await assertFundAccountUnlinked(database, ownerId, accountId);
    if (!(await database.prepare("SELECT id FROM finance_accounts WHERE id=? AND owner_id=?").bind(accountId, ownerId).first<Row>())) throw new DomainReferenceError("Cuenta no encontrada");
    if (body.spaceId == null || body.spaceId === "") throw new DomainValidationError("finance_space_required", "Asigna la cuenta a un espacio financiero.");
    else {
      const spaceId = text(body.spaceId, "El espacio", true);
      if (!(await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(spaceId, ownerId).first<Row>())) throw new DomainReferenceError("El espacio no existe o está archivado");
      await database.prepare("INSERT INTO finance_space_accounts (id,owner_id,space_id,account_id,created_at) VALUES (?,?,?,?,?) ON CONFLICT(owner_id,account_id) DO UPDATE SET space_id=excluded.space_id").bind(uid(), ownerId, spaceId, accountId, stamp).run();
    }
    await audit(ownerId, "finance_space_account", accountId, "assigned", { spaceId: body.spaceId || null });
    return;
  }
  if (action === "finance.space.select" || action === "finance.space.set_default") {
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de espacios financieros aún no está instalado.");
    const spaceId = body.spaceId == null || body.spaceId === "" ? null : text(body.spaceId, "El espacio", true);
    if (spaceId && !(await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(spaceId, ownerId).first<Row>())) throw new DomainReferenceError("El espacio no existe o está archivado");
    if (action === "finance.space.select") await database.prepare("INSERT INTO finance_space_preferences (owner_id,default_space_id,selected_space_id,updated_at) VALUES (?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET selected_space_id=excluded.selected_space_id,updated_at=excluded.updated_at").bind(ownerId, null, spaceId, stamp).run();
    else await database.prepare("INSERT INTO finance_space_preferences (owner_id,default_space_id,selected_space_id,updated_at) VALUES (?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET default_space_id=excluded.default_space_id,selected_space_id=excluded.selected_space_id,updated_at=excluded.updated_at").bind(ownerId, spaceId, spaceId, stamp).run();
    await audit(ownerId, "finance_space_preferences", ownerId, action === "finance.space.select" ? "selected" : "default_updated", { spaceId });
    return;
  }
  if (action === "finance.budget.assign_space") {
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de espacios financieros aún no está instalado.");
    const id = text(body.id, "La partida presupuestaria", true);
    if (!(await database.prepare("SELECT id FROM finance_budgets WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>())) throw new DomainReferenceError("Partida presupuestaria no encontrada");
    const spaceId = text(body.spaceId, "El espacio", true);
    if (spaceId && !(await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(spaceId, ownerId).first<Row>())) throw new DomainReferenceError("El espacio no existe o está archivado");
    await database.prepare("UPDATE finance_budgets SET space_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(spaceId, stamp, id, ownerId).run();
    await audit(ownerId, "budget", id, "space_assigned", { spaceId });
    return;
  }
  if (action === "finance.space.assign_obligation" || action === "finance.space.assign_goal" || action === "finance.space.assign_task") {
    if (!(await financeWorkspaceSchemaReady(database))) throw new DomainValidationError("finance_workspace_schema_required", "El esquema de espacios financieros aún no está instalado.");
    const id = text(body.id, "El registro", true);
    const spaceId = body.spaceId == null || body.spaceId === "" ? null : text(body.spaceId, "El espacio", true);
    if (spaceId && !(await database.prepare("SELECT id FROM finance_spaces WHERE id=? AND owner_id=? AND active=1").bind(spaceId, ownerId).first<Row>())) throw new DomainReferenceError("El espacio no existe o está archivado");
    if (action === "finance.space.assign_obligation") {
      if (!(await database.prepare("SELECT id FROM finance_obligations WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>())) throw new DomainReferenceError("Obligación no encontrada");
      await database.prepare("UPDATE finance_obligations SET space_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(spaceId, stamp, id, ownerId).run();
      await audit(ownerId, "obligation", id, "space_assigned", { spaceId });
    } else if (action === "finance.space.assign_goal") {
      if (!(await database.prepare("SELECT id FROM finance_goals WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>())) throw new DomainReferenceError("Meta no encontrada");
      await database.prepare("UPDATE finance_goals SET space_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(spaceId, stamp, id, ownerId).run();
      await audit(ownerId, "goal", id, "space_assigned", { spaceId });
    } else {
      const task = await database.prepare("SELECT id,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending FROM home_tasks WHERE id=? AND user_id=?").bind(id, domainHomeScope()).first<Row>();
      if (!task) throw new DomainReferenceError("Tarea no encontrada");
      if (task.estimated_expense_minor == null) throw new DomainValidationError("task_forecast_required", "La tarea ya no tiene una previsión financiera que asignar.");
      const allocations = await taskBudgetPlanLinks(database, ownerId, id);
      const spendByMonth = await taskBudgetSpendByMonth(database, ownerId, id);
      const adjustmentPending = taskBudgetAdjustmentPending({
        id,
        scheduledDate: String(task.scheduled_date || ""),
        estimatedExpenseMinor: Number(task.estimated_expense_minor),
        expenseCategoryId: task.expense_category_id ? String(task.expense_category_id) : null,
        expenseConceptId: task.expense_concept_id ? String(task.expense_concept_id) : null,
        financeSpaceId: spaceId,
        expenseAdjustmentPending: Number(task.expense_adjustment_pending) === 1,
      }, allocations, { spendByMonth, preserveStoredFlag: false });
      await database.prepare("UPDATE home_tasks SET finance_space_id=?,expense_adjustment_pending=?,updated_at=? WHERE id=? AND user_id=?")
        .bind(spaceId, adjustmentPending ? 1 : 0, stamp, id, domainHomeScope()).run();
      await audit(ownerId, "task", id, "finance_space_assigned", { spaceId, expenseAdjustmentPending: adjustmentPending });
    }
    return;
  }
  if (action === "finance.category.create") {
    const kind = String(body.kind) === "income" ? "income" : "expense";
    const name = text(body.name, "El nombre", true);
    const color = text(body.color, "El color") || "#2463eb";
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error("El color no es válido");
    const duplicate = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND kind=? AND lower(name)=lower(?) LIMIT 1")
      .bind(ownerId, kind, name).first<Row>();
    if (duplicate) throw new Error("Ya existe una categoría con ese nombre y tipo");
    const id = uid();
    await database.prepare("INSERT INTO finance_categories (id,owner_id,name,kind,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id, ownerId, name, kind, color, stamp, stamp).run();
    await audit(ownerId, "category", id, "created", { name, kind });
    return { id: id };
  }
  if (action === "finance.category.update") {
    const id = text(body.id, "La categoría", true);
    const existing = await database.prepare("SELECT id,name,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!existing) throw new DomainReferenceError("Categoría no encontrada");
    const name = text(body.name, "El nombre", true);
    const kind = String(body.kind) === "income" ? "income" : "expense";
    const color = text(body.color, "El color") || "#2463eb";
    if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error("El color no es válido");
    const duplicate = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND kind=? AND lower(name)=lower(?) AND id!=? LIMIT 1")
      .bind(ownerId, kind, name, id).first<Row>();
    if (duplicate) throw new Error("Ya existe otra categoría con ese nombre y tipo");
    if (String(existing.kind) !== kind) {
      const [transactions, distributions, budgets, obligations, goals] = await Promise.all([
        database.prepare("SELECT COUNT(*) AS count FROM finance_transactions WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
        ...(distributionSchemaReady ? [database.prepare("SELECT COUNT(*) AS count FROM finance_transaction_distributions WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>()] : [Promise.resolve({ count: 0 })]),
        database.prepare("SELECT COUNT(*) AS count FROM finance_budgets WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
        database.prepare("SELECT COUNT(*) AS count FROM finance_obligations WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
        database.prepare("SELECT COUNT(*) AS count FROM finance_goals WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
      ]);
      const references = [transactions, distributions, budgets, obligations, goals].reduce((sum, row) => sum + Number(row?.count || 0), 0);
      if (references > 0) throw new Error("No puedes cambiar el tipo de una categoría que ya está vinculada a datos");
    }
    await database.prepare("UPDATE finance_categories SET name=?,kind=?,color=?,updated_at=? WHERE id=? AND owner_id=?")
      .bind(name, kind, color, stamp, id, ownerId).run();
    await audit(ownerId, "category", id, "updated", { name, kind });
    return;
  }
  if (action === "finance.category.delete") {
    const id = text(body.id, "La categoría", true);
    const existing = await database.prepare("SELECT id,name,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!existing) throw new DomainReferenceError("Categoría no encontrada");
    if (String(existing.name) === "Comisiones bancarias" && String(existing.kind) === "expense") {
      throw new Error("La categoría de comisiones bancarias es necesaria para calcular transferencias y no se puede eliminar");
    }
    const [transactions, distributions, budgets, obligations, goals] = await Promise.all([
      database.prepare("SELECT COUNT(*) AS count FROM finance_transactions WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
      ...(distributionSchemaReady ? [database.prepare("SELECT COUNT(*) AS count FROM finance_transaction_distributions WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>()] : [Promise.resolve({ count: 0 })]),
      database.prepare("SELECT COUNT(*) AS count FROM finance_budgets WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
      database.prepare("SELECT COUNT(*) AS count FROM finance_obligations WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
      database.prepare("SELECT COUNT(*) AS count FROM finance_goals WHERE owner_id=? AND category_id=?").bind(ownerId, id).first<Row>(),
    ]);
    const references = [transactions, distributions, budgets, obligations, goals].reduce((sum, row) => sum + Number(row?.count || 0), 0);
    if (references > 0) throw new Error("No se puede eliminar una categoría que ya está vinculada a movimientos o líneas distribuidas, presupuestos, obligaciones o metas");
    await database.prepare("DELETE FROM finance_categories WHERE id=? AND owner_id=?").bind(id, ownerId).run();
    await audit(ownerId, "category", id, "deleted", { name: existing.name, kind: existing.kind });
    return;
  }
  if (action === "finance.transaction.create") {
    const type = text(body.type, "El tipo", true);
    if (!["income", "expense", "transfer", "adjustment"].includes(type)) throw new Error("Tipo de movimiento inválido");
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const accountId = text(body.accountId, "La cuenta", true);
    await requireAccountSpace(database, ownerId, accountId);
    const accountBankIdColumn = await tableHasColumn(database, "finance_accounts", "bank_id") ? "bank_id" : "NULL AS bank_id";
    const account = await database.prepare(`SELECT id,name,type,${accountBankIdColumn},bank_name,opening_balance_date,archived FROM finance_accounts WHERE id=? AND owner_id=?`).bind(accountId, ownerId).first<Row>();
    if (!account || Number(account.archived) === 1) throw new DomainReferenceError("La cuenta no existe o está archivada");
    const occurredOn = date(body.occurredOn, "La fecha", true);
    if (occurredOn < String(account.opening_balance_date)) throw new Error("La fecha del movimiento no puede ser anterior al saldo inicial de la cuenta");
    const destination = type === "transfer" ? text(body.destinationAccountId, "La cuenta destino", true) : "";
    let destinationAccount: Row | null = null;
    if (destination) {
      await requireAccountSpace(database, ownerId, destination);
      destinationAccount = await database.prepare(`SELECT id,name,${accountBankIdColumn},bank_name,opening_balance_date,archived FROM finance_accounts WHERE id=? AND owner_id=?`).bind(destination, ownerId).first<Row>();
      if (!destinationAccount || Number(destinationAccount.archived) === 1) throw new DomainReferenceError("La cuenta destino no existe o está archivada");
      if (destination === accountId) throw new Error("La cuenta destino debe ser diferente");
      if (occurredOn < String(destinationAccount.opening_balance_date)) throw new Error("La transferencia no puede ser anterior al saldo inicial de la cuenta destino");
    }
    let categoryId: string | null = null;
    // During the additive v17→v18 transition, preserve the existing finance
    // write path and description field. The migration later leaves these rows
    // pending for one-by-one classification; it never guesses a catalog ID.
    const conceptId: string | null = schemaV18Ready && body.conceptId ? text(body.conceptId, "El concepto", true) : null;
    const detail = schemaV18Ready ? text(body.detail, "El detalle").slice(0, 2000) : "";
    if ((type === "income" || type === "expense") && body.categoryId) {
      const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(String(body.categoryId), ownerId).first<Row>();
      if (!category) throw new DomainReferenceError();
      if (String(category.kind) !== type) throw new DomainValidationError("category_type_mismatch", "La categoría seleccionada no corresponde al tipo de movimiento.");
      categoryId = String(category.id);
    }
    let description = schemaV18Ready && type === "expense" && conceptId
      ? String((await database.prepare("SELECT concept FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId, ownerId).first<Row>())?.concept || "")
      : text(body.description, type === "expense" ? "El concepto" : "La descripción", type === "expense");
    const amountMinor = minor(body.amountMinor, "El importe", false);
    let distributionLines: TransactionDistributionLine[] = [];
    if (body.distributions !== undefined) {
      await requireDistributions();
      distributionLines = await normalizeDistributionLines(body.distributions, { id: "new", type, amountMinor, categoryId, conceptId, detail, taskId: body.taskId ? String(body.taskId) : null, projectId: body.projectId ? String(body.projectId) : null, goalId: body.goalId ? String(body.goalId) : null });
      description = text(body.description, "La descripción") || (conceptId || "");
    }
    const requestedPaymentMethod = String(body.paymentMethod || "standard");
    if (type === "expense" && !["standard", "transfer", "recharge"].includes(requestedPaymentMethod)) throw new Error("Método de pago inválido");
    const paymentMethod = type === "transfer" ? "transfer" : type === "expense" ? requestedPaymentMethod : "standard";
    if (paymentMethod === "recharge" && !categoryId) throw new Error("Selecciona una categoría de gasto para imputar la recarga");
    if (paymentMethod === "recharge" && !["bank", "savings"].includes(String(account.type))) throw new Error("Las recargas deben debitarse de una cuenta bancaria o de ahorros");
    const counterpartyBank = type === "expense" && paymentMethod === "transfer" ? text(body.counterpartyBank, "El banco destino", true) : "";
    let transferMode: string | null = null;
    let transferFeeTerms: { rateBps: number; surchargeMinor: number } | null = null;
    let feeMinor = 0;
    let rechargeTaxMinor = 0;
    let feeCategoryId: string | null = null;
    if (type === "transfer" || paymentMethod === "transfer") {
      const sourceBank = text(account.bank_name, "El banco de origen", true);
      const targetBank = type === "transfer" ? text(destinationAccount?.bank_name, "El banco de destino", true) : counterpartyBank;
      const sameBank = normalizeBankName(sourceBank) === normalizeBankName(targetBank);
      const requestedMode = String(body.transferMode || (sameBank ? "same_bank" : "ach"));
      if (sameBank && requestedMode !== "same_bank") throw new Error("Las cuentas pertenecen al mismo banco; usa transferencia al mismo banco");
      if (!sameBank && !["ach", "lbtr"].includes(requestedMode)) throw new Error("Selecciona ACH o LBTR para una transferencia interbancaria");
      transferMode = sameBank ? "same_bank" : requestedMode;
      const settings = await database.prepare("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>();
      const fees = await transferSettingsFor(database, ownerId, settings);
      const targetBankId = type === "transfer" ? await bankIdForAccount(database, ownerId, destinationAccount) : await bankIdForName(database, ownerId, targetBank);
      transferFeeTerms = transferFeeTermsFor(transferMode, sourceBank, targetBank, fees, await bankIdForAccount(database, ownerId, account), targetBankId);
      feeMinor = transferFeeFromTerms(amountMinor, transferFeeTerms);
      const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first<Row>();
      feeCategoryId = feeMinor > 0 && feeCategory?.id ? String(feeCategory.id) : null;
      if (type === "transfer") categoryId = feeCategoryId;
    }
    const hasRechargeColumns = await tableHasColumn(database, "finance_transactions", "recharge_tax_minor");
    if (paymentMethod === "recharge") {
      if (!hasRechargeColumns || !(await tableHasColumn(database, "finance_settings", "recharge_tax_rate_bps"))) throw new Error("El esquema para recargas aún no está instalado; no se guardó el movimiento");
      const settings = await database.prepare("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>();
      const rate = rateBps(settings?.recharge_tax_rate_bps ?? 20, "La tasa de recarga");
      if (rate > 10_000) throw new Error("La tasa de recarga excede el máximo permitido");
      rechargeTaxMinor = body.rechargeTaxMinor === undefined ? calculateRateMinor(amountMinor, rate) : minor(body.rechargeTaxMinor, "El impuesto de recarga");
      feeMinor = minor(body.rechargeCommissionMinor ?? 0, "La comisión bancaria");
      if (feeMinor > 0) {
        const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first<Row>();
        feeCategoryId = feeCategory?.id ? String(feeCategory.id) : categoryId;
      }
    }
    await sharedTask(body.taskId); await shared("home_projects",body.projectId);
    let goal: Row | null = null;
    let goalId: string | null = null;
    let goalConsumed = 0;
    if (type === "expense" && body.goalId) {
      goalId = text(body.goalId, "La meta", true);
      goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(goalId, ownerId).first<Row>();
      if (!goal) throw new DomainReferenceError("La meta seleccionada no existe");
      if (String(goal.status) === "completed") throw new Error("La meta seleccionada ya fue completada");
      if (goal.category_id) categoryId = String(goal.category_id);
      goalConsumed = Math.min(Number(goal.reserved_minor || 0), amountMinor + rechargeTaxMinor);
    }
    if (schemaV18Ready && type === "expense" && conceptId) {
      if (!categoryId) throw new Error("Selecciona una partida para validar el concepto del gasto");
      const selectedConcept = await validateConceptForCategory(categoryId, conceptId);
      description = String(selectedConcept.concept);
    }
    const id = uid();
    const transactionColumns = schemaV18Ready
      ? ["id","owner_id","type","account_id","destination_account_id","amount_minor","transfer_mode","fee_minor","recharge_tax_minor","payment_method","counterparty_bank","fee_category_id","occurred_on","status","category_id","concept_id","detail","concept_review_status","task_id","project_id","description","obligation_occurrence_id","reservation_consumed_minor","reservation_month","goal_id","goal_reservation_consumed_minor"]
      : ["id","owner_id","type","account_id","destination_account_id","amount_minor","transfer_mode","fee_minor","payment_method","counterparty_bank","fee_category_id","occurred_on","status","category_id","task_id","project_id","description","obligation_occurrence_id","reservation_consumed_minor","reservation_month","goal_id","goal_reservation_consumed_minor","recharge_tax_minor"];
    const transactionValues: unknown[] = schemaV18Ready
      ? [id,ownerId,type,accountId,destination||null,amountMinor,transferMode,feeMinor,rechargeTaxMinor,paymentMethod,counterpartyBank,feeCategoryId,occurredOn,"confirmed",categoryId,conceptId,detail,type==="expense"&&!conceptId&&!distributionLines.length?"pending":"reviewed",type==="expense"?body.taskId||null:null,type==="expense"?body.projectId||null:null,description,null,0,"",goalId,goalConsumed]
      : [id,ownerId,type,accountId,destination||null,amountMinor,transferMode,feeMinor,paymentMethod,counterpartyBank,feeCategoryId,occurredOn,"confirmed",categoryId,type==="expense"?body.taskId||null:null,type==="expense"?body.projectId||null:null,description,null,0,"",goalId,goalConsumed,rechargeTaxMinor];
    if (workspaceReady) {
      transactionColumns.push("source_account_name_snapshot","source_bank_name_snapshot","source_bank_id_snapshot","destination_account_name_snapshot","destination_bank_name_snapshot","destination_bank_id_snapshot","transfer_fee_rate_bps_snapshot","transfer_fee_surcharge_minor_snapshot");
      transactionValues.push(String(account.name||""),String(account.bank_name||""),await bankIdForAccount(database,ownerId,account),destinationAccount?.name?String(destinationAccount.name):null,type==="transfer"?String(destinationAccount?.bank_name||""):paymentMethod==="transfer"?counterpartyBank:null,type==="transfer"?await bankIdForAccount(database,ownerId,destinationAccount):paymentMethod==="transfer"?await bankIdForName(database,ownerId,counterpartyBank):null,transferFeeTerms?.rateBps??null,transferFeeTerms?.surchargeMinor??null);
    }
    transactionColumns.push("voided_at","created_at","updated_at");transactionValues.push(null,stamp,stamp);
    const transactionInsert = database.prepare(`INSERT INTO finance_transactions (${transactionColumns.join(",")}) VALUES (${transactionColumns.map(()=>"?").join(",")})`).bind(...transactionValues);
    const statements: D1PreparedStatement[] = [transactionInsert];
    for (const [position, line] of distributionLines.entries()) {
      statements.push(database.prepare("INSERT INTO finance_transaction_distributions (id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,project_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(uid(), ownerId, id, line.categoryId, line.conceptId, line.amountMinor, line.detail || "", position, line.taskId || null, line.projectId || null, stamp, stamp));
    }
    if (goal && goalId) {
      const reserved = Math.max(0, Number(goal.reserved_minor || 0) - goalConsumed);
      const used = Number(goal.used_minor || 0) + goalConsumed;
      const target = Number(goal.target_minor || 0);
      const status = used >= target ? "completed" : reserved + used >= target ? "funded" : "active";
      statements.push(database.prepare("UPDATE finance_goals SET reserved_minor=?,used_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?").bind(reserved, used, status, stamp, goalId, ownerId));
    }
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"transaction",id,"created",JSON.stringify({type,amountMinor,rechargeTaxMinor,feeMinor,detail,categoryId,conceptId,totalDebitMinor:type==="expense"?amountMinor+rechargeTaxMinor+feeMinor:0,transferMode,paymentMethod,goalId,goalConsumed,taskId:body.taskId||null,projectId:body.projectId||null,distribution:distributionLines.map(({categoryId,conceptId,amountMinor,taskId,projectId})=>({categoryId,conceptId,amountMinor,taskId,projectId}))}),stamp));
    await database.batch(statements);
    return { id: id };
  }
  if (action === "finance.transaction.update_amount") {
    await assertFundTransactionUnlinked(database, ownerId, text(body.id, "El movimiento", true));
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const id = text(body.id, "El movimiento", true);
    const transaction = await database.prepare("SELECT * FROM finance_transactions WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!transaction) throw new DomainReferenceError("Movimiento no encontrado");
    if (String(transaction.status) !== "confirmed") throw new Error("Solo se pueden editar movimientos confirmados");
    const amountMinor = minor(body.amountMinor, "El importe", false);
    const accountId = body.accountId ? text(body.accountId, "La cuenta de origen", true) : String(transaction.account_id);
    const sourceAccount = await database.prepare("SELECT * FROM finance_accounts WHERE id=? AND owner_id=?").bind(accountId, ownerId).first<Row>();
    if (!sourceAccount || Number(sourceAccount.archived) === 1) throw new DomainReferenceError("La cuenta de origen no existe o está archivada");
    if (String(transaction.occurred_on) < String(sourceAccount.opening_balance_date)) throw new Error("La fecha del movimiento no puede ser anterior al saldo inicial de la cuenta seleccionada");
    const type = String(transaction.type);
    const conceptId: string | null = schemaV18Ready ? (body.conceptId === undefined ? (transaction.concept_id ? String(transaction.concept_id) : null) : body.conceptId ? text(body.conceptId,"El concepto",true) : null) : null;
    let categoryId: string | null = transaction.category_id ? String(transaction.category_id) : null;
    const oldAmount = Number(transaction.amount_minor || 0);
    const priorDistributionRows = distributionSchemaReady ? await database.prepare("SELECT * FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? ORDER BY position,id").bind(ownerId,id).all<Row>() : { results: [] as Row[] };
    const hasExplicitDistribution = priorDistributionRows.results.length > 0;
    if ((hasExplicitDistribution || body.distributions !== undefined) && (transaction.obligation_occurrence_id || transaction.goal_id)) throw new DomainValidationError("distribution_link_unsupported", "Este movimiento tiene un vínculo financiero que requiere conservar su regla existente.");
    if (Array.isArray(body.distributions) && body.distributions.length > 0 && (body.categoryId !== undefined || body.conceptId !== undefined)) throw new DomainValidationError("distribution_action_required", "Envía la clasificación dentro de las líneas de distribución.");
    if ((hasExplicitDistribution || body.distributions !== undefined) && amountMinor !== oldAmount && body.distributions === undefined) throw new DomainValidationError("distribution_amount_mismatch", "El importe no puede cambiar sin ajustar sus líneas de distribución en la misma operación.");
    let updatedDistributionLines: TransactionDistributionLine[] | null = null;
    let nextDistributionRevision: string | null = null;
    const expectedDistributionUpdatedAt = body.expectedUpdatedAt ? text(body.expectedUpdatedAt,"La versión del movimiento",true) : "";
    const expectedDistributionRevision = body.expectedDistributionRevision === undefined ? "" : text(body.expectedDistributionRevision,"La revisión de distribución");
    if (body.distributions !== undefined) {
      await requireDistributions();
      if (type !== "expense") throw new DomainValidationError("distribution_type_unsupported", "Solo los gastos efectivos admiten distribución en esta versión.");
      if (body.expectedUpdatedAt === undefined || body.expectedDistributionRevision === undefined) throw new DomainValidationError("distribution_revision_required", "Indica la versión y revisión de distribución que abriste.");
      if (String(transaction.updated_at || "") !== expectedDistributionUpdatedAt || String(transaction.distribution_revision || "") !== expectedDistributionRevision) throw new DomainValidationError("stale_transaction", "El movimiento cambió desde que abriste esta edición. Recarga e inténtalo de nuevo.");
      const priorIds = new Set(priorDistributionRows.results.map((row) => String(row.id)));
      const normalized = Array.isArray(body.distributions) && body.distributions.length === 0
        ? []
        : await normalizeDistributionLines(body.distributions, { id, type, amountMinor, categoryId: transaction.category_id ? String(transaction.category_id) : null, conceptId: transaction.concept_id ? String(transaction.concept_id) : null, obligationOccurrenceId: transaction.obligation_occurrence_id ? String(transaction.obligation_occurrence_id) : null, goalId: transaction.goal_id ? String(transaction.goal_id) : null });
      if (!normalized.length && !hasExplicitDistribution) throw new DomainValidationError("distribution_invalid", "Para guardar un movimiento simple, conserva una sola clasificación. Para distribuirlo, agrega al menos dos líneas.");
      for (const line of normalized) if (line.id && !priorIds.has(line.id)) throw new DomainReferenceError("Una línea seleccionada no pertenece a este movimiento");
      updatedDistributionLines = normalized.map((line) => ({ ...line, id: line.id || uid() }));
      nextDistributionRevision = uid();
    }
    let description = text(body.description !== undefined ? body.description : transaction.description, "La descripción");
    const detail = schemaV18Ready ? text(body.detail !== undefined ? body.detail : transaction.detail, "El detalle").slice(0,2000) : "";
    if ((type === "income" || type === "expense") && body.categoryId !== undefined) {
      categoryId = body.categoryId ? text(body.categoryId, "La categoría", true) : null;
      if (categoryId) {
        const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId, ownerId).first<Row>();
        if (!category) throw new DomainReferenceError();
        if (String(category.kind) !== type) throw new DomainValidationError("category_type_mismatch", "La categoría seleccionada no corresponde al tipo de movimiento.");
      }
    }
    if (schemaV18Ready && type === "expense" && (body.categoryId !== undefined || body.conceptId !== undefined)) {
      if (!categoryId || !conceptId) throw new Error("Para cambiar la clasificación del gasto selecciona partida y concepto");
      const selectedConcept=await validateConceptForCategory(categoryId,conceptId);
      description=String(selectedConcept.concept);
    }
    let paymentMethod = String(transaction.payment_method || "standard");
    let counterpartyBank = String(transaction.counterparty_bank || "");
    let transferMode: string | null = transaction.transfer_mode ? String(transaction.transfer_mode) : null;
    let feeMinor = Number(transaction.fee_minor || 0);
    let rechargeTaxMinor = Number(transaction.recharge_tax_minor || 0);
    let feeCategoryId: string | null = transaction.fee_category_id ? String(transaction.fee_category_id) : null;
    let sourceAccountNameSnapshot = transaction.source_account_name_snapshot ? String(transaction.source_account_name_snapshot) : null;
    let sourceBankNameSnapshot = transaction.source_bank_name_snapshot ? String(transaction.source_bank_name_snapshot) : null;
    let sourceBankIdSnapshot = transaction.source_bank_id_snapshot ? String(transaction.source_bank_id_snapshot) : null;
    let destinationAccountNameSnapshot = transaction.destination_account_name_snapshot ? String(transaction.destination_account_name_snapshot) : null;
    let destinationBankNameSnapshot = transaction.destination_bank_name_snapshot ? String(transaction.destination_bank_name_snapshot) : null;
    let destinationBankIdSnapshot = transaction.destination_bank_id_snapshot ? String(transaction.destination_bank_id_snapshot) : null;
    let transferFeeRateBpsSnapshot = transaction.transfer_fee_rate_bps_snapshot == null ? null : Number(transaction.transfer_fee_rate_bps_snapshot);
    let transferFeeSurchargeMinorSnapshot = transaction.transfer_fee_surcharge_minor_snapshot == null ? null : Number(transaction.transfer_fee_surcharge_minor_snapshot);
    if (workspaceReady && accountId !== String(transaction.account_id)) {
      sourceAccountNameSnapshot = String(sourceAccount.name || ""); sourceBankNameSnapshot = String(sourceAccount.bank_name || ""); sourceBankIdSnapshot = await bankIdForAccount(database, ownerId, sourceAccount);
    }
    const settings = await database.prepare("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>();
    const fees = await transferSettingsFor(database, ownerId, settings);
    const hasRechargeTaxColumn = await tableHasColumn(database, "finance_transactions", "recharge_tax_minor");
    if (type === "expense") {
      const requestedMethod = String(body.paymentMethod || paymentMethod);
      if (!["standard", "transfer", "recharge"].includes(requestedMethod)) throw new Error("Método de pago inválido");
      paymentMethod = requestedMethod;
      if (paymentMethod === "transfer") {
        rechargeTaxMinor = 0;
        counterpartyBank = text(body.counterpartyBank !== undefined ? body.counterpartyBank : counterpartyBank, "El banco destino", true);
        const sameTransfer = String(transaction.payment_method || "standard") === "transfer";
        const sourceChanged = accountId !== String(transaction.account_id);
        const transferInputsChanged = !sameTransfer || sourceChanged || counterpartyBank !== String(transaction.counterparty_bank || "") || !!body.transferMode && body.transferMode !== transaction.transfer_mode;
        const sourceBank = text(!sourceChanged && sameTransfer ? sourceBankNameSnapshot || sourceAccount.bank_name : sourceAccount.bank_name, "El banco de origen", true);
        const targetBank = text(body.counterpartyBank !== undefined ? counterpartyBank : sameTransfer && destinationBankNameSnapshot ? destinationBankNameSnapshot : counterpartyBank, "El banco destino", true);
        if (sameTransfer && !transferInputsChanged) {
          transferMode = transaction.transfer_mode ? String(transaction.transfer_mode) : null;
          feeMinor = transferFeeRateBpsSnapshot !== null
            ? transferFeeFromTerms(amountMinor, { rateBps: transferFeeRateBpsSnapshot, surchargeMinor: transferFeeSurchargeMinorSnapshot || 0 })
            : Number(transaction.fee_minor || 0);
        } else {
          const sameBank = normalizeBankName(sourceBank) === normalizeBankName(targetBank);
          const requestedMode = String(body.transferMode || transferMode || (sameBank ? "same_bank" : "ach"));
          if (sameBank && requestedMode !== "same_bank") throw new Error("El banco destino coincide con el de origen; usa transferencia al mismo banco");
          if (!sameBank && !["ach", "lbtr"].includes(requestedMode)) throw new Error("Selecciona ACH o LBTR para una transferencia interbancaria");
          transferMode = sameBank ? "same_bank" : requestedMode;
          const sameDestinationIdentity = sameTransfer
            && normalizeBankName(targetBank) === normalizeBankName(destinationBankNameSnapshot || String(transaction.counterparty_bank || ""));
          const targetBankId = sameDestinationIdentity
            ? await bankIdForHistoricalBank(database, ownerId, destinationBankIdSnapshot, destinationBankNameSnapshot || targetBank)
            : await bankIdForName(database, ownerId, targetBank);
          const sourceBankId = sourceChanged
            ? await bankIdForAccount(database, ownerId, sourceAccount)
            : await bankIdForHistoricalBank(database, ownerId, sourceBankIdSnapshot, sourceBankNameSnapshot || sourceBank);
          const terms = transferFeeTermsFor(transferMode, sourceBank, targetBank, fees, sourceBankId, targetBankId);
          feeMinor = transferFeeFromTerms(amountMinor, terms);
          sourceAccountNameSnapshot = String(sourceAccount.name || ""); sourceBankNameSnapshot = String(sourceAccount.bank_name || ""); sourceBankIdSnapshot = sourceBankId;
          destinationBankNameSnapshot = targetBank; destinationBankIdSnapshot = targetBankId;
          transferFeeRateBpsSnapshot = terms.rateBps; transferFeeSurchargeMinorSnapshot = terms.surchargeMinor;
        }
        const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first<Row>();
        feeCategoryId = feeMinor > 0 && feeCategory?.id ? String(feeCategory.id) : null;
      } else if (paymentMethod === "recharge") {
        if (!hasRechargeTaxColumn || !(await tableHasColumn(database, "finance_settings", "recharge_tax_rate_bps"))) throw new Error("El esquema para recargas aún no está instalado; no se modificó el movimiento");
        if (transaction.obligation_occurrence_id) throw new Error("Una recarga no puede sustituir el pago vinculado a una obligación");
        if (!["bank", "savings"].includes(String(sourceAccount.type))) throw new Error("Las recargas deben debitarse de una cuenta bancaria o de ahorros");
        if (!categoryId) throw new Error("Selecciona una categoría de gasto para imputar la recarga");
        const oldMethod = String(transaction.payment_method || "standard");
        const rate = rateBps(settings?.recharge_tax_rate_bps ?? 20, "La tasa de recarga");
        if (rate > 10_000) throw new Error("La tasa de recarga excede el máximo permitido");
        rechargeTaxMinor = body.rechargeTaxMinor !== undefined
          ? minor(body.rechargeTaxMinor, "El impuesto de recarga")
          : oldMethod === "recharge" ? Number(transaction.recharge_tax_minor || 0) : calculateRateMinor(amountMinor, rate);
        feeMinor = body.rechargeCommissionMinor !== undefined
          ? minor(body.rechargeCommissionMinor, "La comisión bancaria")
          : oldMethod === "recharge" ? Number(transaction.fee_minor || 0) : 0;
        counterpartyBank = "";
        transferMode = null;
        feeCategoryId = null;
        if (feeMinor > 0) {
          const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first<Row>();
          feeCategoryId = feeCategory?.id ? String(feeCategory.id) : categoryId;
        }
      } else {
        rechargeTaxMinor = 0;
        feeMinor = 0;
        counterpartyBank = "";
        transferMode = null;
        feeCategoryId = null;
      }
    } else if (type === "transfer") {
      paymentMethod = "transfer";
      const destinationAccount = await database.prepare("SELECT * FROM finance_accounts WHERE id=? AND owner_id=?").bind(transaction.destination_account_id, ownerId).first<Row>();
      if (!destinationAccount) throw new DomainReferenceError("La cuenta destino no existe");
      if (accountId === String(transaction.destination_account_id)) throw new Error("La cuenta de origen debe ser diferente de la cuenta destino");
      const sourceChanged = accountId !== String(transaction.account_id);
      const transferInputsChanged = sourceChanged || !!body.transferMode && body.transferMode !== transaction.transfer_mode;
      const sourceBank = text(!sourceChanged ? sourceBankNameSnapshot || sourceAccount.bank_name : sourceAccount.bank_name, "El banco de origen", true);
      const targetBank = text(destinationBankNameSnapshot || destinationAccount.bank_name, "El banco de destino", true);
      if (!transferInputsChanged) {
        transferMode = transaction.transfer_mode ? String(transaction.transfer_mode) : null;
        feeMinor = transferFeeRateBpsSnapshot !== null
          ? transferFeeFromTerms(amountMinor, { rateBps: transferFeeRateBpsSnapshot, surchargeMinor: transferFeeSurchargeMinorSnapshot || 0 })
          : Number(transaction.fee_minor || 0);
      } else {
        const sameBank = normalizeBankName(sourceBank) === normalizeBankName(targetBank);
        const requestedMode = String(body.transferMode || transferMode || (sameBank ? "same_bank" : "ach"));
        if (sameBank && requestedMode !== "same_bank") throw new Error("Las cuentas pertenecen al mismo banco; usa transferencia al mismo banco");
        if (!sameBank && !["ach", "lbtr"].includes(requestedMode)) throw new Error("Selecciona ACH o LBTR para una transferencia interbancaria");
        transferMode = sameBank ? "same_bank" : requestedMode;
        const targetBankId = await bankIdForHistoricalBank(database, ownerId, destinationBankIdSnapshot || destinationAccount.bank_id, targetBank);
        const sourceBankId = sourceChanged
          ? await bankIdForAccount(database, ownerId, sourceAccount)
          : await bankIdForHistoricalBank(database, ownerId, sourceBankIdSnapshot, sourceBankNameSnapshot || sourceBank);
        const terms = transferFeeTermsFor(transferMode, sourceBank, targetBank, fees, sourceBankId, targetBankId);
        feeMinor = transferFeeFromTerms(amountMinor, terms);
        sourceAccountNameSnapshot = String(sourceAccount.name || ""); sourceBankNameSnapshot = String(sourceAccount.bank_name || ""); sourceBankIdSnapshot = sourceBankId;
        destinationAccountNameSnapshot = destinationAccountNameSnapshot || String(destinationAccount.name || ""); destinationBankNameSnapshot = targetBank; destinationBankIdSnapshot = targetBankId;
        transferFeeRateBpsSnapshot = terms.rateBps; transferFeeSurchargeMinorSnapshot = terms.surchargeMinor;
      }
      const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first<Row>();
      feeCategoryId = feeMinor > 0 && feeCategory?.id ? String(feeCategory.id) : null;
      categoryId = feeCategoryId;
    } else {
      paymentMethod = "standard";
      rechargeTaxMinor = 0;
      counterpartyBank = "";
      transferMode = null;
      feeCategoryId = null;
    }
    if (!nextDistributionRevision && amountMinor === oldAmount && accountId === String(transaction.account_id) && categoryId === (transaction.category_id ? String(transaction.category_id) : null) && conceptId === (transaction.concept_id ? String(transaction.concept_id) : null) && detail === String(transaction.detail || "") && paymentMethod === String(transaction.payment_method || "standard") && rechargeTaxMinor === Number(transaction.recharge_tax_minor || 0) && feeMinor === Number(transaction.fee_minor || 0) && description === String(transaction.description || "") && counterpartyBank === String(transaction.counterparty_bank || "") && transferMode === (transaction.transfer_mode ? String(transaction.transfer_mode) : null)) return;
    const statements: D1PreparedStatement[] = [];
    const updateTransaction = (reservationColumn: "goal_reservation_consumed_minor" | "reservation_consumed_minor" | null = null, consumed = 0) => {
      const taxSet = hasRechargeTaxColumn ? "recharge_tax_minor=?," : "";
      const reservationSet = reservationColumn ? `${reservationColumn}=?,` : "";
      const taskProjectSet = nextDistributionRevision ? "task_id=?,project_id=?," : "";
      // A distributed movement keeps its header links. Per-line task/project
      // links are additional budget attribution, not replacements.
      const transactionTaskId = nextDistributionRevision ? (transaction.task_id ? String(transaction.task_id) : null) : null;
      const transactionProjectId = nextDistributionRevision ? (transaction.project_id ? String(transaction.project_id) : null) : null;
      const values: unknown[] = [accountId, amountMinor, paymentMethod, counterpartyBank, transferMode, feeMinor, feeCategoryId];
      const snapshotSet = workspaceReady ? "source_account_name_snapshot=?,source_bank_name_snapshot=?,source_bank_id_snapshot=?,destination_account_name_snapshot=?,destination_bank_name_snapshot=?,destination_bank_id_snapshot=?,transfer_fee_rate_bps_snapshot=?,transfer_fee_surcharge_minor_snapshot=?," : "";
      if (workspaceReady) values.push(sourceAccountNameSnapshot,sourceBankNameSnapshot,sourceBankIdSnapshot,destinationAccountNameSnapshot,destinationBankNameSnapshot,destinationBankIdSnapshot,transferFeeRateBpsSnapshot,transferFeeSurchargeMinorSnapshot);
      if (hasRechargeTaxColumn) values.push(rechargeTaxMinor);
      values.push(categoryId);
      if (schemaV18Ready) {
        const reviewStatus = body.conceptId !== undefined || (type === "expense" && (conceptId || updatedDistributionLines?.length)) ? "reviewed" : String(transaction.concept_review_status || "pending");
        values.push(conceptId,detail,reviewStatus);
      }
      values.push(description);
      if (nextDistributionRevision) values.push(transactionTaskId, transactionProjectId);
      if (reservationColumn) values.push(consumed);
      if (nextDistributionRevision) values.push(nextDistributionRevision);
      values.push(stamp, id, ownerId);
      if (nextDistributionRevision) values.push(expectedDistributionUpdatedAt, expectedDistributionRevision);
      const conceptFieldsSet = schemaV18Ready ? "concept_id=?,detail=?,concept_review_status=?," : "";
      const distributionSet = nextDistributionRevision ? "distribution_revision=?," : "";
      const distributionWhere = nextDistributionRevision ? " AND updated_at=? AND distribution_revision=?" : "";
      return database.prepare(`UPDATE finance_transactions SET account_id=?,amount_minor=?,payment_method=?,counterparty_bank=?,transfer_mode=?,fee_minor=?,fee_category_id=?,${snapshotSet}${taxSet}category_id=?,${conceptFieldsSet}description=?,${taskProjectSet}${reservationSet}${distributionSet}updated_at=? WHERE id=? AND owner_id=?${distributionWhere}`).bind(...values);
    };
    if (transaction.goal_id && Number(transaction.goal_reservation_consumed_minor || 0) > 0) {
      const goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(transaction.goal_id, ownerId).first<Row>();
      if (!goal) throw new DomainReferenceError("La meta vinculada no existe");
      if (goal.category_id && categoryId !== String(goal.category_id)) throw new Error("La categoría de un gasto consumido de una meta está determinada por la meta");
      const previousConsumed = Number(transaction.goal_reservation_consumed_minor || 0);
      const availableBefore = Number(goal.reserved_minor || 0) + previousConsumed;
      const consumed = Math.min(availableBefore, amountMinor + rechargeTaxMinor);
      const reserved = availableBefore - consumed;
      const used = Math.max(0, Number(goal.used_minor || 0) - previousConsumed) + consumed;
      const status = used >= Number(goal.target_minor || 0) ? "completed" : reserved + used >= Number(goal.target_minor || 0) ? "funded" : "active";
      statements.push(database.prepare("UPDATE finance_goals SET reserved_minor=?,used_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?").bind(reserved, used, status, stamp, goal.id, ownerId));
      statements.push(updateTransaction("goal_reservation_consumed_minor", consumed));
    } else if (transaction.obligation_occurrence_id) {
      const occurrence = await database.prepare("SELECT * FROM finance_obligation_occurrences WHERE id=? AND owner_id=?").bind(transaction.obligation_occurrence_id, ownerId).first<Row>();
      const obligation = occurrence ? await database.prepare("SELECT * FROM finance_obligations WHERE id=? AND owner_id=?").bind(occurrence.obligation_id, ownerId).first<Row>() : null;
      if (!occurrence || !obligation) throw new DomainReferenceError("La obligación vinculada no existe");
      const paid = Math.max(0, Number(occurrence.paid_minor || 0) - oldAmount + amountMinor);
      const variableMode = type === "income"
        ? paymentMode(obligation.income_payment_mode) === "variable"
        : paymentMode(obligation.expense_payment_mode) === "variable";
      if (!variableMode && paid > Number(occurrence.expected_minor || 0)) throw new Error("El nuevo importe supera el saldo esperado de la obligación");
      const oldConsumed = Number(transaction.reservation_consumed_minor || 0);
      const availableBefore = Number(obligation.reserved_minor || 0) + oldConsumed;
      const consumed = String(transaction.type) === "expense" ? Math.min(availableBefore, amountMinor) : 0;
      const reserved = String(transaction.type) === "expense" ? availableBefore - consumed : Number(obligation.reserved_minor || 0);
      const status = paid >= Number(occurrence.expected_minor || 0) ? "paid" : paid > 0 ? "partial" : "pending";
      statements.push(database.prepare("UPDATE finance_obligation_occurrences SET paid_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?").bind(paid, status, stamp, occurrence.id, ownerId));
      statements.push(database.prepare("UPDATE finance_obligations SET reserved_minor=?,reserve_month=?,updated_at=? WHERE id=? AND owner_id=?").bind(reserved, reserved ? String(obligation.reserve_month || today().slice(0, 7)) : "", stamp, obligation.id, ownerId));
      if (obligation.category_id && categoryId !== String(obligation.category_id)) throw new Error("La categoría de un pago de obligación está determinada por la obligación");
      statements.push(updateTransaction("reservation_consumed_minor", consumed));
    } else {
      statements.push(updateTransaction());
    }
    if (updatedDistributionLines && nextDistributionRevision) {
      const ids = new Set(updatedDistributionLines.map((line) => line.id!));
      const removed = priorDistributionRows.results.map((row) => String(row.id)).filter((lineId) => !ids.has(lineId));
      if (removed.length) statements.push(database.prepare("DELETE FROM finance_transaction_distributions WHERE owner_id=? AND transaction_id=? AND id IN (SELECT value FROM json_each(?)) AND EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)").bind(ownerId,id,JSON.stringify(removed),id,ownerId,nextDistributionRevision));
      for (const [position,line] of updatedDistributionLines.entries()) {
        const old = priorDistributionRows.results.find((row) => String(row.id) === line.id);
        if (old) {
          statements.push(database.prepare("UPDATE finance_transaction_distributions SET category_id=?,concept_id=?,amount_minor=?,detail=?,position=?,task_id=?,project_id=?,updated_at=? WHERE id=? AND owner_id=? AND transaction_id=? AND EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)").bind(line.categoryId,line.conceptId,line.amountMinor,line.detail||"",position,line.taskId||null,line.projectId||null,stamp,line.id,ownerId,id,id,ownerId,nextDistributionRevision));
        } else {
          statements.push(database.prepare("INSERT INTO finance_transaction_distributions (id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,project_id,created_at,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)").bind(line.id,ownerId,id,line.categoryId,line.conceptId,line.amountMinor,line.detail||"",position,line.taskId||null,line.projectId||null,stamp,stamp,id,ownerId,nextDistributionRevision));
        }
      }
      const committed = database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)").bind(uid(),ownerId,"transaction",id,"distributed_movement_updated",JSON.stringify({amountBeforeMinor:oldAmount,amountAfterMinor:amountMinor,distribution:updatedDistributionLines.map(({id:lineId,categoryId,conceptId,amountMinor})=>({id:lineId,categoryId,conceptId,amountMinor})),accountId,datePreserved:String(transaction.occurred_on),identityPreserved:true}),stamp,id,ownerId,nextDistributionRevision);
      statements.push(committed);
    }
    const generalAuditMetadata=JSON.stringify({oldAmountMinor:oldAmount,amountMinor,oldRechargeTaxMinor:Number(transaction.recharge_tax_minor||0),rechargeTaxMinor,oldFeeMinor:Number(transaction.fee_minor||0),feeMinor,oldAccountId:transaction.account_id,accountId,categoryId,conceptId,detail,paymentMethod,description});
    statements.push(nextDistributionRevision
      ? database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)").bind(uid(),ownerId,"transaction",id,"updated",generalAuditMetadata,stamp,id,ownerId,nextDistributionRevision)
      : database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"transaction",id,"updated",generalAuditMetadata,stamp));
    await database.batch(statements);
    if (nextDistributionRevision) {
      const committed = await database.prepare("SELECT id FROM finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?").bind(id,ownerId,nextDistributionRevision).first<Row>();
      if (!committed) throw new DomainValidationError("stale_transaction", "El movimiento cambió durante la operación; no se aplicó el importe ni la distribución.");
    }
    return;
  }
  if (action === "finance.transaction.void") {
    await assertFundTransactionUnlinked(database, ownerId, text(body.id, "El movimiento", true));
    const id = text(body.id, "El movimiento", true);
    const transaction = await database.prepare("SELECT * FROM finance_transactions WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!transaction) throw new DomainReferenceError("Movimiento no encontrado");
    if (String(transaction.status) === "voided") throw new Error("El movimiento ya está anulado");
    const statements: D1PreparedStatement[] = [];
    if (transaction.obligation_occurrence_id) {
      const occurrence = await database.prepare("SELECT * FROM finance_obligation_occurrences WHERE id=? AND owner_id=?").bind(transaction.obligation_occurrence_id, ownerId).first<Row>();
      if (!occurrence) throw new DomainReferenceError("El pago está vinculado a un vencimiento inexistente");
      const obligation = await database.prepare("SELECT * FROM finance_obligations WHERE id=? AND owner_id=?").bind(occurrence.obligation_id, ownerId).first<Row>();
      if (!obligation) throw new DomainReferenceError("El pago está vinculado a una obligación inexistente");
      const reversedPaid = Math.max(0, Number(occurrence.paid_minor) - Number(transaction.amount_minor));
      const nextStatus = reversedPaid === 0 ? "pending" : reversedPaid < Number(occurrence.expected_minor) ? "partial" : "paid";
      const latestPayment = await database.prepare("SELECT id FROM finance_transactions WHERE owner_id=? AND obligation_occurrence_id=? AND id!=? AND status='confirmed' ORDER BY created_at DESC LIMIT 1")
        .bind(ownerId, occurrence.id, id).first<Row>();
      if (String(occurrence.status) === "paid" && nextStatus !== "paid") {
        if (String(obligation.frequency) !== "once") {
          const nextDue = nextRecurringDate(String(occurrence.due_date), String(obligation.frequency));
          const nextOccurrence = await database.prepare("SELECT * FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=? AND due_date=? AND id!=? ORDER BY created_at LIMIT 1")
            .bind(ownerId, obligation.id, nextDue, occurrence.id).first<Row>();
          if (nextOccurrence && (Number(nextOccurrence.paid_minor) > 0 || String(nextOccurrence.status) !== "pending")) {
            throw new Error("No se puede anular este pago porque el siguiente vencimiento ya tiene movimientos");
          }
          if (nextOccurrence) statements.push(database.prepare("DELETE FROM finance_obligation_occurrences WHERE id=? AND owner_id=?").bind(nextOccurrence.id, ownerId));
        }
        statements.push(database.prepare("UPDATE finance_obligations SET next_due_date=?,active=1,updated_at=? WHERE id=? AND owner_id=?").bind(occurrence.due_date, stamp, obligation.id, ownerId));
      }
      const restoredReservation = Number(obligation.reserved_minor) + Number(transaction.reservation_consumed_minor || 0);
      statements.push(
        database.prepare("UPDATE finance_obligation_occurrences SET paid_minor=?,status=?,transaction_id=?,updated_at=? WHERE id=? AND owner_id=?")
          .bind(reversedPaid, nextStatus, latestPayment?.id || null, stamp, occurrence.id, ownerId),
        database.prepare("UPDATE finance_obligations SET reserved_minor=?,reserve_month=?,updated_at=? WHERE id=? AND owner_id=?")
          .bind(restoredReservation, restoredReservation ? String(transaction.reservation_month || today().slice(0, 7)) : "", stamp, obligation.id, ownerId),
      );
    }
    if (transaction.goal_id && Number(transaction.goal_reservation_consumed_minor || 0) > 0) {
      const goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(transaction.goal_id, ownerId).first<Row>();
      if (!goal) throw new DomainReferenceError("El gasto está vinculado a una meta inexistente");
      const restored = Number(goal.reserved_minor || 0) + Number(transaction.goal_reservation_consumed_minor || 0);
      const used = Math.max(0, Number(goal.used_minor || 0) - Number(transaction.goal_reservation_consumed_minor || 0));
      const status = restored + used >= Number(goal.target_minor) ? "funded" : "active";
      statements.push(database.prepare("UPDATE finance_goals SET reserved_minor=?,used_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?").bind(restored, used, status, stamp, goal.id, ownerId));
    }
    statements.push(database.prepare("UPDATE finance_transactions SET status='voided',voided_at=?,updated_at=? WHERE id=? AND owner_id=?").bind(stamp, stamp, id, ownerId));
    await database.batch(statements);
    await audit(ownerId, "transaction", id, "voided", { reason: text(body.reason, "El motivo"), amountMinor: Number(transaction.amount_minor || 0), rechargeTaxMinor: Number(transaction.recharge_tax_minor || 0), feeMinor: Number(transaction.fee_minor || 0), totalDebitMinor: String(transaction.type) === "expense" || String(transaction.type) === "transfer" ? Number(transaction.amount_minor || 0) + Number(transaction.recharge_tax_minor || 0) + Number(transaction.fee_minor || 0) : 0 });
    return;
  }
  if (action === "finance.budget.set") {
    if (!schemaV18Ready) {
      const month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
      const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
      if(!category||String(category.kind)!=="expense")throw new Error("El presupuesto sólo admite partidas de gasto");
      const existing=await database.prepare("SELECT id FROM finance_budgets WHERE owner_id=? AND month=? AND category_id=? AND allocation_type='base' LIMIT 1").bind(ownerId,month,categoryId).first<Row>();
      const id=existing?String(existing.id):uid(),assigned=minor(body.assignedMinor,"La asignación"),concept=text(body.concept||"Asignación base","El concepto",true);
      const mutation=existing?database.prepare("UPDATE finance_budgets SET assigned_minor=?,concept=?,allocation_type='base',updated_at=? WHERE id=? AND owner_id=?").bind(assigned,concept,stamp,id,ownerId):database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(id,ownerId,month,categoryId,assigned,concept,"base",stamp,stamp);
      await database.batch([mutation,database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",`${month}:${categoryId}`,"set",JSON.stringify({assignedMinor:assigned,legacyV17:true}),stamp)]);
      return {id};
    }
    await requireV18();
    const month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
    const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
    if(!category||String(category.kind)!=="expense")throw new Error("El presupuesto sólo admite partidas de gasto");
    const workspaceReady=await financeWorkspaceSchemaReady(database);
    const targetSpaceId=workspaceReady?await financeBudgetSpaceId(database,ownerId,body.spaceId):null;
    const existing=workspaceReady
      ? await database.prepare("SELECT * FROM finance_budgets WHERE owner_id=? AND month=? AND category_id=? AND allocation_type='base' AND space_id IS ? LIMIT 1").bind(ownerId,month,categoryId,targetSpaceId).first<Row>()
      : await database.prepare("SELECT * FROM finance_budgets WHERE owner_id=? AND month=? AND category_id=? AND allocation_type='base' LIMIT 1").bind(ownerId,month,categoryId).first<Row>();
    const id=existing?String(existing.id):uid(),assigned=minor(body.assignedMinor,"La asignación"),concept="Asignación base";
    const linked=existing?await database.prepare("SELECT COALESCE(SUM(amount_minor),0) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").bind(ownerId,id).first<Row>():null;
    if(assigned<Number(linked?.total||0))throw new Error("El tope no puede quedar por debajo de las porciones vinculadas a tareas");
    const mutation=existing
      ? database.prepare("UPDATE finance_budgets SET assigned_minor=?,concept=?,concept_id=NULL,updated_at=? WHERE id=? AND owner_id=?").bind(assigned,concept,stamp,id,ownerId)
      : workspaceReady
        ? database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,NULL,'base',?,?)").bind(id,ownerId,month,categoryId,assigned,targetSpaceId,concept,stamp,stamp)
        : database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,NULL,'base',?,?)").bind(id,ownerId,month,categoryId,assigned,concept,stamp,stamp);
    await database.batch([mutation,database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"set",JSON.stringify({month,categoryId,assignedMinor:assigned}),stamp)]);
    return {id};
  }
  if (action === "finance.budget.update") {
    if (!schemaV18Ready) {
      const id=text(body.id,"La asignación",true),existing=await database.prepare("SELECT * FROM finance_budgets WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
      if(!existing)throw new DomainReferenceError("Asignación presupuestaria no encontrada");
      const month=text(body.month||existing.month,"El mes",true),categoryId=text(body.categoryId||existing.category_id,"La partida",true);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
      const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
      if(!category||String(category.kind)!=="expense")throw new Error("El presupuesto sólo admite partidas de gasto");
      const assigned=minor(body.assignedMinor,"La asignación"),concept=text(body.concept||existing.concept||"Asignación base","El concepto",true),allocationType=String(body.allocationType)==="additional"?"additional":"base";
      await database.batch([database.prepare("UPDATE finance_budgets SET month=?,category_id=?,assigned_minor=?,concept=?,allocation_type=?,updated_at=? WHERE id=? AND owner_id=?").bind(month,categoryId,assigned,concept,allocationType,stamp,id,ownerId),database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"updated",JSON.stringify({month,categoryId,assignedMinor:assigned,legacyV17:true}),stamp)]);
      return;
    }
    await requireV18();
    const detailReady = await budgetAllocationDetailReady(database);
    if (body.allocationDetail !== undefined && !detailReady) throw new DomainValidationError("budget_detail_schema_required", "El detalle de asignaciones requiere actualizar el esquema.");
    const allocationDetail = body.allocationDetail === undefined ? undefined : text(body.allocationDetail, "El detalle");
    if (allocationDetail !== undefined && allocationDetail.length > 1000) throw new Error("El detalle no puede superar 1000 caracteres");
    const id=text(body.id,"El presupuesto",true),existing=await database.prepare("SELECT * FROM finance_budgets WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!existing)throw new DomainReferenceError("Asignación presupuestaria no encontrada");
    const month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
    const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
    if(!category||String(category.kind)!=="expense")throw new Error("El presupuesto sólo admite partidas de gasto");
    const assigned=minor(body.assignedMinor,"La asignación"),allocationType=String(body.allocationType)==="additional"?"additional":"base";
    const workspaceReady=await financeWorkspaceSchemaReady(database);
    const targetSpaceId=workspaceReady?await financeBudgetSpaceId(database,ownerId,body.spaceId,existing.space_id):null;
    const conceptId=body.conceptId===undefined?(existing.concept_id?String(existing.concept_id):null):(body.conceptId?text(body.conceptId,"El concepto",true):null);
    const priorConceptId=existing.concept_id?String(existing.concept_id):null;
    const classificationChanged=month!==String(existing.month)||categoryId!==String(existing.category_id)||conceptId!==priorConceptId;
    const concept=conceptId?(classificationChanged?await validateConceptForCategory(categoryId,conceptId):await database.prepare("SELECT id,concept FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId,ownerId).first<Row>()):null;
    const linked=await database.prepare("SELECT COALESCE(SUM(amount_minor),0) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").bind(ownerId,id).first<Row>();
    if(assigned<Number(linked?.total||0))throw new Error("La asignación no puede quedar por debajo de sus porciones vinculadas a tareas");
    if(Number(linked?.total||0)>0&&(month!==String(existing.month)||categoryId!==String(existing.category_id)||conceptId!==(existing.concept_id?String(existing.concept_id):null)))throw new Error("Esta asignación está vinculada a tareas; ajusta sus relaciones por el flujo explícito de tarea");
    const legacyConcept=concept?String(concept.concept):text(body.concept||existing.concept||"Asignación base","El concepto",true);
    await database.batch([
      workspaceReady
        ? database.prepare("UPDATE finance_budgets SET month=?,category_id=?,assigned_minor=?,concept=?,concept_id=?,allocation_type=?,space_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(month,categoryId,assigned,legacyConcept,conceptId,allocationType,targetSpaceId,stamp,id,ownerId)
        : database.prepare("UPDATE finance_budgets SET month=?,category_id=?,assigned_minor=?,concept=?,concept_id=?,allocation_type=?,updated_at=? WHERE id=? AND owner_id=?").bind(month,categoryId,assigned,legacyConcept,conceptId,allocationType,stamp,id,ownerId),
      ...(allocationDetail !== undefined ? [database.prepare("UPDATE finance_budgets SET allocation_detail=? WHERE id=? AND owner_id=?").bind(allocationDetail,id,ownerId)] : []),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"updated",JSON.stringify({month,categoryId,assignedMinor:assigned,conceptId,allocationDetail}),stamp),
    ]);
    return;
  }
  if (action === "finance.budget.addition.create") {
    if (!schemaV18Ready) {
      const month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true);
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
      const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
      if(!category||String(category.kind)!=="expense")throw new Error("La categoría presupuestaria no es válida");
      const concept=text(body.concept,"El concepto",true),amount=minor(body.assignedMinor,"La asignación",false),id=uid();
      await database.batch([database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(id,ownerId,month,categoryId,amount,concept,"additional",stamp,stamp),database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"addition_created",JSON.stringify({month,categoryId,concept,amount,legacyV17:true}),stamp)]);
      return {id};
    }
    await requireV18();
    const detailReady = await budgetAllocationDetailReady(database);
    if (body.allocationDetail !== undefined && !detailReady) throw new DomainValidationError("budget_detail_schema_required", "El detalle de asignaciones requiere actualizar el esquema.");
    const allocationDetail = body.allocationDetail === undefined ? "" : text(body.allocationDetail, "El detalle");
    if (allocationDetail.length > 1000) throw new Error("El detalle no puede superar 1000 caracteres");
    const month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true),conceptId=text(body.conceptId,"El concepto",true);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
    await validateConceptForCategory(categoryId,conceptId);
    const concept=await database.prepare("SELECT concept FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId,ownerId).first<Row>();
    const amount=minor(body.assignedMinor,"La asignación",false),id=uid();
    const workspaceReady=await financeWorkspaceSchemaReady(database);
    const targetSpaceId=workspaceReady?await financeBudgetSpaceId(database,ownerId,body.spaceId):null;
    await database.batch([
      workspaceReady
        ? database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,ownerId,month,categoryId,amount,targetSpaceId,String(concept?.concept||""),conceptId,null,"additional",stamp,stamp)
        : database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id,ownerId,month,categoryId,amount,String(concept?.concept||""),conceptId,null,"additional",stamp,stamp),
      ...(detailReady && allocationDetail ? [database.prepare("UPDATE finance_budgets SET allocation_detail=? WHERE id=? AND owner_id=?").bind(allocationDetail,id,ownerId)] : []),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"addition_created",JSON.stringify({month,categoryId,conceptId,amountMinor:amount,allocationDetail}),stamp),
    ]);
    return {id};
  }
  if (action === "finance.budget.reconcile") {
    await requireV18();
    const workspaceReady=await financeWorkspaceSchemaReady(database);
    const month=text(body.month,"El mes",true),categoryId=text(body.categoryId,"La partida",true);
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error("Mes inválido");
    const targetSpaceId=workspaceReady?await financeBudgetSpaceId(database,ownerId,body.spaceId):null;
    const category=await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId,ownerId).first<Row>();
    if(!category||String(category.kind)!=="expense")throw new DomainReferenceError("La partida no existe o no es de gastos");
    const requested=Array.isArray(body.allocations)?body.allocations as Array<Record<string,unknown>>:[];
    if(requested.length>100)throw new Error("No puedes planificar más de 100 conceptos a la vez");
    const requestedIds=new Set<string>(), requestedConcepts=new Set<string>();
    for(const item of requested){
      const conceptId=text(item.conceptId,"El concepto",true);
      if(item.id){const id=text(item.id,"La asignación",true);if(requestedIds.has(id))throw new Error("Una asignación aparece más de una vez");requestedIds.add(id);}
      else {if(requestedConcepts.has(conceptId))throw new Error("El concepto aparece más de una vez en esta partida y mes");requestedConcepts.add(conceptId);}
      await validateConceptForCategory(categoryId,conceptId);
    }
    const current=workspaceReady
      ? await database.prepare("SELECT * FROM finance_budgets WHERE owner_id=? AND month=? AND category_id=? AND allocation_type='additional' AND concept_id IS NOT NULL AND space_id IS ?").bind(ownerId,month,categoryId,targetSpaceId).all<Row>()
      : await database.prepare("SELECT * FROM finance_budgets WHERE owner_id=? AND month=? AND category_id=? AND allocation_type='additional' AND concept_id IS NOT NULL").bind(ownerId,month,categoryId).all<Row>();
    const currentById=new Map(current.results.map((row)=>[String(row.id),row]));
    const statements:D1PreparedStatement[]=[];
    for(const item of requested){
      const conceptId=text(item.conceptId,"El concepto",true),amount=minor(item.assignedMinor,"La asignación"),concept=await database.prepare("SELECT concept FROM finance_concepts WHERE id=? AND owner_id=?").bind(conceptId,ownerId).first<Row>();
      if(item.id){
        const id=text(item.id,"La asignación",true),row=currentById.get(id);if(!row)throw new DomainReferenceError("Una asignación seleccionada no pertenece a esta partida y mes");
        const linked=await database.prepare("SELECT COALESCE(SUM(amount_minor),0) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").bind(ownerId,id).first<Row>();
        if(amount<Number(linked?.total||0))throw new Error("La asignación no puede quedar por debajo de las porciones vinculadas a tareas");
        if(Number(linked?.total||0)>0&&String(row.concept_id)!==conceptId)throw new Error("No puedes cambiar el concepto de una asignación vinculada a tareas");
        statements.push(database.prepare("UPDATE finance_budgets SET assigned_minor=?,concept=?,concept_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(amount,String(concept?.concept||""),conceptId,stamp,id,ownerId));
        statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"reconciled",JSON.stringify({month,categoryId,conceptId,amountMinor:amount,priorAmountMinor:Number(row.assigned_minor),idBound:true}),stamp));
      }else{
        const exists=current.results.some((row)=>String(row.concept_id)===conceptId);
        if(exists)throw new Error("Este concepto ya tiene una asignación en la partida y mes; edita la existente");
        const id=uid();statements.push(workspaceReady
          ? database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,ownerId,month,categoryId,amount,targetSpaceId,String(concept?.concept||""),conceptId,null,"additional",stamp,stamp)
          : database.prepare("INSERT INTO finance_budgets (id,owner_id,month,category_id,assigned_minor,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id,ownerId,month,categoryId,amount,String(concept?.concept||""),conceptId,null,"additional",stamp,stamp));
        statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"created",JSON.stringify({month,categoryId,conceptId,amountMinor:amount,origin:"budget_reconcile"}),stamp));
      }
    }
    for(const row of current.results){const id=String(row.id);if(requestedIds.has(id)||requested.some((item)=>!item.id&&String(item.conceptId)===String(row.concept_id)))continue;
      const linked=await database.prepare("SELECT COUNT(*) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").bind(ownerId,id).first<Row>();
      if(Number(linked?.total||0)>0)throw new Error("No se puede quitar una asignación vinculada a tareas; revisa sus porciones explícitamente");
      statements.push(database.prepare("DELETE FROM finance_budgets WHERE id=? AND owner_id=?").bind(id,ownerId));
      statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"deleted",JSON.stringify({month,categoryId,conceptId:row.concept_id,amountMinor:Number(row.assigned_minor),origin:"budget_reconcile"}),stamp));
    }
    await database.batch(statements);
    return;
  }
  if (action === "finance.budget.delete") {
    const id=text(body.id,"El presupuesto",true),existing=await database.prepare("SELECT * FROM finance_budgets WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    if(!existing)throw new DomainReferenceError("Asignación presupuestaria no encontrada");
    if(schemaV18Ready){
      const linked=await database.prepare("SELECT COUNT(*) AS total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").bind(ownerId,id).first<Row>();
      if(Number(linked?.total||0)>0)throw new Error("No se puede eliminar una asignación vinculada a tareas; ajusta primero sus porciones sin borrar la relación histórica");
    }
    await database.batch([
      database.prepare("DELETE FROM finance_budgets WHERE id=? AND owner_id=?").bind(id,ownerId),
      database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"budget",id,"deleted",JSON.stringify({
        month: String(existing.month), categoryId: String(existing.category_id), conceptId: existing.concept_id || null,
        concept: String(existing.concept || ""), allocationType: String(existing.allocation_type || "base"),
        assignedMinor: Number(existing.assigned_minor || 0), spaceId: existing.space_id || null,
        sourceTaskId: existing.source_task_id || null, allocationDetail: String(existing.allocation_detail || ""),
      }),stamp),
    ]);
    return;
  }
  if (action === "finance.obligation.stop") {
    const id = text(body.id, "La obligación", true);
    const obligation = await database.prepare("SELECT id,active,stopped_from_month FROM finance_obligations WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!obligation) throw new DomainReferenceError("Obligación no encontrada");
    if (obligation.stopped_from_month) throw new Error("Esta obligación ya tiene una detención programada");
    if (Number(obligation.active) !== 1) throw new Error("Esta obligación ya no está activa");
    const currentMonth = today().slice(0, 7);
    const effectiveMonth = text(body.effectiveMonth, "El mes de detención", true);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(effectiveMonth) || ![currentMonth, shiftMonth(currentMonth, 1)].includes(effectiveMonth)) {
      throw new Error("La detención solo puede comenzar este mes o el próximo");
    }
    await database.batch([
      database.prepare("UPDATE finance_obligations SET active=0,stopped_from_month=?,updated_at=? WHERE id=? AND owner_id=?").bind(effectiveMonth, stamp, id, ownerId),
      database.prepare("UPDATE finance_obligation_occurrences SET status='cancelled',updated_at=? WHERE owner_id=? AND obligation_id=? AND due_date>=? AND status IN ('pending','partial')").bind(stamp, ownerId, id, `${effectiveMonth}-01`),
    ]);
    await audit(ownerId, "obligation", id, "stopped", { effectiveMonth });
    return;
  }
  if (action === "finance.obligation.reactivate") {
    const id = text(body.id, "La obligación", true);
    const existing = await database.prepare("SELECT * FROM finance_obligations WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!existing || !existing.stopped_from_month || Number(existing.active) === 1) throw new DomainReferenceError("No se encontró una obligación detenida para reactivar");
    const requestedDue = date(body.nextDueDate, "El próximo vencimiento", true);
    const openOccurrence = await database.prepare("SELECT id,due_date,status,paid_minor FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=? AND status IN ('pending','partial') ORDER BY due_date,created_at LIMIT 1").bind(ownerId, id).first<Row>();
    if (openOccurrence && String(openOccurrence.due_date) !== requestedDue) {
      const status = String(openOccurrence.status) === "partial" ? "parcial" : "pendiente";
      throw new Error(`Hay un vencimiento ${status} para ${String(openOccurrence.due_date)}. Para conservarlo sin alterar su historial, reactiva con esa fecha o resuélvelo antes de solicitar ${requestedDue}.`);
    }
    const cancelledOccurrence = openOccurrence ? null : await database.prepare("SELECT id,due_date,expected_minor,paid_minor FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=? AND due_date=? AND status='cancelled' ORDER BY created_at LIMIT 1").bind(ownerId, id, requestedDue).first<Row>();
    const reusableOccurrence = openOccurrence || cancelledOccurrence;
    const duplicate = await database.prepare("SELECT id,status FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=? AND due_date=? AND id!=? LIMIT 1").bind(ownerId, id, requestedDue, reusableOccurrence?.id || "").first<Row>();
    if (duplicate) throw new Error("Ya existe un vencimiento con esa fecha; elige otra fecha para evitar duplicados");
    const updateBody = {
      ...body,
      title: body.title ?? existing.title,
      concept: Object.prototype.hasOwnProperty.call(body, "concept") ? body.concept : existing.concept,
      kind: body.kind ?? existing.kind,
      expectedAmountMinor: body.expectedAmountMinor ?? existing.expected_amount_minor,
      reservedMinor: body.reservedMinor ?? existing.reserved_minor,
      accountId: Object.prototype.hasOwnProperty.call(body, "accountId") ? body.accountId : existing.account_id,
      categoryId: Object.prototype.hasOwnProperty.call(body, "categoryId") ? body.categoryId : existing.category_id,
      frequency: body.frequency ?? existing.frequency,
      incomePaymentMode: body.incomePaymentMode ?? existing.income_payment_mode,
      expensePaymentMode: body.expensePaymentMode ?? existing.expense_payment_mode,
      nextDueDate: requestedDue,
    };
    const update = await prepareObligationUpdate(ownerId, stamp, updateBody, existing, reusableOccurrence, validateConceptForCategory);
    const statements: D1PreparedStatement[] = [...update.statements,
      database.prepare("UPDATE finance_obligations SET active=1,stopped_from_month=NULL,updated_at=? WHERE id=? AND owner_id=?").bind(stamp, id, ownerId),
    ];
    if (!reusableOccurrence) {
      statements.push(database.prepare("INSERT INTO finance_obligation_occurrences (id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(uid(), ownerId, id, requestedDue, update.amount, 0, "pending", null, stamp, stamp));
    }
    await database.batch(statements);
    await audit(ownerId, "obligation", id, "reactivated", {
      nextDueDate: requestedDue,
      reusedOccurrence: !!reusableOccurrence,
      kind: update.kind,
      amount: update.amount,
      frequency: update.frequency,
      incomePaymentMode: update.incomeMode,
      expensePaymentMode: update.expenseMode,
      incomeReliable: update.incomeReliable,
    });
    return;
  }
  if (action === "finance.obligation.create") {
    const id = uid();
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const obligationConceptReady = await financeObligationConceptSchemaReady(database);
    const spaceId = workspaceReady ? await financeBudgetSpaceId(database, ownerId, body.spaceId) : null;
    await requireAccountSpace(database, ownerId, body.accountId);
    const amount = minor(body.expectedAmountMinor, "El importe", false);
    const concept = text(body.concept || body.title, "El concepto", true);
    const due = date(body.nextDueDate, "El vencimiento", true);
    const frequency = ["once", "weekly", "monthly", "yearly"].includes(String(body.frequency)) ? String(body.frequency) : "monthly";
    const kind = String(body.kind) === "income" ? "income" : "expense";
    const incomeMode = paymentMode(body.incomePaymentMode);
    const expenseMode = paymentMode(body.expensePaymentMode);
    const incomeReliable = kind === "income" ? nullableBoolean(body.incomeReliable, "La certeza del ingreso") : null;
    const incomeReliableValue = incomeReliable === null ? null : Number(incomeReliable);
    const reserved = kind === "expense" ? minor(body.reservedMinor || 0, "La reserva") : 0;
    if (reserved > amount) throw new Error("La reserva no puede superar el importe esperado del próximo vencimiento");
    const occurrenceId = uid();
    await requireAccountSpace(database, ownerId, body.accountId);
    if(body.accountId) await owned("finance_accounts",String(body.accountId),ownerId);
    let categoryId = body.categoryId ? String(body.categoryId) : "";
    if (kind === "expense" && !categoryId) {
      const fallback = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND kind='expense' AND name='Compromisos' LIMIT 1").bind(ownerId).first<Row>();
      categoryId = fallback ? String(fallback.id) : "";
    }
    if(categoryId) {
      const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId, ownerId).first<Row>();
      if (!category || String(category.kind) !== kind) throw new Error("La categoría no corresponde al tipo de obligación");
    }
    if (kind === "expense" && !categoryId) throw new Error("Toda obligación de gasto necesita una categoría presupuestaria");
    const conceptId = kind === "expense" && body.conceptId ? text(body.conceptId, "El concepto presupuestario", true) : null;
    if (body.conceptId && kind !== "expense") throw new DomainValidationError("obligation_concept_invalid", "El concepto presupuestario solo se aplica a obligaciones de gasto.");
    const budgetCoverageScope = obligationBudgetCoverageScope(body.budgetCoverageScope, kind, conceptId);
    if (conceptId && !obligationConceptReady) throw new DomainValidationError("obligation_concept_schema_required", "La relación explícita con conceptos requiere el esquema financiero v33; no se guardó ningún cambio.");
    if (budgetCoverageScope && !obligationConceptReady) throw new DomainValidationError("obligation_coverage_schema_required", "El alcance explícito de cobertura requiere el esquema financiero v33; no se guardó ningún cambio.");
    if (conceptId) { await requireV18(); await validateConceptForCategory(categoryId, conceptId); }
    const coveredByBudget = kind === "expense" && budgetCoverageScope !== "additional";
    const obligationColumns = ["id", "owner_id", "title", "concept", "kind", "expected_amount_minor", "reserved_minor", "account_id", "category_id"];
    const obligationValues: unknown[] = [id, ownerId, text(body.title, "El título", true), concept, kind, amount, reserved, body.accountId || null, categoryId || null];
    if (obligationConceptReady) { obligationColumns.push("concept_id", "budget_coverage_scope"); obligationValues.push(conceptId, budgetCoverageScope); }
    if (workspaceReady) { obligationColumns.push("space_id"); obligationValues.push(spaceId); }
    obligationColumns.push("frequency", "covered_by_budget", "reserve_month", "income_payment_mode", "expense_payment_mode", "income_reliable", "next_due_date", "active", "stopped_from_month", "created_at", "updated_at");
    obligationValues.push(frequency, coveredByBudget ? 1 : 0, reserved ? today().slice(0, 7) : "", incomeMode, expenseMode, incomeReliableValue, due, 1, null, stamp, stamp);
    await database.batch([
      database.prepare(`INSERT INTO finance_obligations (${obligationColumns.join(",")}) VALUES (${obligationColumns.map(() => "?").join(",")})`).bind(...obligationValues),
      database.prepare("INSERT INTO finance_obligation_occurrences (id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(occurrenceId, ownerId, id, due, amount, 0, "pending", null, stamp, stamp),
    ]);
    await audit(ownerId, "obligation", id, "created", { incomePaymentMode: incomeMode, expensePaymentMode: expenseMode, incomeReliable, spaceId });
    return { id: id };
  }
  if (action === "finance.obligation.update") {
    const id = text(body.id, "La obligación", true);
    const existing = await database.prepare("SELECT * FROM finance_obligations WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!existing) throw new DomainReferenceError("Obligación no encontrada");
    const update = await prepareObligationUpdate(ownerId, stamp, body, existing, undefined, validateConceptForCategory);
    await database.batch(update.statements);
    await audit(ownerId, "obligation", id, "updated", { kind: update.kind, amount: update.amount, due: update.due, frequency: update.frequency, incomePaymentMode: update.incomeMode, expensePaymentMode: update.expenseMode, incomeReliable: update.incomeReliable });
    return;
  }
  if (action === "finance.obligation.pay") {
    const occurrenceId = text(body.occurrenceId, "La ocurrencia", true);
    const occurrence = await database.prepare("SELECT * FROM finance_obligation_occurrences WHERE id=? AND owner_id=?").bind(occurrenceId, ownerId).first<Row>();
    if (!occurrence) throw new DomainReferenceError("Vencimiento no encontrado");
    if (String(occurrence.status) === "cancelled") throw new Error("Este vencimiento está cancelado y no admite pagos ni cobros");
    const obligation = await database.prepare("SELECT * FROM finance_obligations WHERE id=? AND owner_id=?").bind(occurrence.obligation_id, ownerId).first<Row>();
    if (!obligation) throw new DomainReferenceError("Obligación no encontrada");
    const accountId = text(body.accountId || obligation.account_id, "La cuenta", true);
    const account = await database.prepare("SELECT * FROM finance_accounts WHERE id=? AND owner_id=?").bind(accountId, ownerId).first<Row>();
    if (!account || Number(account.archived) === 1) throw new DomainReferenceError("La cuenta no existe o está archivada");
    const occurredOn = date(body.occurredOn || today(), "La fecha", true);
    if (occurredOn > today()) throw new Error("Un pago o cobro de obligación no puede registrarse en el futuro");
    if (occurredOn < String(account.opening_balance_date)) throw new Error("La fecha no puede ser anterior al saldo inicial de la cuenta");
    const remaining = Number(occurrence.expected_minor) - Number(occurrence.paid_minor);
    if (remaining <= 0) throw new Error("Este vencimiento ya está pagado");
    const paid = minor(body.amountMinor, "El pago", false);
    const type = String(obligation.kind) === "income" ? "income" : "expense";
    const variableMode = type === "income"
      ? paymentMode(obligation.income_payment_mode) === "variable"
      : paymentMode(obligation.expense_payment_mode) === "variable";
    const storedObligationConceptId = type === "expense" && obligation.concept_id ? String(obligation.concept_id) : null;
    if (storedObligationConceptId && body.conceptId && String(body.conceptId) !== storedObligationConceptId) {
      throw new DomainValidationError("obligation_concept_mismatch", "El pago debe conservar el concepto presupuestario explícito de su obligación.");
    }
    const requestedPaymentConceptId = body.conceptId || storedObligationConceptId;
    const conceptId = schemaV18Ready && type === "expense" && requestedPaymentConceptId ? text(requestedPaymentConceptId,"El concepto",true) : null;
    const detail=schemaV18Ready ? text(body.detail,"El detalle").slice(0,2000) : "";
    const description=schemaV18Ready && type === "expense" && conceptId
      ? String((await validateConceptForCategory(String(obligation.category_id||""),conceptId, conceptId === storedObligationConceptId)).concept)
      : text(body.description !== undefined ? body.description : (obligation.concept || obligation.title), "La descripción", true);
    const paymentMethod = type === "expense" && String(body.paymentMethod) === "transfer" ? "transfer" : "standard";
    const counterpartyBank = paymentMethod === "transfer" ? text(body.counterpartyBank, "El banco destino", true) : "";
    let transferMode: string | null = null;
    let transferFeeTerms: { rateBps: number; surchargeMinor: number } | null = null;
    let feeMinor = 0;
    let feeCategoryId: string | null = null;
    if (paymentMethod === "transfer") {
      const sourceBank = text(account.bank_name, "El banco de origen", true);
      const sameBank = normalizeBankName(sourceBank) === normalizeBankName(counterpartyBank);
      const requestedMode = String(body.transferMode || (sameBank ? "same_bank" : "ach"));
      if (sameBank && requestedMode !== "same_bank") throw new Error("El banco destino coincide con el de origen; usa transferencia al mismo banco");
      if (!sameBank && !["ach", "lbtr"].includes(requestedMode)) throw new Error("Selecciona ACH o LBTR para una transferencia interbancaria");
      transferMode = sameBank ? "same_bank" : requestedMode;
      const settings = await database.prepare("SELECT * FROM finance_settings WHERE owner_id=?").bind(ownerId).first<Row>();
      const targetBankId = await bankIdForName(database, ownerId, counterpartyBank);
      transferFeeTerms = transferFeeTermsFor(transferMode, sourceBank, counterpartyBank, await transferSettingsFor(database, ownerId, settings), await bankIdForAccount(database, ownerId, account), targetBankId);
      feeMinor = transferFeeFromTerms(paid, transferFeeTerms);
      const feeCategory = await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name=? AND kind='expense' LIMIT 1").bind(ownerId, "Comisiones bancarias").first<Row>();
      feeCategoryId = feeMinor > 0 && feeCategory?.id ? String(feeCategory.id) : null;
    }
    await sharedTask(type === "expense" ? body.taskId : null);
    await shared("home_projects", type === "expense" ? body.projectId : null);
    const transactionId = uid();
    const totalPaid = Number(occurrence.paid_minor) + paid;
    const shortfall = totalPaid < Number(occurrence.expected_minor);
    if (variableMode && shortfall && typeof body.keepShortfall !== "boolean") {
      throw new Error("Indica explícitamente si el faltante variable debe quedar pendiente o cerrar este vencimiento");
    }
    const keepShortfall = variableMode && shortfall && body.keepShortfall === true;
    const full = !shortfall || (variableMode && !keepShortfall);
    const reservation = String(obligation.kind) === "expense" ? consumeReservation(Number(obligation.reserved_minor), paid) : { consumedMinor: 0, remainingReservedMinor: Number(obligation.reserved_minor) };
    const reservationMonth = reservation.consumedMinor ? String(obligation.reserve_month || "") : "";
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const paymentColumns = schemaV18Ready
      ? ["id","owner_id","type","account_id","destination_account_id","amount_minor","transfer_mode","fee_minor","payment_method","counterparty_bank","fee_category_id","occurred_on","status","category_id","concept_id","detail","concept_review_status","task_id","project_id","description","obligation_occurrence_id","reservation_consumed_minor","reservation_month","goal_id","goal_reservation_consumed_minor"]
      : ["id","owner_id","type","account_id","destination_account_id","amount_minor","transfer_mode","fee_minor","payment_method","counterparty_bank","fee_category_id","occurred_on","status","category_id","task_id","project_id","description","obligation_occurrence_id","reservation_consumed_minor","reservation_month","goal_id","goal_reservation_consumed_minor","recharge_tax_minor"];
    const paymentValues: unknown[] = schemaV18Ready
      ? [transactionId,ownerId,type,accountId,null,paid,transferMode,feeMinor,paymentMethod,counterpartyBank,feeCategoryId,occurredOn,"confirmed",obligation.category_id||null,conceptId,detail,type==="expense"&&!conceptId?"pending":"reviewed",type==="expense"?body.taskId||null:null,type==="expense"?body.projectId||null:null,description,occurrenceId,reservation.consumedMinor,reservationMonth,null,0]
      : [transactionId,ownerId,type,accountId,null,paid,transferMode,feeMinor,paymentMethod,counterpartyBank,feeCategoryId,occurredOn,"confirmed",obligation.category_id||null,type==="expense"?body.taskId||null:null,type==="expense"?body.projectId||null:null,description,occurrenceId,reservation.consumedMinor,reservationMonth,null,0,0];
    if (await financeObligationConceptSchemaReady(database)) {
      paymentColumns.push("obligation_coverage_snapshot");
      paymentValues.push(type === "expense" ? paymentCoverageSnapshot(readBudgetCoverageScope(obligation.budget_coverage_scope), storedObligationConceptId) : null);
    }
    if (workspaceReady) {
      paymentColumns.push("source_account_name_snapshot","source_bank_name_snapshot","source_bank_id_snapshot","destination_account_name_snapshot","destination_bank_name_snapshot","destination_bank_id_snapshot","transfer_fee_rate_bps_snapshot","transfer_fee_surcharge_minor_snapshot");
      paymentValues.push(String(account.name||""),String(account.bank_name||""),await bankIdForAccount(database,ownerId,account),null,paymentMethod==="transfer"?counterpartyBank:null,paymentMethod==="transfer"?await bankIdForName(database,ownerId,counterpartyBank):null,transferFeeTerms?.rateBps??null,transferFeeTerms?.surchargeMinor??null);
    }
    paymentColumns.push("voided_at","created_at","updated_at");paymentValues.push(null,stamp,stamp);
    const paymentInsert = database.prepare(`INSERT INTO finance_transactions (${paymentColumns.join(",")}) VALUES (${paymentColumns.map(()=>"?").join(",")})`).bind(...paymentValues);
    const statements:D1PreparedStatement[] = [
      paymentInsert,
      database.prepare("UPDATE finance_obligation_occurrences SET paid_minor=?,status=?,transaction_id=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(totalPaid, full ? "paid" : "partial", transactionId, stamp, occurrenceId, ownerId),
      database.prepare("UPDATE finance_obligations SET reserved_minor=?,reserve_month=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(reservation.remainingReservedMinor, reservation.remainingReservedMinor ? String(obligation.reserve_month || today().slice(0, 7)) : "", stamp, obligation.id, ownerId),
    ];
    if (full && String(obligation.frequency) !== "once") {
      const existingNext = await database.prepare("SELECT id,due_date FROM finance_obligation_occurrences WHERE owner_id=? AND obligation_id=? AND id!=? AND status IN ('pending','partial') AND due_date>? ORDER BY due_date,created_at LIMIT 1").bind(ownerId, obligation.id, occurrenceId, String(occurrence.due_date)).first<Row>();
      const due = existingNext ? String(existingNext.due_date) : nextRecurringDate(String(occurrence.due_date), String(obligation.frequency));
      const stopMonth = obligation.stopped_from_month ? String(obligation.stopped_from_month) : null;
      if (!stopMonth || due.slice(0, 7) < stopMonth) {
        statements.push(database.prepare("UPDATE finance_obligations SET next_due_date=?,updated_at=? WHERE id=? AND owner_id=?").bind(due, stamp, obligation.id, ownerId));
        if (!existingNext) statements.push(database.prepare("INSERT INTO finance_obligation_occurrences (id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
          .bind(uid(), ownerId, obligation.id, due, obligation.expected_amount_minor, 0, "pending", null, stamp, stamp));
      }
    } else if (full) statements.push(database.prepare("UPDATE finance_obligations SET active=0,updated_at=? WHERE id=? AND owner_id=?").bind(stamp, obligation.id, ownerId));
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(),ownerId,"obligation",String(obligation.id),full?"paid":"partially_paid",JSON.stringify({paid,feeMinor,paymentMethod,taskId:body.taskId||null,projectId:body.projectId||null,conceptId,detail,transactionId}),stamp));
    await database.batch(statements);
    return { id: transactionId };
  }
  if (action === "finance.goal.create") {
    const id = uid();
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const spaceId = workspaceReady ? await financeBudgetSpaceId(database, ownerId, body.spaceId) : null;
    await requireAccountSpace(database, ownerId, body.accountId);
    if(body.accountId) await owned("finance_accounts",String(body.accountId),ownerId);
    let categoryId = body.categoryId ? String(body.categoryId) : "";
    if (!categoryId) categoryId = String((await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name='Metas' AND kind='expense' LIMIT 1").bind(ownerId).first<Row>())?.id || "");
    const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId, ownerId).first<Row>();
    if (!category || String(category.kind) !== "expense") throw new Error("La categoría de la meta debe ser de gasto");
    await sharedTask(body.linkedTaskId); await shared("home_projects",body.linkedProjectId);
    const values = [id, ownerId, text(body.title, "El nombre", true), minor(body.targetMinor, "La meta", false), 0, 0, date(body.targetDate, "La fecha objetivo"), text(body.priority, "La prioridad") || "media", body.accountId || null, categoryId];
    if (workspaceReady) {
      await database.prepare("INSERT INTO finance_goals (id,owner_id,title,target_minor,reserved_minor,used_minor,target_date,priority,account_id,category_id,space_id,covered_by_budget,linked_task_id,linked_project_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(...values, spaceId, 1, body.linkedTaskId || null, body.linkedProjectId || null, "active", stamp, stamp).run();
    } else {
      await database.prepare("INSERT INTO finance_goals (id,owner_id,title,target_minor,reserved_minor,used_minor,target_date,priority,account_id,category_id,covered_by_budget,linked_task_id,linked_project_id,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .bind(...values, 1, body.linkedTaskId || null, body.linkedProjectId || null, "active", stamp, stamp).run();
    }
    await audit(ownerId, "goal", id, "created", { spaceId });
    return { id: id };
  }
  if (action === "finance.goal.update") {
    const id = text(body.id, "La meta", true);
    const goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(id, ownerId).first<Row>();
    if (!goal) throw new DomainReferenceError("Meta no encontrada");
    if (body.accountId) await owned("finance_accounts", String(body.accountId), ownerId);
    await sharedTask(body.linkedTaskId); await shared("home_projects", body.linkedProjectId);
    const target = minor(body.targetMinor, "La meta", false);
    const reserved = Number(goal.reserved_minor || 0), used = Number(goal.used_minor || 0);
    if (target < reserved + used) throw new Error("El objetivo no puede ser menor que lo ya reservado y utilizado");
    const categoryId = body.categoryId ? String(body.categoryId) : String((await database.prepare("SELECT id FROM finance_categories WHERE owner_id=? AND name='Metas' AND kind='expense' LIMIT 1").bind(ownerId).first<Row>())?.id || "");
    const category = await database.prepare("SELECT id,kind FROM finance_categories WHERE id=? AND owner_id=?").bind(categoryId, ownerId).first<Row>();
    if (!category || String(category.kind) !== "expense") throw new Error("La categoría de la meta debe ser de gasto");
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const requestedSpace = Object.prototype.hasOwnProperty.call(body, "spaceId") ? body.spaceId : goal.space_id || undefined;
    const spaceId = workspaceReady ? await financeBudgetSpaceId(database, ownerId, requestedSpace) : null;
    const status = used >= target ? "completed" : reserved + used >= target ? "funded" : "active";
    if (workspaceReady) {
      await database.prepare("UPDATE finance_goals SET title=?,target_minor=?,target_date=?,priority=?,account_id=?,category_id=?,space_id=?,covered_by_budget=1,linked_task_id=?,linked_project_id=?,status=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(text(body.title, "El nombre", true), target, date(body.targetDate, "La fecha objetivo"), text(body.priority, "La prioridad") || "media", body.accountId || null, categoryId, spaceId, body.linkedTaskId || null, body.linkedProjectId || null, status, stamp, id, ownerId).run();
    } else {
      await database.prepare("UPDATE finance_goals SET title=?,target_minor=?,target_date=?,priority=?,account_id=?,category_id=?,covered_by_budget=1,linked_task_id=?,linked_project_id=?,status=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(text(body.title, "El nombre", true), target, date(body.targetDate, "La fecha objetivo"), text(body.priority, "La prioridad") || "media", body.accountId || null, categoryId, body.linkedTaskId || null, body.linkedProjectId || null, status, stamp, id, ownerId).run();
    }
    await audit(ownerId, "goal", id, "updated", { target, categoryId, spaceId });
    return;
  }
  if (action === "finance.goal.contribute") {
    const goalId = text(body.goalId, "La meta", true);
    const goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(goalId, ownerId).first<Row>();
    if (!goal) throw new DomainReferenceError("Meta no encontrada");
    const amount = minor(body.amountMinor, "El aporte", false);
    const remaining = Number(goal.target_minor) - Number(goal.reserved_minor) - Number(goal.used_minor || 0);
    if (remaining <= 0) throw new Error("La meta ya está financiada");
    if (amount > remaining) throw new Error("El aporte no puede superar lo que falta para completar la meta");
    const occurredOn = date(body.occurredOn || today(), "La fecha", true);
    if (occurredOn > today()) throw new Error("Un aporte a una meta no puede registrarse en el futuro");
    const next = Number(goal.reserved_minor) + amount;
    const totalFunded = next + Number(goal.used_minor || 0);
    const entryId = uid();
    await database.batch([
      database.prepare("UPDATE finance_goals SET reserved_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?")
        .bind(next, totalFunded >= Number(goal.target_minor) ? "funded" : "active", stamp, goalId, ownerId),
      database.prepare("INSERT INTO finance_goal_entries (id,owner_id,goal_id,amount_minor,occurred_on,concept,note,voided_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .bind(entryId, ownerId, goalId, amount, occurredOn, String(goal.title), text(body.note, "La nota"), null, stamp, stamp),
    ]);
    await audit(ownerId, "goal", goalId, "contribution", { amount });
    return { id: entryId };
  }
  if (action === "finance.goal.entry.update") {
    const entryId = text(body.id, "El aporte", true);
    const entry = await database.prepare("SELECT * FROM finance_goal_entries WHERE id=? AND owner_id=?").bind(entryId, ownerId).first<Row>();
    if (!entry || entry.voided_at) throw new DomainReferenceError("Aporte no encontrado o ya revertido");
    const goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(entry.goal_id, ownerId).first<Row>();
    if (!goal) throw new DomainReferenceError("Meta no encontrada");
    const amount = minor(body.amountMinor, "El aporte", false);
    const delta = amount - Number(entry.amount_minor);
    const reserved = Number(goal.reserved_minor || 0);
    if (delta < 0 && -delta > reserved) throw new Error("No puedes reducir una parte de la reserva que ya fue utilizada en un gasto");
    if (delta > 0 && delta > Number(goal.target_minor) - reserved - Number(goal.used_minor || 0)) throw new Error("El aporte supera lo que falta para completar la meta");
    const next = reserved + delta, used = Number(goal.used_minor || 0), target = Number(goal.target_minor);
    const status = used >= target ? "completed" : next + used >= target ? "funded" : "active";
    await database.batch([
      database.prepare("UPDATE finance_goal_entries SET amount_minor=?,updated_at=? WHERE id=? AND owner_id=?").bind(amount, stamp, entryId, ownerId),
      database.prepare("UPDATE finance_goals SET reserved_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?").bind(next, status, stamp, goal.id, ownerId),
    ]);
    await audit(ownerId, "goal", String(goal.id), "contribution_updated", { entryId, previous: entry.amount_minor, amount });
    return;
  }
  if (action === "finance.goal.entry.revert") {
    const entryId = text(body.id, "El aporte", true);
    const entry = await database.prepare("SELECT * FROM finance_goal_entries WHERE id=? AND owner_id=?").bind(entryId, ownerId).first<Row>();
    if (!entry || entry.voided_at) throw new DomainReferenceError("Aporte no encontrado o ya revertido");
    const goal = await database.prepare("SELECT * FROM finance_goals WHERE id=? AND owner_id=?").bind(entry.goal_id, ownerId).first<Row>();
    if (!goal) throw new DomainReferenceError("Meta no encontrada");
    const amount = Number(entry.amount_minor), reserved = Number(goal.reserved_minor || 0);
    if (amount > reserved) throw new Error("Este aporte ya fue utilizado total o parcialmente y no puede revertirse completo");
    const next = reserved - amount, used = Number(goal.used_minor || 0), target = Number(goal.target_minor);
    const status = used >= target ? "completed" : next + used >= target ? "funded" : "active";
    await database.batch([
      database.prepare("UPDATE finance_goal_entries SET voided_at=?,updated_at=? WHERE id=? AND owner_id=?").bind(stamp, stamp, entryId, ownerId),
      database.prepare("UPDATE finance_goals SET reserved_minor=?,status=?,updated_at=? WHERE id=? AND owner_id=?").bind(next, status, stamp, goal.id, ownerId),
    ]);
    await audit(ownerId, "goal", String(goal.id), "contribution_reverted", { entryId, amount });
    return;
  }
  if (action === "finance.settings.update") {
    const profiles = transferProfiles(body.transferBankFees);
    const baseValues = [minor(body.safetyBufferMinor, "El colchón"), text(body.timezone, "La zona horaria") || "America/Santo_Domingo", rateBps(body.transferSameBankRateBps ?? 0, "El porcentaje del mismo banco"), rateBps(body.transferAchRateBps ?? 0, "El porcentaje ACH"), minor(body.transferLbtrSurchargeMinor ?? 0, "El cargo adicional LBTR"), JSON.stringify(profiles)];
    const hasRechargeRateColumn = body.rechargeTaxRateBps !== undefined && await tableHasColumn(database, "finance_settings", "recharge_tax_rate_bps");
    if (body.rechargeTaxRateBps !== undefined && !hasRechargeRateColumn) throw new Error("El esquema para configurar la tasa de recarga aún no está instalado");
    let rechargeTaxRateBps: number | undefined;
    if (hasRechargeRateColumn) {
      rechargeTaxRateBps = rateBps(body.rechargeTaxRateBps, "La tasa de recarga");
      if (rechargeTaxRateBps > 10_000) throw new Error("La tasa de recarga no puede superar 100 %");
      await database.prepare("UPDATE finance_settings SET safety_buffer_minor=?,timezone=?,transfer_same_bank_rate_bps=?,transfer_ach_rate_bps=?,transfer_lbtr_surcharge_minor=?,transfer_bank_fees_json=?,recharge_tax_rate_bps=?,updated_at=? WHERE owner_id=?")
        .bind(...baseValues, rechargeTaxRateBps, stamp, ownerId).run();
    } else {
      await database.prepare("UPDATE finance_settings SET safety_buffer_minor=?,timezone=?,transfer_same_bank_rate_bps=?,transfer_ach_rate_bps=?,transfer_lbtr_surcharge_minor=?,transfer_bank_fees_json=?,updated_at=? WHERE owner_id=?")
        .bind(...baseValues, stamp, ownerId).run();
    }
    await audit(ownerId, "settings", ownerId, "updated", hasRechargeRateColumn ? { rechargeTaxRateBps } : {});
    return;
  }
  if (action === "backup.restoreV2" || action === "backup.validateV2") {
    const source = body.data as Record<string, unknown>;
    assertRestorableLogicalBackupReferences(source);
    if (!source || Number(source.version) !== 2 || !Array.isArray(source.areas) || !Array.isArray(source.projects) || !Array.isArray(source.events)) {
      throw new Error("El respaldo integral no es válido o pertenece a una versión incompatible");
    }
    const finance = source.finance as Record<string, unknown>;
    if (!finance || !Array.isArray(finance.accounts) || !Array.isArray(finance.categories) || !Array.isArray(finance.transactions)) {
      throw new Error("El respaldo no contiene una estructura financiera válida");
    }
    const rows = (value: unknown) => Array.isArray(value) ? value as Record<string, unknown>[] : [];
    const workspaceReady = await financeWorkspaceSchemaReady(database);
    const shopping = source.shopping && typeof source.shopping === "object" && !Array.isArray(source.shopping)
      ? source.shopping as Record<string, unknown>
      : null;
    if (shopping && Object.entries(shopping).some(([key, value]) => key !== "available" && Array.isArray(value) && value.length > 0)) {
      throw new Error("Este respaldo contiene datos de Compras, cuya restauración aún no está disponible. No se aplicó ningún cambio.");
    }
    const [hasRechargeTaxColumn, hasRechargeRateColumn, obligationColumnResult] = await Promise.all([
      tableHasColumn(database, "finance_transactions", "recharge_tax_minor"),
      tableHasColumn(database, "finance_settings", "recharge_tax_rate_bps"),
      database.prepare("PRAGMA table_info(finance_obligations)").all<Row>(),
    ]);
    const obligationColumns = new Set(obligationColumnResult.results.map((column) => String(column.name)));
    const hasIncomePaymentModeColumn = obligationColumns.has("income_payment_mode"), hasExpensePaymentModeColumn = obligationColumns.has("expense_payment_mode"), hasIncomeReliableColumn = obligationColumns.has("income_reliable"), hasStoppedFromMonthColumn = obligationColumns.has("stopped_from_month");
    if ((!hasRechargeTaxColumn || !hasRechargeRateColumn) && rows(finance.transactions).some((row) => String(row.paymentMethod) === "recharge")) throw new Error("Este respaldo contiene recargas; instala primero el esquema compatible antes de restaurarlo");
    const ids = (value: unknown, label: string) => {
      const list = rows(value).map((x) => String(x.id || ""));
      if (list.some((x) => !x) || new Set(list).size !== list.length) throw new Error(`${label} contiene identificadores inválidos`);
      return new Set(list);
    };
    const areaIds = ids(source.areas, "Las áreas");
    const projectIds = ids(source.projects, "Los proyectos");
    const accountIds = ids(finance.accounts, "Las cuentas");
    const categoryIds = ids(finance.categories, "Las categorías");
    const bankRows = rows(finance.banks);
    const spaceRows = rows(finance.spaces);
    const bankIds = ids(bankRows, "Los bancos");
    const spaceIds = ids(spaceRows, "Los espacios financieros");
    const fundBackup = finance.fundFlowAccounting && typeof finance.fundFlowAccounting === "object" ? finance.fundFlowAccounting as Record<string, unknown> : {};
    const fundFlows = rows(fundBackup.flows), fundLinks = rows(fundBackup.links);
    const fundSchema = (await database.prepare("PRAGMA table_info(finance_fund_flows)").all<Row>()).results.length > 0;
    if ((fundFlows.length || fundLinks.length) && !fundSchema) throw new Error("Instala el esquema de fondos antes de restaurar este respaldo.");
    if (fundSchema) {
      const flowIds = ids(fundFlows, "Los flujos de fondos");
      ids(fundLinks, "Los vínculos de fondos");
      const accountMap = new Map(rows(finance.accounts).map(row => [String(row.id), row]));
      const accountSpace = new Map<string, string>();
      for (const space of spaceRows) for (const accountId of (Array.isArray(space.accountIds) ? space.accountIds : [])) accountSpace.set(String(accountId), String(space.id));
      for (const flow of fundFlows) if (!spaceIds.has(String(flow.spaceId)) || String(flow.currency) !== "DOP") throw new Error("Un flujo referencia un espacio o moneda inválidos.");
      for (const link of fundLinks) if (!flowIds.has(String(link.flowId))) throw new Error("Un vínculo de fondos no tiene flujo.");
      for (const link of fundLinks) {
        const transaction = rows(finance.transactions).find(row => String(row.id) === String(link.transactionId));
        if (!transaction || accountMap.get(String(transaction.accountId))?.type === "credit" || transaction.paymentMethod === "recharge" ||
            Number(transaction.rechargeTaxMinor || 0) !== 0 || (transaction.type === "income" && Number(transaction.feeMinor || 0) !== 0))
          throw new Error("Un movimiento del respaldo no es elegible para fondos.");
      }
      const ledger = rows(finance.transactions).map(row => ({
        id: String(row.id), type: String(row.type), status: String(row.status), amountMinor: Number(row.amountMinor), occurredOn: String(row.occurredOn),
        currency: String(accountMap.get(String(row.accountId))?.currency || ""), spaceId: accountSpace.get(String(row.accountId)) || null,
        accountType: String(accountMap.get(String(row.accountId))?.type || ""), paymentMethod: String(row.paymentMethod || "standard"),
        rechargeTaxMinor: Number(row.rechargeTaxMinor || 0), feeMinor: Number(row.feeMinor || 0),
        obligationOccurrenceId: row.obligationOccurrenceId ? String(row.obligationOccurrenceId) : null, taskId: row.taskId ? String(row.taskId) : null,
        projectId: row.projectId ? String(row.projectId) : null, goalId: row.goalId ? String(row.goalId) : null,
        distributions: Array.isArray(row.distributions) ? row.distributions : [],
      }));
      calculateFundFlows(fundFlows.map(row => ({ id: String(row.id), kind: String(row.kind) as FundFlow["kind"], currency: String(row.currency), spaceId: String(row.spaceId) })),
        fundLinks.map(row => ({ id: String(row.id), flowId: String(row.flowId), transactionId: String(row.transactionId), role: String(row.role) as FundFlowLink["role"] })), ledger, "9999-12-31", {
          obligations: rows(finance.obligations).map(row => ({ id: String(row.id), kind: String(row.kind), frequency: String(row.frequency),
            active: row.active === true, reservedMinor: Number(row.reservedMinor || 0),
            spaceId: row.spaceId ? String(row.spaceId) : accountSpace.get(String(row.accountId)) || null })),
          occurrences: rows(finance.occurrences).map(row => ({ id: String(row.id), obligationId: String(row.obligationId), status: String(row.status),
            expectedMinor: Number(row.expectedMinor), paidMinor: Number(row.paidMinor), transactionId: row.transactionId ? String(row.transactionId) : null })),
        });
    }

    const conceptIds = ids(finance.concepts, "Los conceptos");
    const obligationIds = ids(finance.obligations, "Las obligaciones");
    const goalIds = ids(finance.goals, "Las metas");
    const taskIds = ids(source.tasks, "Las tareas");
    const conceptCategoryRows = rows(finance.conceptCategories);
    const taskBudgetAllocationRows = rows(finance.taskBudgetAllocations);
    if (taskBudgetAllocationRows.length && !schemaV18Ready) throw new Error("Este respaldo contiene repartos de presupuesto por tarea que requieren el esquema financiero v18; no se aplicó ningún cambio.");
    if (conceptCategoryRows.length && !schemaV18Ready) throw new Error("Este respaldo contiene relaciones de conceptos que requieren el esquema financiero v18; no se aplicó ningún cambio.");
    const relationIds = new Set<string>();
    const relationPairs = new Set<string>();
    for (const relation of conceptCategoryRows) {
      const id = String(relation.id || ""), conceptId = String(relation.conceptId || ""), categoryId = String(relation.categoryId || "");
      const pair = `${conceptId}\u0000${categoryId}`;
      if (!id || relationIds.has(id) || !conceptIds.has(conceptId) || !categoryIds.has(categoryId) || relationPairs.has(pair)) {
        throw new DomainReferenceError("Las relaciones concepto–categoría contienen identificadores repetidos o referencias inexistentes");
      }
      relationIds.add(id); relationPairs.add(pair);
    }
    const obligationConceptSchemaReady = await financeObligationConceptSchemaReady(database);
    for (const obligation of rows(finance.obligations)) {
      const conceptId = obligation.conceptId ? String(obligation.conceptId) : "";
      const budgetCoverageScope = obligationBudgetCoverageScope(obligation.budgetCoverageScope, String(obligation.kind), conceptId || null);
      if (budgetCoverageScope && !obligationConceptSchemaReady) throw new DomainValidationError("obligation_coverage_schema_required", "Este respaldo contiene un alcance general de cobertura y requiere el esquema financiero v33; no se aplicó ningún cambio.");
      if (!conceptId) continue;
      if (!obligationConceptSchemaReady) throw new DomainValidationError("obligation_concept_schema_required", "Este respaldo contiene vínculos explícitos entre obligaciones y conceptos y requiere el esquema financiero v33; no se aplicó ningún cambio.");
      if (String(obligation.kind) !== "expense" || !obligation.categoryId || !conceptIds.has(conceptId)
        || !relationPairs.has(`${conceptId}\u0000${String(obligation.categoryId)}`)) {
        throw new DomainReferenceError("Una obligación apunta a un concepto que no está habilitado para su categoría de gasto");
      }
    }
    const useStoredBudgetRows = rows(finance.spaceBudgetAllocations).length > 0 || rows(finance.budgetAllocations).length > 0;
    const restoredBudgets = rows(finance.spaceBudgetAllocations).length > 0
      ? rows(finance.spaceBudgetAllocations)
      : useStoredBudgetRows ? rows(finance.budgetAllocations) : rows(finance.budgets);
    const restoredBudgetIds = ids(restoredBudgets, "Las asignaciones presupuestarias");
    const allocationDetailsReady = await budgetAllocationDetailReady(database);
    if (!allocationDetailsReady && restoredBudgets.some((budget) => budget.allocationDetail)) throw new DomainValidationError("budget_detail_schema_required", "El respaldo contiene detalles de asignación y requiere actualizar el esquema.");
    const workspacePayloadPresent = finance.spaceSchemaReady === true || bankRows.length > 0 || spaceRows.length > 0
      || finance.defaultSpaceId != null || finance.selectedSpaceId != null
      || rows(finance.accounts).some((account) => account.bankId || account.holderName || account.holderIdentification || account.accountNumber || account.accountType)
      || restoredBudgets.some((budget) => budget.spaceId != null)
      || rows(finance.obligations).some((obligation) => obligation.spaceId != null)
      || rows(finance.goals).some((goal) => goal.spaceId != null)
      || rows(source.tasks).some((task) => task.financeSpaceId != null)
      || rows(finance.transactions).some((transaction) => transaction.sourceAccountNameSnapshot != null || transaction.sourceBankNameSnapshot != null || transaction.transferFeeRateBpsSnapshot != null);
    if (workspacePayloadPresent && !workspaceReady) throw new DomainValidationError("finance_workspace_schema_required", "Este respaldo incluye bancos, espacios financieros o instantáneas bancarias y requiere el esquema v30; no se aplicó ningún cambio.");
    const normalizedBankNames = new Set<string>();
    for (const bank of bankRows) {
      const displayName = text(bank.displayName, "El banco", true);
      const normalized = normalizeBankName(displayName);
      if (!normalized || normalizedBankNames.has(normalized)) throw new DomainValidationError("invalid_backup", "Los bancos del respaldo tienen nombres vacíos o duplicados.");
      normalizedBankNames.add(normalized);
      restorableBankFees(bank.transferFees, bankIds, String(bank.id));
    }
    for (const account of rows(finance.accounts)) {
      if (account.bankId && !bankIds.has(String(account.bankId))) throw new DomainReferenceError("Una cuenta referencia un banco que no pertenece a este respaldo.");
      if (account.safetyBufferMinor != null) minor(account.safetyBufferMinor, "El colchón de la cuenta");
    }
    if (rows(finance.accounts).some(account => account.safetyBufferMinor != null) && !(await tableHasColumn(database, "finance_accounts", "safety_buffer_minor"))) {
      throw new DomainValidationError("finance_buffer_schema_required", "Este respaldo incluye colchones por cuenta y requiere el esquema v29. No se aplicó ningún cambio.");
    }
    const assignedAccountIds = new Set<string>();
    const spaceNames = new Set<string>();
    for (const space of spaceRows) {
      const name = text(space.name, "El espacio financiero", true);
      if (spaceNames.has(name.toLocaleLowerCase())) throw new DomainValidationError("invalid_backup", "Los espacios financieros tienen nombres duplicados.");
      spaceNames.add(name.toLocaleLowerCase());
      const spaceAccountIds = space.accountIds === undefined ? [] : space.accountIds;
      if (!Array.isArray(spaceAccountIds) || spaceAccountIds.some((accountId) => typeof accountId !== "string")) throw new DomainValidationError("invalid_backup", "Las cuentas asignadas a un espacio tienen una estructura inválida.");
      for (const accountId of spaceAccountIds as string[]) {
        if (!accountIds.has(accountId)) throw new DomainReferenceError("Un espacio financiero referencia una cuenta que no pertenece a este respaldo.");
        if (assignedAccountIds.has(accountId)) throw new DomainValidationError("invalid_backup", "Una cuenta está asignada a más de un espacio financiero.");
        assignedAccountIds.add(accountId);
      }
      if (space.safetyBufferMinor != null) minor(space.safetyBufferMinor, "El colchón del espacio");
    }
    if (finance.defaultSpaceId && !spaceIds.has(String(finance.defaultSpaceId))) throw new DomainReferenceError("El espacio predeterminado no pertenece a este respaldo.");
    if (finance.selectedSpaceId && !spaceIds.has(String(finance.selectedSpaceId))) throw new DomainReferenceError("El espacio seleccionado no pertenece a este respaldo.");
    for (const budget of restoredBudgets) {
      if (!categoryIds.has(String(budget.categoryId || ""))) throw new DomainReferenceError("Una asignación presupuestaria apunta a una categoría inexistente");
      if (budget.conceptId && !conceptIds.has(String(budget.conceptId))) throw new DomainReferenceError("Una asignación presupuestaria apunta a un concepto inexistente");
      if (budget.sourceTaskId && !taskIds.has(String(budget.sourceTaskId))) throw new DomainReferenceError("Una asignación presupuestaria apunta a una tarea inexistente");
      if (budget.spaceId && !spaceIds.has(String(budget.spaceId))) throw new DomainReferenceError("Una asignación presupuestaria apunta a un espacio financiero inexistente");
    }
    for (const obligation of rows(finance.obligations)) if (obligation.spaceId && !spaceIds.has(String(obligation.spaceId))) throw new DomainReferenceError("Una obligación apunta a un espacio financiero inexistente");
    for (const goal of rows(finance.goals)) if (goal.spaceId && !spaceIds.has(String(goal.spaceId))) throw new DomainReferenceError("Una meta apunta a un espacio financiero inexistente");
    for (const task of rows(source.tasks)) if (task.financeSpaceId && !spaceIds.has(String(task.financeSpaceId))) throw new DomainReferenceError("Una previsión apunta a un espacio financiero inexistente");
    for (const allocation of taskBudgetAllocationRows) {
      if (!taskIds.has(String(allocation.taskId || "")) || !restoredBudgetIds.has(String(allocation.budgetId || ""))) throw new DomainReferenceError("Un reparto de presupuesto apunta a una tarea o asignación inexistente");
    }
    if (!schemaV18Ready && (rows(finance.transactions).some((transaction) => transaction.conceptId || transaction.detail || transaction.conceptReviewStatus === "reviewed") || restoredBudgets.some((budget) => budget.conceptId || budget.sourceTaskId) || rows(finance.concepts).some((concept) => concept.active === false))) {
      throw new Error("Este respaldo contiene clasificación financiera que requiere el esquema v18; no se aplicó ningún cambio.");
    }
    if (!hasIncomePaymentModeColumn && rows(finance.obligations).some((obligation) => obligation.incomePaymentMode && obligation.incomePaymentMode !== "fixed")) throw new Error("Este respaldo contiene modos de ingreso que no puede conservar el esquema instalado; no se aplicó ningún cambio.");
    if (!hasExpensePaymentModeColumn && rows(finance.obligations).some((obligation) => obligation.expensePaymentMode && obligation.expensePaymentMode !== "fixed")) throw new Error("Este respaldo contiene modos de gasto que no puede conservar el esquema instalado; no se aplicó ningún cambio.");
    if (!hasIncomeReliableColumn && rows(finance.obligations).some((obligation) => obligation.incomeReliable != null)) throw new Error("Este respaldo contiene certeza de ingresos que no puede conservar el esquema instalado; no se aplicó ningún cambio.");
    if (!hasStoppedFromMonthColumn && rows(finance.obligations).some((obligation) => obligation.stoppedFromMonth)) throw new Error("Este respaldo contiene detenciones de obligaciones que no puede conservar el esquema instalado; no se aplicó ningún cambio.");
    for (const p of rows(source.projects)) if (p.areaId && !areaIds.has(String(p.areaId))) throw new DomainReferenceError("Un proyecto apunta a un área inexistente");
    for (const e of rows(source.events)) if (e.projectId && !projectIds.has(String(e.projectId))) throw new DomainReferenceError("Un evento apunta a un proyecto inexistente");
    for (const t of rows(finance.transactions)) {
      if (!accountIds.has(String(t.accountId || ""))) throw new DomainReferenceError("Un movimiento apunta a una cuenta inexistente");
      if (t.destinationAccountId && !accountIds.has(String(t.destinationAccountId))) throw new DomainReferenceError("Una transferencia apunta a una cuenta destino inexistente");
      if (t.categoryId && !categoryIds.has(String(t.categoryId))) throw new DomainReferenceError("Un movimiento apunta a una categoría inexistente");
      if (t.feeCategoryId && !categoryIds.has(String(t.feeCategoryId))) throw new DomainReferenceError("Un cargo apunta a una categoría inexistente");
      if (t.conceptId && !conceptIds.has(String(t.conceptId))) throw new DomainReferenceError("Un movimiento apunta a un concepto inexistente");
      if (t.sourceBankIdSnapshot && !bankIds.has(String(t.sourceBankIdSnapshot))) throw new DomainReferenceError("La instantánea del banco de origen no pertenece a este respaldo");
      if (t.destinationBankIdSnapshot && !bankIds.has(String(t.destinationBankIdSnapshot))) throw new DomainReferenceError("La instantánea del banco destino no pertenece a este respaldo");
    }
    const restoredDistributionRows: Array<{id:string;transactionId:string;categoryId:string;conceptId:string;amountMinor:number;detail:string;position:number;taskId:string|null;projectId:string|null}> = [];
    const distributionLineIds = new Set<string>();
    const taskRows = new Map(rows(source.tasks).map((task) => [String(task.id), task]));
    for (const transaction of rows(finance.transactions)) {
      const lines = rows(transaction.distributions);
      if (!lines.length) continue;
      if (!distributionSchemaReady) throw new Error("Este respaldo contiene distribuciones; instala el esquema compatible antes de restaurarlo. No se aplicó ningún cambio.");
      if (transaction.obligationOccurrenceId || transaction.goalId) throw new DomainValidationError("distribution_link_unsupported", "El respaldo intenta distribuir un pago vinculado a obligación o meta.");
      const normalized = lines.map((line, position) => ({
        id: String(line.id || ""), categoryId: String(line.categoryId || ""), conceptId: String(line.conceptId || ""),
        amountMinor: minor(line.amountMinor, "El importe distribuido", false), detail: text(line.detail, "El detalle"),
        position, taskId: line.taskId ? String(line.taskId) : null, projectId: line.projectId ? String(line.projectId) : null,
      }));
      const distributionCheck = inspectTransactionDistribution(normalized, minor(transaction.amountMinor, "El importe del movimiento", false));
      if (String(transaction.type) !== "expense" || !distributionCheck.valid) throw new DomainValidationError("distribution_invalid", `La distribución del movimiento ${String(transaction.id)} no es válida. ${distributionCheck.errors.join(" ")}`);
      for (const line of normalized) {
        if (!line.id || distributionLineIds.has(line.id)) throw new DomainValidationError("distribution_invalid", "Las líneas del respaldo contienen identificadores vacíos o repetidos.");
        distributionLineIds.add(line.id);
        const categoryRow = rows(finance.categories).find((candidate) => String(candidate.id) === line.categoryId);
        if (!categoryRow || String(categoryRow.kind) !== "expense" || !conceptIds.has(line.conceptId) || !relationPairs.has(`${line.conceptId}\u0000${line.categoryId}`)) throw new DomainReferenceError("Una línea distribuida apunta a una partida, concepto o relación incompatible");
        if (line.taskId && !taskIds.has(line.taskId)) throw new DomainReferenceError("Una línea distribuida apunta a una tarea inexistente");
        if (line.projectId && !projectIds.has(line.projectId)) throw new DomainReferenceError("Una línea distribuida apunta a un proyecto inexistente");
        const task = line.taskId ? taskRows.get(line.taskId) : null;
        if (task?.projectId && line.projectId && String(task.projectId) !== line.projectId) throw new DomainValidationError("distribution_task_project_mismatch", "El proyecto de una línea no coincide con el proyecto de su tarea.");
        restoredDistributionRows.push({ id:line.id,transactionId:String(transaction.id),categoryId:line.categoryId,conceptId:line.conceptId,amountMinor:line.amountMinor,detail:line.detail,position:line.position,taskId:line.taskId,projectId:line.projectId });
      }
    }
    const statements = [
      ...(fundSchema ? [
        database.prepare("DELETE FROM finance_fund_flow_links WHERE owner_id=?").bind(ownerId),
        database.prepare("DELETE FROM finance_fund_flows WHERE owner_id=?").bind(ownerId),
      ] : []),
      database.prepare("DELETE FROM finance_goal_entries WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM finance_obligation_occurrences WHERE owner_id=?").bind(ownerId),
      ...(distributionSchemaReady ? [database.prepare("DELETE FROM finance_transaction_distributions WHERE owner_id=?").bind(ownerId)] : []),
      database.prepare("DELETE FROM finance_transactions WHERE owner_id=?").bind(ownerId),
      ...(schemaV18Ready ? [database.prepare("DELETE FROM finance_task_budget_allocations WHERE owner_id=?").bind(ownerId)] : []),
      database.prepare("DELETE FROM finance_budgets WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM finance_goals WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM finance_obligations WHERE owner_id=?").bind(ownerId),
      ...(workspaceReady ? [
        database.prepare("DELETE FROM finance_space_accounts WHERE owner_id=?").bind(ownerId),
        database.prepare("DELETE FROM finance_space_preferences WHERE owner_id=?").bind(ownerId),
        database.prepare("DELETE FROM finance_spaces WHERE owner_id=?").bind(ownerId),
        database.prepare("DELETE FROM finance_banks WHERE owner_id=?").bind(ownerId),
      ] : []),
      database.prepare("DELETE FROM finance_accounts WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM finance_categories WHERE owner_id=?").bind(ownerId),
      ...(schemaV18Ready ? [database.prepare("DELETE FROM finance_concept_categories WHERE owner_id=?").bind(ownerId)] : []),
      database.prepare("DELETE FROM finance_concepts WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM calendar_events WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM finance_settings WHERE owner_id=?").bind(ownerId),
      database.prepare("DELETE FROM home_projects WHERE scope_id=?").bind(domainHomeScope()),
      database.prepare("DELETE FROM home_areas WHERE scope_id=?").bind(domainHomeScope()),
    ];
    for (const a of rows(source.areas)) statements.push(database.prepare("INSERT INTO home_areas (id,scope_id,name,color,order_index,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(String(a.id), domainHomeScope(), text(a.name, "El área", true), text(a.color, "El color") || "#2463eb", Number(a.order || 0), stamp, stamp));
    for (const p of rows(source.projects)) statements.push(database.prepare("INSERT INTO home_projects (id,scope_id,area_id,name,description,status,start_date,target_date,budget_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(String(p.id), domainHomeScope(), p.areaId || null, text(p.name, "El proyecto", true), text(p.description, "La descripción"), text(p.status, "El estado") || "active", date(p.startDate, "El inicio"), date(p.targetDate, "La fecha objetivo"), p.budgetMinor == null ? null : minor(p.budgetMinor, "El presupuesto"), stamp, stamp));
    for (const e of rows(source.events)) statements.push(database.prepare("INSERT INTO calendar_events (id,owner_id,title,description,location,start_date,end_date,start_time,end_time,all_day,timezone,status,recurrence,recurrence_until,area_id,project_id,linked_task_id,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(String(e.id), ownerId, text(e.title, "El evento", true), text(e.description, "La descripción"), text(e.location, "La ubicación"), date(e.startDate, "El inicio", true), date(e.endDate || e.startDate, "El final", true), time(e.startTime, "La hora"), time(e.endTime, "La hora"), boolean(e.allDay) ? 1 : 0, text(e.timezone, "La zona") || "America/Santo_Domingo", text(e.status, "El estado") || "scheduled", text(e.recurrence, "La recurrencia") || "none", date(e.recurrenceUntil, "El fin de recurrencia"), e.areaId || null, e.projectId || null, e.linkedTaskId || null, text(e.notes, "Las notas"), stamp, stamp));
    if (workspaceReady) for (const bank of bankRows) {
      const displayName = text(bank.displayName, "El banco", true), fees = restorableBankFees(bank.transferFees, bankIds, String(bank.id));
      statements.push(database.prepare("INSERT INTO finance_banks (id,owner_id,display_name,normalized,active,transfer_fees_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)")
        .bind(String(bank.id), ownerId, displayName, normalizeBankName(displayName), boolean(bank.active) ? 1 : 0, JSON.stringify(fees), stamp, stamp));
    }
    for (const a of rows(finance.accounts)) {
      const columns = ["id","owner_id","name","type","bank_name","currency","opening_balance_minor","opening_balance_date","archived","created_at","updated_at"];
      const values: unknown[] = [String(a.id), ownerId, text(a.name, "La cuenta", true), text(a.type, "El tipo") || "bank", text(a.bankName, "El banco"), text(a.currency, "La moneda") || "DOP", minor(a.openingBalanceMinor, "El saldo inicial"), date(a.openingBalanceDate, "La fecha de corte", true), boolean(a.archived) ? 1 : 0, stamp, stamp];
      if (workspaceReady) {
        columns.push("bank_id","holder_name","holder_identification","account_number","account_type");
        values.push(a.bankId || null, text(a.holderName, "El titular"), text(a.holderIdentification, "La identificación"), text(a.accountNumber, "El número de cuenta"), text(a.accountType, "El tipo de cuenta"));
        if (await tableHasColumn(database, "finance_accounts", "safety_buffer_minor")) {
          columns.push("safety_buffer_minor"); values.push(a.safetyBufferMinor == null ? null : minor(a.safetyBufferMinor, "El colchón de la cuenta"));
        }
      }
      statements.push(database.prepare(`INSERT INTO finance_accounts (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`).bind(...values));
    }
    if (workspaceReady) {
      for (const space of spaceRows) statements.push(database.prepare("INSERT INTO finance_spaces (id,owner_id,name,safety_buffer_minor,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
        .bind(String(space.id), ownerId, text(space.name, "El espacio financiero", true), space.safetyBufferMinor == null ? null : minor(space.safetyBufferMinor, "El colchón del espacio"), boolean(space.active) ? 1 : 0, stamp, stamp));
      for (const space of spaceRows) for (const accountId of (space.accountIds as string[] | undefined) || []) statements.push(database.prepare("INSERT INTO finance_space_accounts (id,owner_id,space_id,account_id,created_at) VALUES (?,?,?,?,?)")
        .bind(uid(), ownerId, String(space.id), accountId, stamp));
      statements.push(database.prepare("INSERT INTO finance_space_preferences (owner_id,default_space_id,selected_space_id,updated_at) VALUES (?,?,?,?)")
        .bind(ownerId, finance.defaultSpaceId || null, finance.selectedSpaceId || null, stamp));
    }
    for (const c of rows(finance.categories)) statements.push(database.prepare("INSERT INTO finance_categories (id,owner_id,name,kind,color,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(String(c.id), ownerId, text(c.name, "La categoría", true), text(c.kind, "El tipo") || "expense", text(c.color, "El color") || "#2463eb", stamp, stamp));
    for (const c of rows(finance.concepts)) { const concept = text(c.concept, "El concepto", true).replace(/\s+/g, " ").trim(); const normalized = normalizeConcept(concept); if (normalized) statements.push(schemaV18Ready
      ? database.prepare("INSERT OR IGNORE INTO finance_concepts (id,owner_id,concept,normalized,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(String(c.id), ownerId, concept, normalized, c.active === undefined ? 1 : (boolean(c.active) ? 1 : 0), stamp, stamp)
      : database.prepare("INSERT OR IGNORE INTO finance_concepts (id,owner_id,concept,normalized,created_at,updated_at) VALUES (?,?,?,?,?,?)").bind(String(c.id), ownerId, concept, normalized, stamp, stamp)); }
    for (const relation of conceptCategoryRows) statements.push(database.prepare("INSERT INTO finance_concept_categories (id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(String(relation.id), ownerId, String(relation.conceptId), String(relation.categoryId), relation.active === undefined ? 1 : (boolean(relation.active) ? 1 : 0), stamp, stamp));
    for (const t of rows(finance.transactions)) {
      const columns = ["id","owner_id","type","account_id","destination_account_id","amount_minor","transfer_mode","fee_minor","payment_method","counterparty_bank","fee_category_id","occurred_on","status","category_id"];
      const values: unknown[] = [String(t.id), ownerId, text(t.type, "El tipo", true), String(t.accountId), t.destinationAccountId || null, minor(t.amountMinor, "El importe"), t.transferMode || null, minor(t.feeMinor || 0, "El cargo"), text(t.paymentMethod, "El método") || (t.type === "transfer" ? "transfer" : "standard"), text(t.counterpartyBank, "El banco destino"), t.feeCategoryId || null, date(t.occurredOn, "La fecha", true), text(t.status, "El estado") || "confirmed", t.categoryId || null];
      if (schemaV18Ready) {
        columns.push("concept_id","detail","concept_review_status");
        values.push(t.conceptId || null, text(t.detail, "El detalle"), text(t.conceptReviewStatus, "El estado de revisión") === "reviewed" ? "reviewed" : "pending");
      }
      columns.push("task_id","project_id","description","obligation_occurrence_id","reservation_consumed_minor","reservation_month","goal_id","goal_reservation_consumed_minor","voided_at","created_at","updated_at");
      values.push(t.taskId || null, t.projectId || null, text(t.description, "La descripción"), t.obligationOccurrenceId || null, minor(t.reservationConsumedMinor || 0, "La reserva consumida"), text(t.reservationMonth, "El mes de reserva"), t.goalId || null, minor(t.goalReservationConsumedMinor || 0, "La reserva de meta consumida"), t.voidedAt || null, text(t.createdAt, "La creación") || stamp, stamp);
      if (obligationConceptSchemaReady) {
        columns.push("obligation_coverage_snapshot"); values.push(t.obligationOccurrenceId ? readPaymentCoverageSnapshot(t.obligationCoverageSnapshot) : null);
      }
      if (hasRechargeTaxColumn) { columns.push("recharge_tax_minor"); values.push(minor(t.rechargeTaxMinor || 0, "El impuesto de recarga")); }
      if (distributionSchemaReady) { columns.push("distribution_revision"); values.push(text(t.distributionRevision, "La revisión de distribución")); }
      if (workspaceReady) {
        columns.push("source_account_name_snapshot","source_bank_name_snapshot","source_bank_id_snapshot","destination_account_name_snapshot","destination_bank_name_snapshot","destination_bank_id_snapshot","transfer_fee_rate_bps_snapshot","transfer_fee_surcharge_minor_snapshot");
        values.push(text(t.sourceAccountNameSnapshot,"La instantánea de cuenta de origen"),text(t.sourceBankNameSnapshot,"La instantánea de banco de origen"),t.sourceBankIdSnapshot||null,text(t.destinationAccountNameSnapshot,"La instantánea de cuenta destino"),text(t.destinationBankNameSnapshot,"La instantánea de banco destino"),t.destinationBankIdSnapshot||null,t.transferFeeRateBpsSnapshot==null?null:rateBps(t.transferFeeRateBpsSnapshot,"El porcentaje histórico de transferencia"),t.transferFeeSurchargeMinorSnapshot==null?null:minor(t.transferFeeSurchargeMinorSnapshot,"El cargo histórico de transferencia"));
      }
      statements.push(database.prepare(`INSERT INTO finance_transactions (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`).bind(...values));
    }
    if (fundSchema) {
      for (const flow of fundFlows) statements.push(database.prepare("INSERT INTO finance_fund_flows (id,owner_id,kind,currency,space_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
        .bind(String(flow.id), ownerId, String(flow.kind), String(flow.currency), String(flow.spaceId), String(flow.createdAt || stamp), String(flow.updatedAt || stamp)));
      for (const link of fundLinks) statements.push(database.prepare("INSERT INTO finance_fund_flow_links (id,owner_id,flow_id,transaction_id,role,created_at) VALUES (?,?,?,?,?,?)")
        .bind(String(link.id), ownerId, String(link.flowId), String(link.transactionId), String(link.role), String(link.createdAt || stamp)));
    }
    for (const line of restoredDistributionRows) statements.push(database.prepare("INSERT INTO finance_transaction_distributions (id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,project_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").bind(line.id,ownerId,line.transactionId,line.categoryId,line.conceptId,line.amountMinor,line.detail,line.position,line.taskId,line.projectId,stamp,stamp));
    for (const b of restoredBudgets) {
      const manual = b.assignedMinor ?? b.manualAssignedMinor ?? 0;
      if (useStoredBudgetRows || Number(manual) > 0) {
        const columns = ["id","owner_id","month","category_id","assigned_minor","concept","allocation_type"];
        const values: unknown[] = [String(b.id), ownerId, text(b.month, "El mes", true), String(b.categoryId), minor(manual, "La asignación"), text(b.concept, "El concepto") || "Asignación base", text(b.allocationType, "El tipo") === "additional" ? "additional" : "base"];
        if (schemaV18Ready) { columns.push("concept_id","source_task_id"); values.push(b.conceptId || null, b.sourceTaskId || null); }
        if (workspaceReady) { columns.push("space_id"); values.push(b.spaceId || null); }
        if (allocationDetailsReady) { const detail = text(b.allocationDetail, "El detalle"); if (detail.length > 1000) throw new DomainValidationError("invalid_backup", "El detalle de asignación supera 1000 caracteres."); columns.push("allocation_detail"); values.push(detail); }
        columns.push("created_at","updated_at"); values.push(stamp, stamp);
        statements.push(database.prepare(`INSERT INTO finance_budgets (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`).bind(...values));
      }
    }
    for (const allocation of taskBudgetAllocationRows) statements.push(database.prepare("INSERT INTO finance_task_budget_allocations (id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(String(allocation.id), ownerId, String(allocation.taskId), String(allocation.budgetId), minor(allocation.amountMinor, "El reparto de presupuesto"), stamp, stamp));
    for (const o of rows(finance.obligations)) {
      const columns = ["id","owner_id","title","concept","kind","expected_amount_minor","reserved_minor","account_id","category_id","frequency","covered_by_budget","reserve_month"];
      const values: unknown[] = [String(o.id), ownerId, text(o.title, "La obligación", true), text(o.concept || o.title, "El concepto", true), text(o.kind, "El tipo") || "expense", minor(o.expectedAmountMinor, "El importe"), minor(o.reservedMinor, "La reserva"), o.accountId || null, o.categoryId || null, text(o.frequency, "La frecuencia") || "monthly", o.coveredByBudget === undefined ? 1 : (boolean(o.coveredByBudget) ? 1 : 0), text(o.reserveMonth, "El mes de reserva")];
      if (hasIncomePaymentModeColumn) { columns.push("income_payment_mode"); values.push(text(o.incomePaymentMode, "El modo de ingreso") || "fixed"); }
      if (hasExpensePaymentModeColumn) { columns.push("expense_payment_mode"); values.push(text(o.expensePaymentMode, "El modo de gasto") || "fixed"); }
      if (hasIncomeReliableColumn) { columns.push("income_reliable"); values.push(o.incomeReliable == null ? null : (boolean(o.incomeReliable) ? 1 : 0)); }
      if (obligationConceptSchemaReady) {
        const conceptId = o.conceptId ? String(o.conceptId) : null;
        const budgetCoverageScope = obligationBudgetCoverageScope(o.budgetCoverageScope, String(o.kind), conceptId);
        columns.push("concept_id", "budget_coverage_scope"); values.push(conceptId, budgetCoverageScope);
      }
      columns.push("next_due_date","active"); values.push(date(o.nextDueDate, "El vencimiento", true), boolean(o.active) ? 1 : 0);
      if (hasStoppedFromMonthColumn) { columns.push("stopped_from_month"); values.push(text(o.stoppedFromMonth, "El mes de detención")); }
      if (workspaceReady) { columns.push("space_id"); values.push(o.spaceId || null); }
      columns.push("created_at","updated_at"); values.push(stamp, stamp);
      statements.push(database.prepare(`INSERT INTO finance_obligations (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`).bind(...values));
    }
    for (const o of rows(finance.occurrences)) { if (!obligationIds.has(String(o.obligationId))) throw new DomainReferenceError("Un vencimiento apunta a una obligación inexistente"); statements.push(database.prepare("INSERT INTO finance_obligation_occurrences (id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,transaction_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(String(o.id), ownerId, String(o.obligationId), date(o.dueDate, "El vencimiento", true), minor(o.expectedMinor, "El importe"), minor(o.paidMinor, "El pago"), text(o.status, "El estado") || "pending", o.transactionId || null, stamp, stamp)); }
    for (const g of rows(finance.goals)) {
      const columns=["id","owner_id","title","target_minor","reserved_minor","used_minor","target_date","priority","account_id","category_id","covered_by_budget","linked_task_id","linked_project_id","status","created_at","updated_at"];
      const values:unknown[]=[String(g.id),ownerId,text(g.title,"La meta",true),minor(g.targetMinor,"El objetivo"),minor(g.reservedMinor,"La reserva"),minor(g.usedMinor||0,"Lo utilizado"),date(g.targetDate,"La fecha objetivo"),text(g.priority,"La prioridad")||"media",g.accountId||null,g.categoryId||null,g.coveredByBudget===undefined?1:(boolean(g.coveredByBudget)?1:0),g.linkedTaskId||null,g.linkedProjectId||null,text(g.status,"El estado")||"active",stamp,stamp];
      if(workspaceReady){columns.push("space_id");values.push(g.spaceId||null);}
      statements.push(database.prepare(`INSERT INTO finance_goals (${columns.join(",")}) VALUES (${columns.map(()=>"?").join(",")})`).bind(...values));
    }
    for (const g of rows(finance.goalEntries)) { if (!goalIds.has(String(g.goalId))) throw new DomainReferenceError("Un aporte apunta a una meta inexistente"); statements.push(database.prepare("INSERT INTO finance_goal_entries (id,owner_id,goal_id,amount_minor,occurred_on,concept,note,voided_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(String(g.id), ownerId, String(g.goalId), minor(g.amountMinor, "El aporte"), date(g.occurredOn, "La fecha", true), text(g.concept, "El concepto"), text(g.note, "La nota"), g.voidedAt || null, stamp, stamp)); }
    const settings = finance.settings as Record<string, unknown> | undefined;
    const restoredProfiles = transferProfiles(settings?.transferBankFees);
    const restoredSettings = [ownerId, "DOP", text(settings?.timezone, "La zona") || "America/Santo_Domingo", minor(finance.legacySafetyBufferMinor ?? settings?.safetyBufferMinor ?? 0, "El colchón"), rateBps(settings?.transferSameBankRateBps || 0, "El porcentaje del mismo banco"), rateBps(settings?.transferAchRateBps || 0, "El porcentaje ACH"), minor(settings?.transferLbtrSurchargeMinor || 0, "El cargo adicional LBTR"), JSON.stringify(restoredProfiles)];
    if (hasRechargeRateColumn) {
      const restoredRate = rateBps(settings?.rechargeTaxRateBps ?? 20, "La tasa de recarga");
      if (restoredRate > 10_000) throw new Error("La tasa de recarga del respaldo no puede superar 100 %");
      statements.push(database.prepare("INSERT INTO finance_settings (owner_id,currency,timezone,safety_buffer_minor,transfer_same_bank_rate_bps,transfer_ach_rate_bps,transfer_lbtr_surcharge_minor,transfer_bank_fees_json,recharge_tax_rate_bps,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(...restoredSettings, restoredRate, stamp));
    } else statements.push(database.prepare("INSERT INTO finance_settings (owner_id,currency,timezone,safety_buffer_minor,transfer_same_bank_rate_bps,transfer_ach_rate_bps,transfer_lbtr_surcharge_minor,transfer_bank_fees_json,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(...restoredSettings, stamp));
    for (const t of rows(source.tasks)) statements.push(workspaceReady
      ? database.prepare("UPDATE home_tasks SET area_id=?,project_id=?,scheduled_start_time=?,scheduled_end_time=?,finance_space_id=? WHERE id=? AND user_id=?").bind(t.areaId||null,t.projectId||null,time(t.scheduledStartTime,"La hora"),time(t.scheduledEndTime,"La hora"),t.financeSpaceId||null,String(t.id),domainHomeScope())
      : database.prepare("UPDATE home_tasks SET area_id=?,project_id=?,scheduled_start_time=?,scheduled_end_time=? WHERE id=? AND user_id=?").bind(t.areaId||null,t.projectId||null,time(t.scheduledStartTime,"La hora"),time(t.scheduledEndTime,"La hora"),String(t.id),domainHomeScope()));
    statements.push(database.prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)").bind(uid(), ownerId, "backup", ownerId, "restored", JSON.stringify({ version: 2, historicalAuditRowsImported: false }), stamp));
    if (action === "backup.validateV2") return;
    await database.batch(statements);
    return;
  }
  if (action === "task.context") {
    const id = text(body.id, "La tarea", true);
    const task = await database.prepare("SELECT id FROM home_tasks WHERE id=? AND user_id=?").bind(id, domainHomeScope()).first();
    if (!task) throw new DomainReferenceError("Tarea no encontrada");
    const startTime = time(body.scheduledStartTime, "La hora de inicio");
    const endTime = time(body.scheduledEndTime, "La hora final");
    if (startTime && endTime && endTime <= startTime) throw new Error("La hora final debe ser posterior a la hora de inicio");
    await shared("home_areas",body.areaId); await shared("home_projects",body.projectId);
    await database.prepare("UPDATE home_tasks SET area_id=?,project_id=?,scheduled_start_time=?,scheduled_end_time=?,updated_at=? WHERE id=? AND user_id=?")
      .bind(body.areaId || null, body.projectId || null, startTime, endTime, stamp, id, domainHomeScope()).run();
    return;
  }
  throw new Error("Acción V2 no reconocida");
}
