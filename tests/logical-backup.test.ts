import assert from "node:assert/strict";
import test from "node:test";
import { testDatabase } from "./helpers/d1.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { assertRestorableLogicalBackup, assertRestorableLogicalBackupReferences, logicalBackupCoverage } from "../lib/backup/logical.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { action as homeAction } from "../lib/domain/home-service.ts";

const owner = "synthetic-owner";
const at = <T>(fixture: ReturnType<typeof testDatabase>, run: () => T): T =>
  runWithDomainDatabase(fixture.database, run, () => new Date("2026-12-05T12:00:00.000Z"));

type SyntheticBackup = {
  version: number;
  areas: Array<Record<string, unknown>>;
  projects: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  shopping: { available: boolean; products: Array<Record<string, unknown>>; brands: unknown[] };
  finance: {
    accounts: Array<Record<string, unknown>>;
    banks: Array<Record<string, unknown>>;
    spaces: Array<Record<string, unknown>>;
    spaceAccounts: Array<Record<string, unknown>>;
    spaceBudgetAllocations: Array<Record<string, unknown>>;
    selectedSpaceId: string | null;
    defaultSpaceId: string | null;
    spaceSchemaReady: boolean;
    categories: Array<Record<string, unknown>>;
    concepts: Array<Record<string, unknown>>;
    conceptCategories: Array<Record<string, unknown>>;
    transactions: Array<Record<string, unknown>>;
    distributions?: Array<Record<string, unknown>>;
    budgets: Array<Record<string, unknown>>;
    budgetAllocations: Array<Record<string, unknown>>;
    taskBudgetAllocations: Array<Record<string, unknown>>;
    obligations: Array<Record<string, unknown>>;
    occurrences: Array<Record<string, unknown>>;
    goals: Array<Record<string, unknown>>;
    goalEntries: Array<Record<string, unknown>>;
    settings: Record<string, unknown>;
  };
};

function emptyBackup(): SyntheticBackup {
  return {
    version: 2,
    areas: [],
    projects: [],
    events: [],
    tasks: [],
    shopping: { available: true, products: [] as Array<Record<string, unknown>>, brands: [] },
    finance: {
      accounts: [{ id: "account-restored", name: "Synthetic account", type: "bank", bankName: "Synthetic Bank", bankId: "bank-restored", holderName: "Synthetic Holder", holderIdentification: "000-0000000-0", accountNumber: "000000000000", accountType: "savings", currency: "DOP", openingBalanceMinor: 0, openingBalanceDate: "2026-01-01" }],
      banks: [
        { id: "bank-restored", displayName: "Synthetic Bank", active: true, transferFees: { sameBankRateBps: 10, default: { achRateBps: 25, lbtrSurchargeMinor: 150 }, destinations: { "bank-destination": { achRateBps: 40, lbtrSurchargeMinor: 220 } } } },
        { id: "bank-destination", displayName: "Synthetic Destination", active: true, transferFees: {} },
      ],
      spaces: [{ id: "space-restored", name: "Synthetic personal", active: true, safetyBufferMinor: 500, accountIds: ["account-restored"] }],
      spaceAccounts: [],
      spaceBudgetAllocations: [{ id: "budget-restored", month: "2026-12", categoryId: "category-0", assignedMinor: 4000, concept: "Synthetic allocation", allocationType: "base", conceptId: null, sourceTaskId: null, spaceId: "space-restored" }],
      selectedSpaceId: "space-restored",
      defaultSpaceId: "space-restored",
      spaceSchemaReady: true,
      categories: Array.from({ length: 49 }, (_, index) => ({ id: `category-${index}`, name: `Synthetic category ${index}`, kind: "expense", color: "#2463eb" })),
    concepts: [{ id: "concept-restored", concept: "Synthetic concept", active: true }],
      conceptCategories: Array.from({ length: 49 }, (_, index) => ({ id: `relation-${index}`, conceptId: "concept-restored", categoryId: `category-${index}`, active: index % 2 === 0 })),
    transactions: [], distributions: [], budgets: [], budgetAllocations: [], taskBudgetAllocations: [], obligations: [], occurrences: [], goals: [], goalEntries: [],
      settings: { timezone: "America/Santo_Domingo", safetyBufferMinor: 0, transferSameBankRateBps: 0, transferAchRateBps: 0, transferLbtrSurchargeMinor: 0 },
    },
  };
}

