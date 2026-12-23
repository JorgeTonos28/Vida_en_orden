import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { action as homeAction } from "../lib/domain/home-service.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { testDatabase } from "./helpers/d1.ts";

const owner = "synthetic-issue39-44-owner";
const stamp = "2026-12-03T15:00:00.000Z";
const at = <T>(fixture: ReturnType<typeof testDatabase>, run: () => T) => runWithDomainDatabase(fixture.database, run, () => new Date(stamp));

function financeFixture() {
  const fixture = testDatabase();
  const { sqlite } = fixture;
  sqlite.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").run("space-1", owner, "Synthetic space", stamp, stamp);
  sqlite.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").run("space-account-1", owner, "space-1", "account-1", stamp);
  sqlite.prepare("INSERT INTO finance_space_preferences(owner_id,selected_space_id,updated_at) VALUES(?,?,?)").run(owner,"space-1",stamp);
  sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run("account-1", owner, "Synthetic account", "bank", "DOP", 100000, "2026-01-01", stamp, stamp);
  sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .run("category-a", owner, "Synthetic A", "expense", "#123456", stamp, stamp);
  sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .run("category-b", owner, "Synthetic B", "expense", "#654321", stamp, stamp);
  sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)")
    .run("concept-shared", owner, "Gastos Personales", "gastos personales", stamp, stamp);
  sqlite.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)")
    .run("relation-a", owner, "concept-shared", "category-a", stamp, stamp);
  sqlite.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)")
    .run("relation-b", owner, "concept-shared", "category-b", stamp, stamp);
  sqlite.prepare("INSERT INTO home_workspaces(user_id,budget_limit,sort_mode,created_at,updated_at) VALUES(?,?,?,?,?)")
    .run(HOUSEHOLD_SCOPE, null, "manual", stamp, stamp);
  sqlite.prepare("INSERT INTO home_areas(id,scope_id,name,color,order_index,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
    .run("home-area", HOUSEHOLD_SCOPE, "Synthetic home", "#123456", 0, stamp, stamp);
  return fixture;
}

test("v17 source remains readable and v17→v18 migration preserves legacy financial rows", async () => {
  const fixture = testDatabase(17);
  try {
    const { sqlite } = fixture;
    sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run("upgrade-account", owner, "Upgrade account", "bank", "DOP", 40000, "2026-01-01", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run("upgrade-category", owner, "Gastos Personales", "expense", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run("upgrade-concept", owner, "Vestido Ani", "vestido ani", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("legacy-expense", owner, "expense", "upgrade-account", 300000, "2026-11-30", "confirmed", "upgrade-category", "Vestido Ani", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run("legacy-budget", owner, "2026-12", "upgrade-category", 400000, "Vestido Ani", "additional", stamp, stamp);
    sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run("legacy-task", HOUSEHOLD_SCOPE, "Synthetic task", "2026-12-10", stamp, stamp);

    const before = at(fixture, () => v2StateFor(owner));
    assert.equal((await before).finance.settings.schemaV18Ready, false);
    assert.equal((await before).finance.transactions.find((row) => row.id === "legacy-expense")?.conceptId, null);
    const legacyExpense = await at(fixture, () => v2Action(owner, { action: "finance.transaction.create", type: "expense", accountId: "upgrade-account", amountMinor: 12500, occurredOn: "2026-12-03", categoryId: "upgrade-category", description: "Compra de comida", paymentMethod: "standard" })) as { id: string };
    assert.deepEqual({ ...sqlite.prepare("SELECT amount_minor,description FROM finance_transactions WHERE id=?").get(legacyExpense.id)! }, { amount_minor: 12500, description: "Compra de comida" });
    await at(fixture, () => v2Action(owner, { action: "finance.transaction.update_amount", id: legacyExpense.id, amountMinor: 13000, description: "Compra de comida actualizada" }));
    assert.deepEqual({ ...sqlite.prepare("SELECT amount_minor,description FROM finance_transactions WHERE id=?").get(legacyExpense.id)! }, { amount_minor: 13000, description: "Compra de comida actualizada" });
    const recharge = await at(fixture, () => v2Action(owner, { action: "finance.transaction.create", type: "expense", accountId: "upgrade-account", amountMinor: 20000, occurredOn: "2026-12-03", categoryId: "upgrade-category", description: "Recarga sintética", paymentMethod: "recharge" })) as { id: string };
    assert.deepEqual({ ...sqlite.prepare("SELECT amount_minor,recharge_tax_minor,payment_method FROM finance_transactions WHERE id=?").get(recharge.id)! }, { amount_minor: 20000, recharge_tax_minor: 40, payment_method: "recharge" }, "A v17 recharge remains writable during the transition.");
    const legacyObligation = await at(fixture, () => v2Action(owner, { action: "finance.obligation.create", title: "Obligación sintética", kind: "expense", expectedAmountMinor: 3000, accountId: "upgrade-account", categoryId: "upgrade-category", nextDueDate: "2026-12-03", frequency: "once" })) as { id: string };
    const legacyOccurrence = String(sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(legacyObligation.id)?.id);
    const legacyPayment = await at(fixture, () => v2Action(owner, { action: "finance.obligation.pay", occurrenceId: legacyOccurrence, amountMinor: 1000, occurredOn: "2026-12-03", description: "Pago sintético" })) as { id: string };
    assert.equal(sqlite.prepare("SELECT description FROM finance_transactions WHERE id=?").get(legacyPayment.id)?.description, "Pago sintético");
    const legacyBase = await at(fixture, () => v2Action(owner, { action: "finance.budget.set", month: "2026-12", categoryId: "upgrade-category", assignedMinor: 50000 })) as { id: string };
    const legacyAddition = await at(fixture, () => v2Action(owner, { action: "finance.budget.addition.create", month: "2026-12", categoryId: "upgrade-category", concept: "Compra eventual", assignedMinor: 1000 })) as { id: string };
    assert.equal(sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id=?").get(legacyBase.id)?.assigned_minor, 50000);
    assert.equal(sqlite.prepare("SELECT concept FROM finance_budgets WHERE id=?").get(legacyAddition.id)?.concept, "Compra eventual");
    const legacyReads = createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }, () => new Date(stamp));
    const legacySearch = await legacyReads.searchTransactions({ query: "Vestido Ani", limit: 10 }) as { items: Array<{ id: string; detail: string }> };
    assert.equal(legacySearch.items[0]?.id, "legacy-expense", "The new Worker keeps MCP searches compatible with a v17 database before schema installation.");
    const baselineTask = await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "createTask", title: "Still works on v17" })) as { id: string };
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: baselineTask.id, title: "Still editable on v17" }));
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "duplicateTask", id: baselineTask.id }));
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM home_tasks WHERE user_id=? AND title LIKE 'Still editable on v17%'").get(HOUSEHOLD_SCOPE)?.total, 2);
    await assert.rejects(() => at(fixture, () => homeAction(owner, "Synthetic owner", { action: "createTask", title: "Blocked financial task", estimatedExpenseMinor: 1000 })), /requiere instalar el esquema v18/i);

    const migration = readFileSync(new URL("../drizzle/0018_issue39_44_concepts_and_task_forecasts.sql", import.meta.url), "utf8");
    sqlite.exec(migration);
    const tx = sqlite.prepare("SELECT amount_minor,description,concept_id,detail,concept_review_status FROM finance_transactions WHERE id='legacy-expense'").get() as Record<string, unknown>;
    assert.deepEqual({ ...tx }, { amount_minor: 300000, description: "Vestido Ani", concept_id: null, detail: "", concept_review_status: "pending" });
    assert.deepEqual({ ...sqlite.prepare("SELECT amount_minor,description,concept_id,detail,concept_review_status FROM finance_transactions WHERE id=?").get(legacyExpense.id)! }, { amount_minor: 13000, description: "Compra de comida actualizada", concept_id: null, detail: "", concept_review_status: "pending" }, "Expenses written through the v17 compatibility path become explicit one-by-one review items after migration.");
    assert.equal(sqlite.prepare("SELECT concept_review_status FROM finance_transactions WHERE id=?").get(recharge.id)?.concept_review_status, "pending");
    assert.equal(sqlite.prepare("SELECT concept_review_status FROM finance_transactions WHERE id=?").get(legacyPayment.id)?.concept_review_status, "pending");
    assert.deepEqual({ ...sqlite.prepare("SELECT assigned_minor,concept,concept_id FROM finance_budgets WHERE id='legacy-budget'").get()! }, { assigned_minor: 400000, concept: "Vestido Ani", concept_id: null });
    assert.deepEqual({ ...sqlite.prepare("SELECT estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending FROM home_tasks WHERE id='legacy-task'").get()! }, { estimated_expense_minor: null, expense_category_id: null, expense_concept_id: null, expense_adjustment_pending: 0 });
    assert.equal((await at(fixture, () => v2StateFor(owner))).finance.settings.schemaV18Ready, true);
  } finally { fixture.close(); }
});