function seedExistingConceptAndAudit(fixture: ReturnType<typeof testDatabase>) {
  const db = fixture.sqlite;
  db.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES('category-old',?,'Old synthetic category','expense','#2463eb','2026-01-01','2026-01-01')").run(owner);
  db.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES('concept-old',?,'Old synthetic concept','old synthetic concept',1,'2026-01-01','2026-01-01')").run(owner);
  db.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES('relation-old',?,'concept-old','category-old',1,'2026-01-01','2026-01-01')").run(owner);
  db.prepare("INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES('audit-before',?,'synthetic','entity','kept','{}','2026-01-01T00:00:00.000Z')").run(owner);
}

test("el JSON conserva el alcance del propietario y exporta toda su auditoría sin cambiar el límite de la pantalla", async () => {
  const fixture = testDatabase();
  try {
    const categoryInsert = fixture.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,?,'expense','#2463eb','2026-01-01','2026-01-01')");
    for (let i = 0; i < 16; i++) categoryInsert.run(`owner-category-${i}`, owner, `Owner category ${i}`);
    for (let i = 0; i < 10; i++) categoryInsert.run(`other-category-${i}`, "another-owner", `Other category ${i}`);
    const insert = fixture.sqlite.prepare("INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES(?,?,'synthetic','entity','recorded','{}',?)");
    for (let i = 0; i < 125; i++) insert.run(`audit-${String(i).padStart(3, "0")}`, owner, `2026-12-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`);
    insert.run("audit-other-owner", "another-owner", "2026-12-01T00:00:00.000Z");

    const normal = await at(fixture, () => v2StateFor(owner));
    const backup = await at(fixture, () => v2StateFor(owner, { includeAllAuditsForBackup: true }));
    assert.equal(normal.finance.categories.length, 16);
    assert.ok(normal.finance.categories.every((row) => !row.id.startsWith("other-category-")));
    assert.equal(normal.finance.audits.length, 100);
    assert.equal(backup.finance.audits.length, 125);
    assert.ok(backup.finance.audits.every((row) => row.id !== "audit-other-owner"));
    const coverage = logicalBackupCoverage({ finance: backup.finance, shopping: backup.shopping });
    assert.equal(coverage.audit.completeForOwner, true);
    assert.equal(coverage.audit.rowsIncluded, 125);
  } finally { fixture.close(); }
});

test("el respaldo incluye todas las cuentas y obligaciones aunque haya un espacio seleccionado", async () => {
  const fixture = testDatabase();
  try {
    const created = "2026-12-01T00:00:00.000Z";
    for (const id of ["a", "b"]) {
      fixture.sqlite.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").run(`space-${id}`, owner, `Space ${id}`, created, created);
      fixture.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,'cash',0,'2026-12-01',?,?)").run(`account-${id}`, owner, `Account ${id}`, created, created);
      fixture.sqlite.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").run(`assignment-${id}`, owner, `space-${id}`, `account-${id}`, created);
    }
    fixture.sqlite.prepare("INSERT INTO finance_space_preferences(owner_id,selected_space_id,default_space_id,updated_at) VALUES(?,?,?,?)").run(owner,"space-a","space-a",created);
    const normal = await at(fixture, () => v2StateFor(owner));
    const backup = await at(fixture, () => v2StateFor(owner, { includeAllAuditsForBackup: true, includeAllFinanceSpacesForBackup: true }));
    assert.equal(normal.finance.accounts.length, 1);
    assert.deepEqual(backup.finance.accounts.map(row => row.id).sort(), ["account-a", "account-b"]);
    assert.equal(backup.finance.selectedSpaceId, "space-a");
    assert.doesNotThrow(() => assertRestorableLogicalBackupReferences({areas:[],projects:[],tasks:[],events:[],finance:backup.finance}));
  } finally { fixture.close(); }
});