test("a partially applied v18 migration rolls back cleanly on a synthetic database", () => {
  const fixture = testDatabase(17);
  try {
    const { sqlite } = fixture;
    const statements = readFileSync(new URL("../drizzle/0018_issue39_44_concepts_and_task_forecasts.sql", import.meta.url), "utf8")
      .split("--> statement-breakpoint").map((sql) => sql.trim()).filter(Boolean);
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      for (const statement of statements.slice(0, 6)) sqlite.exec(statement);
      throw new Error("synthetic migration interruption");
    } catch (error) {
      sqlite.exec("ROLLBACK");
      assert.match(String(error), /synthetic migration interruption/);
    }
    const taskColumns = new Set(sqlite.prepare("PRAGMA table_info(home_tasks)").all().map((row) => String(row.name)));
    assert.equal(taskColumns.has("estimated_expense_minor"), false);
    assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE name='finance_concept_categories'").get(), undefined);
  } finally { fixture.close(); }
});

test("concept IDs support shared categories, separated detail, explicit legacy review, and owner checks", async () => {
  const fixture = financeFixture();
  try {
    await at(fixture, () => v2Action(owner, { action: "finance.concept.update", id: "concept-shared", concept: "Gastos personales revisados", categoryIds: ["category-a", "category-b"] }));
    const renamed = fixture.sqlite.prepare("SELECT id,concept FROM finance_concepts WHERE id='concept-shared'").get() as { id: string; concept: string };
    assert.deepEqual({ ...renamed }, { id: "concept-shared", concept: "Gastos personales revisados" });
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM finance_concept_categories WHERE owner_id=? AND concept_id=? AND active=1").get(owner, "concept-shared")?.total, 2);

    const created = await at(fixture, () => v2Action(owner, { action: "finance.transaction.create", type: "expense", accountId: "account-1", amountMinor: 12500, occurredOn: "2026-12-03", categoryId: "category-a", conceptId: "concept-shared", detail: "Uniforme Abel", description: "ignored legacy label" })) as { id: string };
    const saved = fixture.sqlite.prepare("SELECT concept_id,detail,description,amount_minor FROM finance_transactions WHERE id=?").get(created.id);
    assert.deepEqual({ ...saved }, { concept_id: "concept-shared", detail: "Uniforme Abel", description: "Gastos personales revisados", amount_minor: 12500 });
    await at(fixture, () => v2Action(owner, { action: "finance.transaction.update_amount", id: created.id, amountMinor: 12500, detail: "Uniforme Abel · talla 12" }));
    assert.equal(fixture.sqlite.prepare("SELECT detail FROM finance_transactions WHERE id=?").get(created.id)?.detail, "Uniforme Abel · talla 12", "A detail-only edit is not discarded as an unchanged transaction.");

    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("legacy-review", owner, "expense", "account-1", 9000, "2026-11-30", "confirmed", "category-a", "Vestido Anny", stamp, stamp);
    await at(fixture, () => v2Action(owner, { action: "finance.transaction.review_legacy", id: "legacy-review", categoryId: "category-b", conceptId: "concept-shared", detail: "Vestido de Anny" }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor,category_id,concept_id,detail,description,concept_review_status FROM finance_transactions WHERE id='legacy-review'").get()! }, {
      amount_minor: 9000, category_id: "category-b", concept_id: "concept-shared", detail: "Vestido de Anny", description: "Vestido Anny", concept_review_status: "reviewed",
    });
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE entity_id='legacy-review' AND action='legacy_concept_reviewed'").get()?.total, 1);
    await assert.rejects(() => at(fixture, () => v2Action("synthetic-other-owner", { action: "finance.transaction.review_legacy", id: "legacy-review", categoryId: "category-b", conceptId: "concept-shared" })), /no encontrado|no existe|no pertenece/i);

    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run("legacy-budget-review", owner, "2026-11", "category-a", 32100, "Vestido Anny", "additional", stamp, stamp);
    await at(fixture, () => v2Action(owner, { action: "finance.budget.review_legacy", id: "legacy-budget-review", conceptId: "concept-shared" }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT month,category_id,assigned_minor,concept,concept_id FROM finance_budgets WHERE id='legacy-budget-review'").get()! }, {
      month: "2026-11", category_id: "category-a", assigned_minor: 32100, concept: "Vestido Anny", concept_id: "concept-shared",
    });
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE entity_id='legacy-budget-review' AND action='legacy_concept_reviewed'").get()?.total, 1);

    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run("legacy-base-budget-review", owner, "2026-11", "category-a", 550000, "Process divorce", "base", stamp, stamp);
    await at(fixture, () => v2Action(owner, { action: "finance.budget.review_legacy", id: "legacy-base-budget-review", conceptId: "concept-shared" }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT month,category_id,assigned_minor,concept,concept_id,allocation_type FROM finance_budgets WHERE id='legacy-base-budget-review'").get()! }, {
      month: "2026-11", category_id: "category-a", assigned_minor: 550000, concept: "Process divorce", concept_id: "concept-shared", allocation_type: "base",
    }, "explicit review adds only the selected persistent ID; a base amount and its historical text remain unchanged");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE entity_id='legacy-base-budget-review' AND action='legacy_concept_reviewed'").get()?.total, 1);
  } finally { fixture.close(); }
});