test("la restauración conserva las 49 relaciones concepto–categoría y la auditoría existente", async () => {
  const fixture = testDatabase();
  try {
    seedExistingConceptAndAudit(fixture);
    await at(fixture, () => v2Action(owner, { action: "backup.restoreV2", data: emptyBackup() }));
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM finance_concept_categories WHERE owner_id=?").get(owner)?.n, 49);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM finance_concept_categories WHERE owner_id=? AND active=0").get(owner)?.n, 24);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE owner_id=? AND id='audit-before'").get(owner)?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE owner_id=? AND action='restored'").get(owner)?.n, 1);
    assert.equal(fixture.sqlite.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally { fixture.close(); }
});

test("la restauración lógica conserva clasificación, repartos, modos y campos financieros de tareas", async () => {
  const fixture = testDatabase();
  try {
    const backup = emptyBackup();
    backup.tasks.push({ id: "task-restored", title: "Synthetic task", estimatedExpenseMinor: 24500, expenseCategoryId: "category-0", expenseConceptId: "concept-restored", expenseAdjustmentPending: true });
    backup.finance.transactions.push({ id: "transaction-restored", type: "expense", accountId: "account-restored", amountMinor: 1200, occurredOn: "2026-12-01", status: "confirmed", categoryId: "category-0", conceptId: "concept-restored", detail: "Synthetic detail", conceptReviewStatus: "reviewed", distributionRevision: "revision-restored", distributions: [{ id: "distribution-restored-1", categoryId: "category-0", conceptId: "concept-restored", amountMinor: 700, detail: "Synthetic line one", taskId: "task-restored", projectId: null }, { id: "distribution-restored-2", categoryId: "category-2", conceptId: "concept-restored", amountMinor: 500, detail: "Synthetic line two", taskId: null, projectId: null }], rechargeTaxMinor: 0, createdAt: "2026-12-01T12:00:00.000Z" });
    backup.finance.spaceBudgetAllocations = [];
    backup.finance.budgetAllocations.push({ id: "budget-restored", month: "2026-12", categoryId: "category-0", assignedMinor: 24500, concept: "Synthetic concept", allocationType: "base", conceptId: "concept-restored", sourceTaskId: "task-restored" });
    backup.finance.taskBudgetAllocations.push({ id: "task-budget-restored", taskId: "task-restored", budgetId: "budget-restored", amountMinor: 24500 });
    backup.finance.obligations.push({ id: "obligation-restored", title: "Synthetic obligation", concept: "Synthetic obligation", kind: "expense", expectedAmountMinor: 9000, reservedMinor: 0, accountId: "account-restored", categoryId: "category-0", frequency: "once", coveredByBudget: false, reserveMonth: "", incomePaymentMode: "variable", expensePaymentMode: "variable", incomeReliable: false, nextDueDate: "2026-12-10", active: false, stoppedFromMonth: "2027-01" });
    backup.finance.goals.push({ id: "goal-restored", title: "Synthetic goal", targetMinor: 10000, reservedMinor: 0, usedMinor: 0, targetDate: "2027-01-01", priority: "media", accountId: "account-restored", categoryId: "category-0", coveredByBudget: false, status: "active" });

    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "importBackup", data: backup }));
    await at(fixture, () => v2Action(owner, { action: "backup.restoreV2", data: backup }));

    const task = fixture.sqlite.prepare("SELECT estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending FROM home_tasks WHERE id='task-restored'").get() as Record<string, unknown>;
    assert.equal(task.estimated_expense_minor, 24500); assert.equal(task.expense_category_id, "category-0"); assert.equal(task.expense_concept_id, "concept-restored"); assert.equal(task.expense_adjustment_pending, 1);
    const transaction = fixture.sqlite.prepare("SELECT concept_id,detail,concept_review_status,recharge_tax_minor FROM finance_transactions WHERE id='transaction-restored'").get() as Record<string, unknown>;
    assert.equal(transaction.concept_id, "concept-restored"); assert.equal(transaction.detail, "Synthetic detail"); assert.equal(transaction.concept_review_status, "reviewed"); assert.equal(transaction.recharge_tax_minor, 0);
    assert.equal(fixture.sqlite.prepare("SELECT distribution_revision FROM finance_transactions WHERE id='transaction-restored'").get()?.distribution_revision, "revision-restored");
    assert.deepEqual(fixture.sqlite.prepare("SELECT category_id,concept_id,amount_minor,detail,task_id FROM finance_transaction_distributions WHERE transaction_id='transaction-restored' ORDER BY position").all().map((row) => ({...row})), [{category_id:"category-0",concept_id:"concept-restored",amount_minor:700,detail:"Synthetic line one",task_id:"task-restored"},{category_id:"category-2",concept_id:"concept-restored",amount_minor:500,detail:"Synthetic line two",task_id:null}]);
    const budget = fixture.sqlite.prepare("SELECT concept_id,source_task_id FROM finance_budgets WHERE id='budget-restored'").get() as Record<string, unknown>;
    assert.equal(budget.concept_id, "concept-restored"); assert.equal(budget.source_task_id, "task-restored");
    assert.equal(fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='task-budget-restored'").get()?.amount_minor, 24500);
    const obligation = fixture.sqlite.prepare("SELECT income_payment_mode,expense_payment_mode,income_reliable,stopped_from_month,covered_by_budget FROM finance_obligations WHERE id='obligation-restored'").get() as Record<string, unknown>;
    assert.equal(obligation.income_payment_mode, "variable"); assert.equal(obligation.expense_payment_mode, "variable"); assert.equal(obligation.income_reliable, 0); assert.equal(obligation.stopped_from_month, "2027-01"); assert.equal(obligation.covered_by_budget, 0);
    assert.equal(fixture.sqlite.prepare("SELECT covered_by_budget FROM finance_goals WHERE id='goal-restored'").get()?.covered_by_budget, 0);
  } finally { fixture.close(); }
});