test("task forecast incorporation uses exact IDs, cents, shared assignment portions, and retry-safe effects", async () => {
  const fixture = financeFixture();
  try {
    const createTask = (id: string, title: string, amount: number, scheduledDate: string) => {
      fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(id, HOUSEHOLD_SCOPE, title, scheduledDate, amount, "category-a", "concept-shared", 0, stamp, stamp);
    };
    createTask("task-a", "Synthetic task A", 10000, "2026-12-10");
    createTask("task-b", "Synthetic task B", 7000, "2026-12-11");
    const base = await at(fixture, () => v2Action(owner, { action: "finance.budget.addition.create", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", assignedMinor: 11500 })) as { id: string };

    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-a", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: base.id, amountMinor: 4000 }));
    const first = fixture.sqlite.prepare("SELECT id,amount_minor FROM finance_task_budget_allocations WHERE owner_id=? AND task_id='task-a'").get(owner) as { id: string; amount_minor: number };
    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-b", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: base.id, amountMinor: 2500 }));
    const beforeRetry = fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id=?").get(base.id)?.assigned_minor;
    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-a", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: base.id, amountMinor: 4000 }));
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").get(owner, base.id)?.total, 2);
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id=?").get(base.id)?.assigned_minor, beforeRetry);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE entity_id=? AND action='incorporated'").get(base.id)?.total, 2, "Retrying the same requested task portion does not add another audit effect.");
    assert.equal(Number(beforeRetry), 11500);
    assert.equal(fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id=?").get(first.id)?.amount_minor, 4000);
    createTask("task-c", "Synthetic task C", 10000, "2026-12-12");
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run("foreign-budget", "different-synthetic-owner", "2026-12", "category-a", 7000, "Private synthetic budget", "additional", stamp, stamp);
    for (const budgetId of ["missing-budget", "foreign-budget"]) {
      await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-c", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId, amountMinor: 5000 })), (error: unknown) => {
        assert.equal((error as Error).name, "DomainReferenceError");
        return true;
      });
      assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM finance_task_budget_allocations WHERE owner_id=? AND task_id='task-c'").get(owner)?.total, 0, "an absent or other-owner budget reference cannot create task links");
      assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM finance_budgets WHERE id='missing-budget' AND owner_id=?").get(owner)?.total, 0, "a caller-supplied missing ID cannot create a new budget row");
      assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='foreign-budget' AND owner_id='different-synthetic-owner'").get()?.assigned_minor, 7000, "an inaccessible budget is not modified");
    }
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-c", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: base.id, amountMinor: 6000 })), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "task_budget_existing_coverage_insufficient");
      return true;
    });
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id=?").get(base.id)?.assigned_minor, 11500, "a failed request cannot inflate an existing budget");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) total FROM finance_task_budget_allocations WHERE owner_id=? AND budget_id=?").get(owner, base.id)?.total, 2, "a failed request leaves all task portions intact");
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-a", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: base.id, amountMinor: 3000 })), /no puede reducir/i);
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "task-a", month: "2026-12", categoryId: "category-b", conceptId: "concept-shared", budgetId: base.id, amountMinor: 5000 })), /no coincide/i);

    await at(fixture, () => v2Action(owner, { action: "finance.budget.addition.create", month: "2027-01", categoryId: "category-a", conceptId: "concept-shared", assignedMinor: 9000 }));
    await at(fixture, () => v2Action(owner, { action: "finance.budget.addition.create", month: "2026-12", categoryId: "category-b", conceptId: "concept-shared", assignedMinor: 11000 }));
    const independent = fixture.sqlite.prepare("SELECT month,category_id,assigned_minor,concept_id FROM finance_budgets WHERE owner_id=? AND concept_id=? ORDER BY month,category_id").all(owner, "concept-shared");
    assert.deepEqual(independent.map((row) => [row.month, row.category_id, row.assigned_minor]), [["2026-12", "category-a", 11500], ["2026-12", "category-b", 11000], ["2027-01", "category-a", 9000]]);
  } finally { fixture.close(); }
});