test("el respaldo lógico conserva bancos, comisiones, detalles de cuenta y espacios financieros", async () => {
  const fixture = testDatabase();
  try {
    const backup = emptyBackup();
    await at(fixture, () => v2Action(owner, { action: "backup.restoreV2", data: backup }));
    const account = fixture.sqlite.prepare("SELECT bank_id,holder_name,holder_identification,account_number,account_type,currency FROM finance_accounts WHERE id='account-restored'").get() as Record<string, unknown>;
    assert.deepEqual({ ...account }, { bank_id: "bank-restored", holder_name: "Synthetic Holder", holder_identification: "000-0000000-0", account_number: "000000000000", account_type: "savings", currency: "DOP" });
    assert.equal(fixture.sqlite.prepare("SELECT normalized FROM finance_banks WHERE id='bank-restored'").get()?.normalized, "synthetic bank");
    const feeProfile = JSON.parse(String(fixture.sqlite.prepare("SELECT transfer_fees_json FROM finance_banks WHERE id='bank-restored'").get()?.transfer_fees_json));
    assert.deepEqual(feeProfile, { sameBankRateBps: 10, default: { achRateBps: 25, lbtrSurchargeMinor: 150 }, destinations: { "bank-destination": { achRateBps: 40, lbtrSurchargeMinor: 220 } } });
    assert.equal(fixture.sqlite.prepare("SELECT account_id FROM finance_space_accounts WHERE space_id='space-restored'").get()?.account_id, "account-restored");
    assert.equal(fixture.sqlite.prepare("SELECT default_space_id,selected_space_id FROM finance_space_preferences WHERE owner_id=?").get(owner)?.default_space_id, "space-restored");
    assert.equal(fixture.sqlite.prepare("SELECT space_id FROM finance_budgets WHERE id='budget-restored'").get()?.space_id, "space-restored");
    assert.equal((await at(fixture, () => v2StateFor(owner))).finance.selectedSpaceId, "space-restored");
    assert.equal(fixture.sqlite.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally { fixture.close(); }
});

test("una relación inválida o un fallo del lote no deja una restauración financiera parcial", async () => {
  const fixture = testDatabase();
  try {
    seedExistingConceptAndAudit(fixture);
    const invalid = emptyBackup();
    invalid.finance.conceptCategories[0].categoryId = "missing-category";
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "backup.restoreV2", data: invalid })), /relaciones de conceptos|referencias inexistentes|no pertenece a este respaldo/i);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM finance_categories WHERE owner_id=? AND id='category-old'").get(owner)?.n, 1);

    fixture.failWhen((sql) => sql.startsWith("INSERT INTO finance_concept_categories"));
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "backup.restoreV2", data: emptyBackup() })), /Injected batch failure/);
    fixture.failWhen();
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM finance_categories WHERE owner_id=? AND id='category-old'").get(owner)?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM finance_concept_categories WHERE owner_id=? AND id='relation-old'").get(owner)?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE owner_id=? AND id='audit-before'").get(owner)?.n, 1);
  } finally { fixture.close(); }
});