test("a task without an estimate can reconcile only explicit actual shortfall in the matching month without inflating a budget", async () => {
  const fixture = financeFixture();
  try {
    const { sqlite } = fixture;
    sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,created_at,updated_at) VALUES(?,?,?,?,NULL,?,?,?,?)")
      .run("actual-only-task", HOUSEHOLD_SCOPE, "Synthetic actual-only task", "2026-12-10", "category-a", "concept-shared", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("actual-dec-budget", owner, "2026-12", "category-a", 5000, "space-1", "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("actual-jan-budget", owner, "2027-01", "category-a", 5000, "space-1", "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,'expense','account-1',3000,'2026-12-02','confirmed',?,?,?,'Synthetic actual expense',?,?)")
      .run("actual-only-spend", owner, "category-a", "concept-shared", "actual-only-task", stamp, stamp);
    const reads = createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }, () => new Date(stamp));
    const detail = await reads.getTask({ task_id: "actual-only-task" }) as { task: { taskFinancialSummary: { estimateMinor: number | null; executedMinor: number; uncoveredExecutedMinor: number; executionCoverageByMonth: Array<{ month: string; uncoveredMinor: number }> } } };
    assert.equal(detail.task.taskFinancialSummary.estimateMinor, null);
    assert.equal(detail.task.taskFinancialSummary.executedMinor, 3000);
    assert.equal(detail.task.taskFinancialSummary.uncoveredExecutedMinor, 3000);
    assert.deepEqual(detail.task.taskFinancialSummary.executionCoverageByMonth, [{ month: "2026-12", executedMinor: 3000, assignedMinor: 0, uncoveredMinor: 3000 }]);
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "actual-only-task", month: "2027-01", categoryId: "category-a", conceptId: "concept-shared", budgetId: "actual-jan-budget", amountMinor: 1000 })), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "task_budget_coverage_exceeds_shortfall");
      return true;
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM finance_task_budget_allocations WHERE task_id='actual-only-task'").get()?.total, 0);
    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "actual-only-task", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: "actual-dec-budget", amountMinor: 3000 }));
    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "actual-only-task", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: "actual-dec-budget", amountMinor: 3000 }));
    assert.deepEqual({ ...sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE task_id='actual-only-task'").get()! }, { amount_minor: 3000 });
    assert.equal(sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='actual-dec-budget'").get()?.assigned_minor, 5000, "reconciliation consumes existing assignment capacity without raising its total");
    assert.equal(sqlite.prepare("SELECT finance_space_id FROM home_tasks WHERE id='actual-only-task'").get()?.finance_space_id, "space-1", "an explicit budget selection pins the previously unscoped task to its selected space");
    const reconciled = await reads.getTask({ task_id: "actual-only-task" }) as { task: { taskFinancialSummary: { uncoveredExecutedMinor: number; executionCoverageByMonth: Array<{ month: string; assignedMinor: number; uncoveredMinor: number }>; review: { status: string } } } };
    assert.deepEqual(reconciled.task.taskFinancialSummary.executionCoverageByMonth, [{ month: "2026-12", executedMinor: 3000, assignedMinor: 3000, uncoveredMinor: 0 }]);
    assert.equal(reconciled.task.taskFinancialSummary.uncoveredExecutedMinor, 0);
    assert.equal(reconciled.task.taskFinancialSummary.review.status, "clear");
  } finally { fixture.close(); }
});