test("la validación previa rechaza referencias fuera del respaldo antes de reemplazar datos del espacio", async () => {
  const fixture = testDatabase();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at) VALUES(?,?,?,?)")
      .run("preserved-task", owner, "Preserved synthetic task", "2026-01-01");
    const invalid = emptyBackup();
    invalid.tasks.push({ id: "new-task", title: "Synthetic task", areaId: "area-from-another-space" });
    assert.throws(() => assertRestorableLogicalBackupReferences(invalid), /área que no pertenece a este respaldo/i);
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "validateBackup", data: invalid }));
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "backup.validateV2", data: invalid })), /área que no pertenece a este respaldo/i);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM home_tasks WHERE id='preserved-task'").get()?.n, 1);
  } finally { fixture.close(); }
});

test("las acciones de prevalidación del respaldo no cambian el estado del espacio", async () => {
  const fixture = testDatabase();
  try {
    seedExistingConceptAndAudit(fixture);
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at) VALUES(?,?,?,?)")
      .run("preserved-task", owner, "Preserved synthetic task", "2026-01-01");
    const backup = emptyBackup();
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "validateBackup", data: backup }));
    await at(fixture, () => v2Action(owner, { action: "backup.validateV2", data: backup }));
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM home_tasks WHERE id='preserved-task'").get()?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM finance_categories WHERE owner_id=? AND id='category-old'").get(owner)?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE owner_id=? AND id='audit-before'").get(owner)?.n, 1);
  } finally { fixture.close(); }
});

test("el importador se detiene antes de tocar otros datos si el JSON contiene filas de Compras", () => {
  const payload = emptyBackup();
  payload.shopping.products.push({ id: "shopping-synthetic" });
  assert.throws(() => assertRestorableLogicalBackup(payload), /datos de Compras.*No se aplicó ningún cambio/i);
  const empty = emptyBackup();
  assert.doesNotThrow(() => assertRestorableLogicalBackup(empty));
});

test("la cobertura avisa si una colección de Compras alcanza el límite exportado", () => {
  const state = { finance: { audits: [] }, shopping: { available: true, products: Array.from({ length: 5000 }, () => ({})), brands: [] } };
  const coverage = logicalBackupCoverage(state);
  assert.deepEqual(coverage.shopping.collectionsAtLimit, ["products"]);
  assert.equal(coverage.shopping.possiblyTruncated, true);
  assert.equal(coverage.shopping.restorationSupported, false);
});