test("a multi-period task budget review validates the whole batch before writing any portion", async () => {
  const fixture = financeFixture();
  try {
    const { sqlite } = fixture;
    sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("atomic-review-task", HOUSEHOLD_SCOPE, "Synthetic atomic review", "2026-12-10", 12000, "category-a", "concept-shared", 0, stamp, stamp);
    for (const [budgetId, month] of [["atomic-dec", "2026-12"], ["atomic-jan", "2027-01"]]) {
      sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,5000,'Gastos Personales','concept-shared','additional',?,?)")
        .run(budgetId, owner, month, "category-a", stamp, stamp);
    }
    for (const [allocationId, budgetId] of [["atomic-link-dec", "atomic-dec"], ["atomic-link-jan", "atomic-jan"]]) {
      sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,5000,?,?)")
        .run(allocationId, owner, "atomic-review-task", budgetId, stamp, stamp);
    }
    sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,'expense','account-1',1000,'2026-12-02','confirmed','category-a','concept-shared',?,'Synthetic review expense',?,?)")
      .run("atomic-review-spend", owner, "atomic-review-task", stamp, stamp);
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.adjust", taskId: "atomic-review-task", adjustments: [{ allocationId: "atomic-link-dec", amountMinor: 3000 }] })), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "task_budget_adjustment_incomplete"); return true;
    });
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.adjust", taskId: "atomic-review-task", adjustments: [{ allocationId: "atomic-link-dec", amountMinor: 3000 }, { allocationId: "atomic-link-jan", amountMinor: 7000 }] })), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "task_budget_exceeds_budget"); return true;
    });
    assert.deepEqual(sqlite.prepare("SELECT id,amount_minor FROM finance_task_budget_allocations WHERE task_id='atomic-review-task' ORDER BY id").all().map((row)=>({...row})), [{ id: "atomic-link-dec", amount_minor: 5000 }, { id: "atomic-link-jan", amount_minor: 5000 }]);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM audit_log WHERE entity_id='atomic-review-task' AND action='adjusted'").get()?.total, 0);
    assert.deepEqual({ ...sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='atomic-dec'").get()! }, { assigned_minor: 5000 });
    assert.deepEqual({ ...sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='atomic-jan'").get()! }, { assigned_minor: 5000 });
  } finally { fixture.close(); }
});

test("a task can use available category-wide base coverage without increasing the budget total", async () => {
  const fixture = financeFixture();
  try {
    const { sqlite } = fixture;
    const createTask = (id: string, title: string, estimate: number) => sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,finance_space_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(id, HOUSEHOLD_SCOPE, title, "2026-12-10", estimate, "category-a", "concept-shared", "space-1", stamp, stamp);
    createTask("base-task-a", "Synthetic base covered A", 6000);
    createTask("base-task-b", "Synthetic base covered B", 2000);
    createTask("base-task-c", "Synthetic base capacity C", 5000);
    sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("category-base", owner, "2026-12", "category-a", 9000, "space-1", "Synthetic category base", null, "base", stamp, stamp);
    sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,'expense','account-1',6500,'2026-12-09','confirmed',?,?,?,?,?,?)")
      .run("base-task-a-spend", owner, "category-a", "concept-shared", "base-task-a", "Synthetic linked expense", stamp, stamp);

    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "base-task-a", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: "category-base", amountMinor: 6500 }));
    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "base-task-b", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: "category-base", amountMinor: 1000 }));
    assert.equal(sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='category-base'").get()?.assigned_minor, 9000);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM finance_task_budget_allocations WHERE budget_id='category-base'").get()?.total, 2);

    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "base-task-c", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", budgetId: "category-base", amountMinor: 2000 })), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "task_budget_existing_coverage_insufficient");
      return true;
    });
    assert.equal(sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='category-base'").get()?.assigned_minor, 9000);
    assert.equal(sqlite.prepare("SELECT COUNT(*) total FROM finance_task_budget_allocations WHERE task_id='base-task-c'").get()?.total, 0);

    const reads = createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }, () => new Date(stamp));
    const detail = await reads.getTask({ task_id: "base-task-a" }) as { task: { taskFinancialSummary: { estimateMinor: number; executedMinor: number; assignedEligibleMinor: number; deviationMinor: number; uncoveredExecutedMinor: number; review: { status: string }; allocations: Array<{ allocationType: string | null; eligible: boolean }> } } };
    assert.deepEqual({ estimate: detail.task.taskFinancialSummary.estimateMinor, actual: detail.task.taskFinancialSummary.executedMinor, assigned: detail.task.taskFinancialSummary.assignedEligibleMinor, deviation: detail.task.taskFinancialSummary.deviationMinor, uncovered: detail.task.taskFinancialSummary.uncoveredExecutedMinor, review: detail.task.taskFinancialSummary.review.status }, {
      estimate: 6000, actual: 6500, assigned: 6500, deviation: 500, uncovered: 0, review: "clear",
    });
    assert.deepEqual(detail.task.taskFinancialSummary.allocations.map((item) => ({ allocationType: item.allocationType, eligible: item.eligible })), [{ allocationType: "base", eligible: true }]);
  } finally { fixture.close(); }
});

test("MCP reads expose stable concept IDs, task financial plans, shared budget portions, and unbudgeted forecast", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("mcp-task", HOUSEHOLD_SCOPE, "Synthetic MCP task", "2026-12-10", 10000, "category-a", "concept-shared", 0, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("mcp-budget", owner, "2026-12", "category-a", 4000, "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("mcp-link", owner, "mcp-task", "mcp-budget", 4000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,detail,task_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("mcp-spend", owner, "expense", "account-1", 1000, "2026-12-02", "confirmed", "category-a", "concept-shared", "MCP detail", "mcp-task", "Gastos Personales", stamp, stamp);
    const reads = createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }, () => new Date(stamp));
    const concepts = await reads.listConcepts({ limit: 50 }) as { items: Array<{ id: string; active: boolean; categoryIds: string[] }> };
    assert.deepEqual(concepts.items.find((item) => item.id === "concept-shared"), { id: "concept-shared", concept: "Gastos Personales", normalized: "gastos personales", active: true, categoryIds: ["category-a", "category-b"], categoryRelations: [{ categoryId: "category-a", categoryName: "Synthetic A", active: true }, { categoryId: "category-b", categoryName: "Synthetic B", active: true }], createdAt: stamp, updatedAt: stamp });
    const budget = await reads.getBudget({ month: "2026-12", limit: 50 }) as { taskForecasts: Array<{ taskId: string; estimateMinor: number; spentMinor: number; remainingMinor: number; coveredRemainingMinor: number; unbudgetedMinor: number; uncoveredExecutedMinor: number; executionCoverageByMonth: unknown[]; allocationIds: Array<{ allocationId: string; budgetId: string }> }>; summary: { taskForecastUnbudgetedMinor: number } };
    assert.deepEqual(budget.taskForecasts[0], { taskId: "mcp-task", title: "Synthetic MCP task", month: "2026-12", categoryId: "category-a", conceptId: "concept-shared", financeSpaceId: null, estimateMinor: 10000, spentMinor: 1000, remainingMinor: 9000, coveredRemainingMinor: 3000, unbudgetedMinor: 6000, adjustmentPending: false, uncoveredExecutedMinor: 0, executionCoverageByMonth: [{ month: "2026-12", executedMinor: 1000, assignedMinor: 4000, uncoveredMinor: 0 }], allocationIds: [{ allocationId: "mcp-link", budgetId: "mcp-budget", month: "2026-12", amountMinor: 4000 }] });
    assert.equal(budget.summary.taskForecastUnbudgetedMinor, 6000);
    const allocations = await reads.listBudgetAllocations({ month: "2026-12" }) as { items: Array<{ id: string; conceptId: string; taskPortions: Array<{ allocationId: string; taskId: string; amountMinor: number }> }> };
    assert.deepEqual(allocations.items.find((item) => item.id === "mcp-budget"), { id: "mcp-budget", month: "2026-12", categoryId: "category-a", categoryName: "Synthetic A", categoryColor: "#123456", assignedMinor: 4000, concept: "Gastos Personales", allocationDetail: "", conceptId: "concept-shared", sourceTaskId: null, allocationType: "additional", taskPortions: [{ allocationId: "mcp-link", taskId: "mcp-task", taskTitle: "Synthetic MCP task", amountMinor: 4000 }], createdAt: stamp, updatedAt: stamp });
    const task = await reads.getTask({ task_id: "mcp-task" }) as { task: { estimatedExpenseMinor: number; expenseCategoryId: string; expenseConceptId: string } };
    assert.equal(task.task.estimatedExpenseMinor, 10000); assert.equal(task.task.expenseCategoryId, "category-a"); assert.equal(task.task.expenseConceptId, "concept-shared");
    const transactions = await reads.searchTransactions({ query: "MCP detail", limit: 10 }) as { items: Array<{ conceptId: string; detail: string; conceptReviewStatus: string }> };
    assert.equal(transactions.items[0].conceptId, "concept-shared"); assert.equal(transactions.items[0].detail, "MCP detail"); assert.equal(transactions.items[0].conceptReviewStatus, "pending");
    const all = await reads.searchAll({ query: "MCP detail", limit_per_type: 10 }) as { private: { transactions: Array<{ id: string; detail: string }> } };
    assert.equal(all.private.transactions[0]?.id, "mcp-spend");
    assert.equal(all.private.transactions[0]?.detail, "MCP detail");
  } finally { fixture.close(); }
});

test("task schedule edits keep confirmed spend and old assignment rows unchanged until explicit review", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("scheduled-task", HOUSEHOLD_SCOPE, "Scheduled task", "2026-12-10", 10000, "category-a", "concept-shared", 0, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("linked-budget", owner, "2026-12", "category-a", 8000, "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("linked-portion", owner, "scheduled-task", "linked-budget", 8000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("task-spend", owner, "expense", "account-1", 2500, "2026-12-02", "confirmed", "category-a", "concept-shared", "scheduled-task", "Gastos Personales", stamp, stamp);
    const reads = createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }, () => new Date(stamp));
    const decemberBefore = await reads.getBudget({ month: "2026-12", limit: 50 }) as { taskForecasts: Array<{ taskId: string; month: string | null }> };
    assert.equal(decemberBefore.taskForecasts.find((row) => row.taskId === "scheduled-task")?.month, "2026-12");
    const payload = { action: "updateTask", id: "scheduled-task", scheduledDate: "2027-01-10" };
    await at(fixture, () => homeAction(owner, "Synthetic owner", payload));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT scheduled_date,expense_adjustment_pending FROM home_tasks WHERE id='scheduled-task'").get()! }, { scheduled_date: "2027-01-10", expense_adjustment_pending: 1 });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor,occurred_on,status,task_id FROM finance_transactions WHERE id='task-spend'").get()! }, { amount_minor: 2500, occurred_on: "2026-12-02", status: "confirmed", task_id: "scheduled-task" });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='linked-portion'").get()! }, { amount_minor: 8000 });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='linked-budget'").get()! }, { assigned_minor: 8000 });
    const decemberAfter = await reads.getBudget({ month: "2026-12", limit: 50 }) as { taskForecasts: Array<{ taskId: string }> };
    const januaryAfter = await reads.getBudget({ month: "2027-01", limit: 50 }) as { taskForecasts: Array<{ taskId: string; month: string | null; adjustmentPending: boolean }> };
    assert.equal(decemberAfter.taskForecasts.some((row) => row.taskId === "scheduled-task"), false);
    assert.equal(januaryAfter.taskForecasts.find((row) => row.taskId === "scheduled-task")?.month, "2027-01");
    assert.equal(januaryAfter.taskForecasts.find((row) => row.taskId === "scheduled-task")?.adjustmentPending, true);
    await assert.rejects(() => at(fixture, () => v2Action(owner, { action: "finance.task_budget.incorporate", taskId: "scheduled-task", month: "2027-01", categoryId: "category-a", conceptId: "concept-shared", amountMinor: 7500 })), /revisa primero/i);
    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.adjust", taskId: "scheduled-task", adjustments: [{ allocationId: "linked-portion", amountMinor: 2500 }] }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='linked-portion'").get()! }, { amount_minor: 2500 });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='linked-budget'").get()! }, { assigned_minor: 8000 }, "review reallocates the linked portion inside the existing row without reducing or increasing its total");
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT expense_adjustment_pending FROM home_tasks WHERE id='scheduled-task'").get()! }, { expense_adjustment_pending: 0 });
  } finally { fixture.close(); }
});

test("calendar scheduling preserves task identity and rejects a date before an unfinished dependency", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,done,archived,dependencies,created_at,updated_at) VALUES(?,?,?,?,0,0,?,?,?)")
      .run("dependency", HOUSEHOLD_SCOPE, "Synthetic prerequisite", "2026-12-18", "[]", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,done,archived,dependencies,created_at,updated_at) VALUES(?,?,?,?,0,0,?,?,?)")
      .run("dependent-task", HOUSEHOLD_SCOPE, "Synthetic dependent", "", '["dependency"]', stamp, stamp);
    await assert.rejects(() => at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "dependent-task", scheduledDate: "2026-12-10" })), /posterior a la dependencia/i);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT id,scheduled_date,done,parent_id,start_date,due_date FROM home_tasks WHERE id='dependent-task'").get()! }, {
      id: "dependent-task", scheduled_date: "", done: 0, parent_id: null, start_date: "", due_date: "",
    });
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "dependent-task", scheduledDate: "2026-12-20" }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT id,scheduled_date,done,parent_id,start_date,due_date FROM home_tasks WHERE id='dependent-task'").get()! }, {
      id: "dependent-task", scheduled_date: "2026-12-20", done: 0, parent_id: null, start_date: "", due_date: "",
    });
  } finally { fixture.close(); }
});

test("schedule-only updates preserve the task's own inherited-context IDs", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,parent_id,area_id,project_id,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?, ?,?)")
      .run("context-parent", HOUSEHOLD_SCOPE, "Parent", null, "home-area", null, "", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,parent_id,area_id,project_id,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?, ?,?)")
      .run("context-child", HOUSEHOLD_SCOPE, "Child", "context-parent", null, null, "", stamp, stamp);
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "context-child", scheduledDate: "2026-12-12" }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT id,parent_id,area_id,project_id,scheduled_date,done,start_date,due_date FROM home_tasks WHERE id='context-child'").get()! }, {
      id: "context-child", parent_id: "context-parent", area_id: null, project_id: null, scheduled_date: "2026-12-12", done: 0, start_date: "", due_date: "",
    });
  } finally { fixture.close(); }
});

test("reprogramar una tarea dentro del mismo mes conserva el vínculo y no crea una alerta ni forecast duplicado", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,finance_space_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,?,?)")
      .run("same-month-task", HOUSEHOLD_SCOPE, "Same month task", "2026-12-14", 400000, "category-a", "concept-shared", "space-1", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("same-month-budget", owner, "2026-12", "category-a", 400000, "space-1", "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("same-month-link", owner, "same-month-task", "same-month-budget", 400000, stamp, stamp);
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "same-month-task", scheduledDate: "2026-12-16", description: "Updated ordinary text" }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT scheduled_date,expense_adjustment_pending FROM home_tasks WHERE id='same-month-task'").get()! }, { scheduled_date: "2026-12-16", expense_adjustment_pending: 0 });
    assert.equal(fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='same-month-link'").get()?.amount_minor, 400000);
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='same-month-budget'").get()?.assigned_minor, 400000);
    const budget = await createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }).getBudget({ month: "2026-12", limit: 50 }) as { summary: { taskForecastUnbudgetedMinor: number }; taskForecasts: Array<{ taskId: string }> };
    assert.equal(budget.summary.taskForecastUnbudgetedMinor, 0);
    assert.equal(budget.taskForecasts.some((row) => row.taskId === "same-month-task"), false);
  } finally { fixture.close(); }
});

test("la revisión MCP concilia gasto distribuido por encima del estimado sin duplicar el presupuesto compartido", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,finance_space_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,1,?,?)")
      .run("overrun-task", HOUSEHOLD_SCOPE, "Covered overrun", "2026-12-12", 50000, "category-a", "concept-shared", "space-1", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,finance_space_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,0,?,?)")
      .run("other-task", HOUSEHOLD_SCOPE, "Other shared task", "2026-12-12", 20000, "category-a", "concept-shared", "space-1", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("shared-overrun-budget", owner, "2026-12", "category-a", 120000, "space-1", "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("overrun-link", owner, "overrun-task", "shared-overrun-budget", 50000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("other-link", owner, "other-task", "shared-overrun-budget", 20000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("distributed-overrun", owner, "expense", "account-1", 100000, "2026-12-13", "confirmed", "category-a", "concept-shared", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run("overrun-line", owner, "distributed-overrun", "category-a", "concept-shared", 100000, "Synthetic allocated principal", 0, "overrun-task", stamp, stamp);

    await at(fixture, () => v2Action(owner, { action: "finance.task_budget.adjust", taskId: "overrun-task", adjustments: [{ allocationId: "overrun-link", amountMinor: 100000 }] }));
    assert.equal(fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='overrun-link'").get()?.amount_minor, 100000);
    assert.equal(fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='other-link'").get()?.amount_minor, 20000);
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='shared-overrun-budget'").get()?.assigned_minor, 120000, "reclassification moves existing coverage within the row; it does not raise the row total");
    assert.equal(fixture.sqlite.prepare("SELECT expense_adjustment_pending FROM home_tasks WHERE id='overrun-task'").get()?.expense_adjustment_pending, 0);
    const budget = await createMcpReadService(fixture.database, { userId: owner, email: "synthetic@example.test", fullName: null }).getBudget({ month: "2026-12", limit: 50 }) as { summary: { expenseBudgetedMinor: number; expenseActualMinor: number; taskForecastUnbudgetedMinor: number } };
    assert.equal(budget.summary.expenseBudgetedMinor, 120000);
    assert.equal(budget.summary.expenseActualMinor, 100000);
    assert.equal(budget.summary.taskForecastUnbudgetedMinor, 0);
  } finally { fixture.close(); }
});

test("completion and archive preserve allocated money and flag only this task's unspent remainder", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("close-task", HOUSEHOLD_SCOPE, "Task to close", "2026-12-10", 10000, "category-a", "concept-shared", 0, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("other-task", HOUSEHOLD_SCOPE, "Shared task", "2026-12-11", 9000, "category-a", "concept-shared", 0, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("shared-budget", owner, "2026-12", "category-a", 15000, "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("close-link", owner, "close-task", "shared-budget", 8000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("other-link", owner, "other-task", "shared-budget", 7000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("close-spend", owner, "expense", "account-1", 3000, "2026-12-02", "confirmed", "category-a", "concept-shared", "close-task", "Historical detail", stamp, stamp);

    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "setDone", id: "close-task", done: true }));
    assert.equal(fixture.sqlite.prepare("SELECT expense_adjustment_pending FROM home_tasks WHERE id='close-task'").get()?.expense_adjustment_pending, 1);
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='shared-budget'").get()?.assigned_minor, 15000);
    assert.deepEqual(fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id IN ('close-link','other-link') ORDER BY id").all().map((row) => row.amount_minor), [8000, 7000]);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor,concept_id,detail,task_id,status FROM finance_transactions WHERE id='close-spend'").get()! }, { amount_minor: 3000, concept_id: "concept-shared", detail: "", task_id: "close-task", status: "confirmed" });

    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "archiveTask", id: "close-task", archived: true }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT archived,expense_adjustment_pending FROM home_tasks WHERE id='close-task'").get()! }, { archived: 1, expense_adjustment_pending: 1 });
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='shared-budget'").get()?.assigned_minor, 15000);
  } finally { fixture.close(); }
});

test("estimate edits preserve assignments and reject totals below already confirmed task spend", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("estimate-task", HOUSEHOLD_SCOPE, "Estimate task", "2026-12-10", 10000, "category-a", "concept-shared", 0, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("estimate-budget", owner, "2026-12", "category-a", 4000, "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("estimate-link", owner, "estimate-task", "estimate-budget", 4000, stamp, stamp);
    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "estimate-task", estimatedExpenseMinor: 12000 }));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT estimated_expense_minor,expense_adjustment_pending FROM home_tasks WHERE id='estimate-task'").get()! }, { estimated_expense_minor: 12000, expense_adjustment_pending: 1 });
    assert.equal(fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='estimate-budget'").get()?.assigned_minor, 4000);

    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("estimate-spend", owner, "expense", "account-1", 8000, "2026-12-02", "confirmed", "category-a", "concept-shared", "estimate-task", "Original movement", stamp, stamp);
    const response = await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "estimate-task", estimatedExpenseMinor: 7000 })) as { warning?: string };
    assert.match(response.warning || "", /no puede quedar por debajo del gasto confirmado/i);
    assert.equal(fixture.sqlite.prepare("SELECT estimated_expense_minor FROM home_tasks WHERE id='estimate-task'").get()?.estimated_expense_minor, 12000);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor,occurred_on,status,category_id,concept_id,task_id,description FROM finance_transactions WHERE id='estimate-spend'").get()! }, { amount_minor: 8000, occurred_on: "2026-12-02", status: "confirmed", category_id: "category-a", concept_id: "concept-shared", task_id: "estimate-task", description: "Original movement" });
  } finally { fixture.close(); }
});

test("ordinary task create, edit, completion, and archive work with Finance locked without changing ledger data", async () => {
  const fixture = financeFixture();
  try {
    fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,description,priority,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("locked-task", HOUSEHOLD_SCOPE, "Original task", "Original notes", "P", "2026-12-10", 10000, "category-a", "concept-shared", 0, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run("locked-budget", owner, "2026-12", "category-a", 4000, "Gastos Personales", "concept-shared", "additional", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("locked-allocation", owner, "locked-task", "locked-budget", 4000, stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,task_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("locked-spend", owner, "expense", "account-1", 8000, "2026-12-02", "confirmed", "category-a", "concept-shared", "locked-task", "Original expense", stamp, stamp);

    const options = { financeUnlocked: false };
    const refusedEstimate = await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "locked-task", title: "Tarea editada RD$100", description: "Nota ordinaria con RD$25", priority: "P++", estimatedExpenseMinor: 7000 }, options)) as { warning?: string };
    assert.match(refusedEstimate.warning || "", /no se cambió el estimado/i);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT title,description,priority,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending FROM home_tasks WHERE id='locked-task'").get()! }, {
      title: "Tarea editada RD$100", description: "Nota ordinaria con RD$25", priority: "P++", estimated_expense_minor: 10000,
      expense_category_id: "category-a", expense_concept_id: "concept-shared", expense_adjustment_pending: 0,
    });

    await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "updateTask", id: "locked-task", scheduledDate: "2026-12-11", estimatedExpenseMinor: 12000 }, options));
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending FROM home_tasks WHERE id='locked-task'").get()! }, {
      scheduled_date: "2026-12-11", estimated_expense_minor: 12000, expense_category_id: "category-a", expense_concept_id: "concept-shared", expense_adjustment_pending: 1,
    });
    const completed = await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "setDone", id: "locked-task", done: true }, options)) as { warning?: string };
    assert.equal(completed.warning, undefined);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT done,expense_adjustment_pending FROM home_tasks WHERE id='locked-task'").get()! }, { done: 1, expense_adjustment_pending: 1 });
    const archived = await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "archiveTask", id: "locked-task", archived: true }, options)) as { warning?: string };
    assert.equal(archived.warning, undefined);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT archived,expense_adjustment_pending FROM home_tasks WHERE id='locked-task'").get()! }, { archived: 1, expense_adjustment_pending: 1 });

    const created = await at(fixture, () => homeAction(owner, "Synthetic owner", { action: "createTask", title: "Nueva tarea RD$80", description: "Texto íntegro", estimatedExpenseMinor: 8000 }, options)) as { id: string };
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT title,description,estimated_expense_minor,expense_category_id,expense_concept_id FROM home_tasks WHERE id=?").get(created.id)! }, {
      title: "Nueva tarea RD$80", description: "Texto íntegro", estimated_expense_minor: 8000, expense_category_id: null, expense_concept_id: null,
    });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor,category_id,concept_id,task_id,description,status FROM finance_transactions WHERE id='locked-spend'").get()! }, {
      amount_minor: 8000, category_id: "category-a", concept_id: "concept-shared", task_id: "locked-task", description: "Original expense", status: "confirmed",
    });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='locked-allocation'").get()! }, { amount_minor: 4000 });
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='locked-budget'").get()! }, { assigned_minor: 4000 });
  } finally { fixture.close(); }
});
