import assert from "node:assert/strict";
import test from "node:test";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import type { ApprovalVerifier, PlanAction } from "../lib/mcp/plans/types.ts";
import { testDatabase } from "./helpers/d1.ts";
import { action as homeAction, taskBudgetSpendByMonth } from "../lib/domain/home-service.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";

const actor = { userId: "synthetic-mcp-owner", email: "owner@example.test", fullName: "Synthetic owner" };
const date = "2026-12-21";
const stamp = `${date}T12:00:00.000Z`;
const verifier: ApprovalVerifier = { channel: "isolated-test", async verify(proof, challenge) {
  if (proof !== challenge) throw Error("Synthetic approval did not match its challenge");
  return { credentialId: "synthetic-authenticator" };
} };

function withBindLimit(database: D1Database, max = 100): D1Database {
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => new Proxy(statement, {
    get(target, property) {
      if (property === "bind") return (...values: unknown[]) => {
        if (values.length > max) throw new Error(`Synthetic D1 limit: ${values.length} bind parameters exceeds ${max}`);
        return wrap(Reflect.apply(Reflect.get(target, property), target, values) as D1PreparedStatement);
      };
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const limited = {
    prepare(sql: string) { return wrap(database.prepare(sql)); },
    batch(statements: D1PreparedStatement[]) { return database.batch(statements); },
    withSession() { return limited; },
  } as unknown as D1Database;
  return limited;
}

function fixture(maxBinds = 100, queryLimit = 400) {
  const raw = testDatabase();
  const database = withBindLimit(raw.database, maxBinds);
  const engine = new ProposalEngine(database, {
    actor, registry: actionRegistry, verifier, executionEnabled: false,
    queryLimit,
    now: () => new Date(stamp),
  });
  const run = (actions: PlanAction[]) => engine.prepare(actions);
  seed(raw.sqlite);
  return { ...raw, database, engine, run };
}

function seed(sqlite: ReturnType<typeof testDatabase>["sqlite"]) {
  sqlite.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES('space',?,'Synthetic space',1,?,?)").run(actor.userId, stamp, stamp);
  sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES('account',?,'Synthetic account','bank','DOP',1000000,'2026-01-01',0,?,?,'Synthetic Bank')").run(actor.userId, stamp, stamp);
  sqlite.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES('space-account',?,'space','account',?)").run(actor.userId, stamp);
  for (let index = 1; index <= 7; index++) {
    sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,'expense',?,?)").run(`category-${index}`, actor.userId, `Synthetic category ${index}`, stamp, stamp);
    sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(`concept-${index}`, actor.userId, `Synthetic concept ${index}`, `synthetic concept ${index}`, stamp, stamp);
    sqlite.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?,?,1,?,?)").run(`relation-${index}`, actor.userId, `concept-${index}`, `category-${index}`, stamp, stamp);
  }
  for (let index = 1; index <= 50; index++) {
    sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(`task-${index}`, HOUSEHOLD_SCOPE, `Synthetic task ${index}`, date, 5000, `category-${((index - 1) % 7) + 1}`, `concept-${((index - 1) % 7) + 1}`, index === 1 ? 1 : 0, stamp, stamp);
  }
  sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES('budget',?,'2026-12','category-1',8000,'space','Synthetic concept 1','concept-1','task-1','base',?,?)").run(actor.userId, stamp, stamp);
  sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES('allocation',?,'task-1','budget',5000,?,?)").run(actor.userId, stamp, stamp);
}

const action = (actionId: string, kind: string, input: Record<string, unknown>): PlanAction => ({ actionId, kind, input });

test("prepara gastos ordinarios y distribuidos de 2, 1 y 7 líneas sin duplicar el débito", async () => {
  const f = fixture();
  try {
    const ordinary = await f.run([action("ordinary", "finance.transaction.create", { type: "expense", accountId: "account", categoryId: "category-1", conceptId: "concept-1", amountMinor: 1000, occurredOn: date, description: "Synthetic ordinary expense" })]);
    assert.equal(ordinary.payload.results.length, 1);
    const noTasks = await f.run([action("several-no-tasks", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 2000, occurredOn: date, description: "Synthetic two-line expense", distributions: [
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 1200 },
      { categoryId: "category-2", conceptId: "concept-2", amountMinor: 800 },
    ] })]);
    assert.equal(noTasks.payload.results.length, 1);
    const oneTask = await f.run([action("one-task", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 2000, occurredOn: date, description: "Synthetic task-linked expense", distributions: [
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 1250, taskId: "task-1" },
      { categoryId: "category-2", conceptId: "concept-2", amountMinor: 750 },
    ] })]);
    assert.equal(oneTask.payload.results.length, 1);
    const sevenLines = Array.from({ length: 7 }, (_, index) => ({
      categoryId: `category-${index + 1}`, conceptId: `concept-${index + 1}`, amountMinor: 1000,
      ...(index < 5 ? { taskId: `task-${index + 1}` } : {}),
    }));
    const sevenTaskMovement = await f.run([action("seven-lines", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 7000, occurredOn: date, description: "Synthetic seven-line expense", distributions: sevenLines })]);
    const txId = sevenTaskMovement.payload.results[0].entityId!;
    assert.equal(sevenTaskMovement.payload.changes.filter((change) => change.table === "finance_transactions" && change.after?.id === txId).length, 1);
    assert.equal(sevenTaskMovement.payload.changes.filter((change) => change.table === "finance_transaction_distributions" && change.after?.transaction_id === txId).length, 7);
    assert.equal(sevenTaskMovement.payload.changes.filter((change) => change.table === "audit_log" && change.after?.entity_id === txId && change.after?.action === "created").length, 1);
    assert.equal(sevenTaskMovement.payload.changes.filter((change) => change.table === "finance_transactions").length, 1, "one banking debit header is staged");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id=?").get(actor.userId)?.n, 0, "preparation does not write business rows");
  } finally { f.close(); }
});

test("una factura sintética conserva siete imputaciones repetidas y cinco tareas en una sola cabecera", async () => {
  const f = fixture();
  try {
    f.sqlite.prepare("UPDATE home_tasks SET estimated_expense_minor=1000000 WHERE id BETWEEN 'task-1' AND 'task-5'").run();
    f.sqlite.prepare("UPDATE finance_budgets SET assigned_minor=1000000 WHERE id='budget'").run();
    f.sqlite.prepare("UPDATE finance_task_budget_allocations SET amount_minor=500000 WHERE id='allocation'").run();
    const allocationIdsByTask = new Map<string, Array<{ allocationId: string; amountMinor: number }>>([
      ["task-1", [{ allocationId: "allocation", amountMinor: 500000 }]],
    ]);
    for (let index = 2; index <= 5; index++) {
      f.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES(?,?,?, ?,1000000,'space',?,?,?,'base',?,?)")
        .run(`budget-${index}`, actor.userId, "2026-12", `category-${index}`, `Synthetic concept ${index}`, `concept-${index}`, `task-${index}`, stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,500000,?,?)")
        .run(`allocation-${index}`, actor.userId, `task-${index}`, `budget-${index}`, stamp, stamp);
      allocationIdsByTask.set(`task-${index}`, [{ allocationId: `allocation-${index}`, amountMinor: 500000 }]);
    }
    for (let taskIndex = 1; taskIndex <= 5; taskIndex++) {
      const taskId = `task-${taskIndex}`;
      const allocations = allocationIdsByTask.get(taskId)!;
      for (let index = 1; index < 40; index++) {
        const budgetId = `budget-${taskIndex}-extra-${index}`;
        const allocationId = `allocation-${taskIndex}-extra-${index}`;
        f.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,source_task_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,2000,'space',?,?,?,'additional',?,?)")
          .run(budgetId, actor.userId, "2026-12", `category-${taskIndex}`, `Synthetic concept ${taskIndex}`, `concept-${taskIndex}`, taskId, stamp, stamp);
        f.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,1000,?,?)")
          .run(allocationId, actor.userId, taskId, budgetId, stamp, stamp);
        allocations.push({ allocationId, amountMinor: index === 1 ? 1100 : 1000 });
      }
    }
    for (let index = 0; index < 350; index++) {
      f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,created_at,updated_at) VALUES(?,?,'expense','account',1,?,'confirmed','Synthetic historical expense',?,?)")
        .run(`history-${index}`, actor.userId, date, stamp, stamp);
    }
    const lines = [
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 250000, taskId: "task-1" },
      { categoryId: "category-2", conceptId: "concept-2", amountMinor: 130000, taskId: "task-2" },
      { categoryId: "category-3", conceptId: "concept-3", amountMinor: 280000, taskId: "task-3" },
      { categoryId: "category-4", conceptId: "concept-4", amountMinor: 160000, taskId: "task-4" },
      { categoryId: "category-4", conceptId: "concept-4", amountMinor: 100000, taskId: "task-5" },
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 50000, detail: "Synthetic household item A" },
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 30000, detail: "Synthetic household item B" },
    ];
    const actions = [
      action("invoice", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 1000000, occurredOn: date, description: "Synthetic seven-line invoice", distributions: lines }),
      ...Array.from({ length: 5 }, (_, index) => action(`adjust-${index + 1}`, "finance.task_budget.adjust", {
        taskId: `task-${index + 1}`,
        adjustments: allocationIdsByTask.get(`task-${index + 1}`),
      })),
    ];
    const proposal = await f.engine.prepare(actions, "synthetic-seven-line-invoice");
    const repeated = await f.engine.prepare(actions, "synthetic-seven-line-invoice");
    assert.equal(repeated.proposalId, proposal.proposalId, "idempotent retry reuses the same proposal");
    assert.equal(proposal.payload.results.length, 6);
    const transactionId = proposal.payload.results[0].entityId!;
    const headers = proposal.payload.changes.filter((change) => change.table === "finance_transactions" && change.after?.id === transactionId);
    const allocations = proposal.payload.changes.filter((change) => change.table === "finance_transaction_distributions" && change.after?.transaction_id === transactionId);
    assert.equal(headers.length, 1, "one banking debit header is staged");
    assert.equal(allocations.length, 7, "all seven individual lines remain staged");
    assert.equal(allocations.reduce((sum, row) => sum + Number(row.after?.amount_minor), 0), 1000000);
    const orderedAllocations = [...allocations].sort((left, right) => Number(left.after?.position) - Number(right.after?.position));
    assert.deepEqual(orderedAllocations.slice(0, 5).map((row) => row.after?.task_id), ["task-1", "task-2", "task-3", "task-4", "task-5"]);
    assert.deepEqual(orderedAllocations.slice(5).map((row) => row.after?.task_id), [null, null]);
    const changedAllocations = proposal.payload.changes.filter((change) => change.table === "finance_task_budget_allocations");
    assert.equal(changedAllocations.length, 5, "each task's one changed allocation is represented once");
    assert.ok(changedAllocations.every((change) => change.after?.amount_minor === 1100));
    assert.equal(proposal.payload.changes.filter((change) => change.table === "finance_budgets").length, 0, "task allocation changes do not increase category budgets");
    const metricRow = f.sqlite.prepare("SELECT metrics FROM mcp_plan_audit WHERE proposal_id=? AND event='prepared'").get(proposal.proposalId) as { metrics: string } | undefined;
    assert.ok(metricRow, "successful prepare records query metrics");
    const metrics = JSON.parse(metricRow.metrics) as { domainQueries: number; elapsedMs: number };
    assert.ok(metrics.domainQueries > 0 && metrics.domainQueries <= 400);
    assert.ok(metrics.elapsedMs < 60000);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id=?").get(actor.userId)?.n, 350, "preparation leaves the synthetic history unchanged");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id=? AND description='Synthetic seven-line invoice'").get(actor.userId)?.n, 0, "preparation does not write the proposed invoice");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transaction_distributions WHERE owner_id=?").get(actor.userId)?.n, 0, "preparation does not write real distributions");
  } finally { f.close(); }
});

test("ajuste independiente conserva importes con 99, 100, 101 y cientos de gastos históricos", async () => {
  for (const count of [99, 100, 101, 350]) {
    const f = fixture();
    try {
      for (let index = 0; index < count; index++) {
        f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,created_at,updated_at) VALUES(?,?,'expense','account',1,?,'confirmed','Synthetic historical expense',?,?)")
          .run(`historical-${index}`, actor.userId, date, stamp, stamp);
      }
      const beforeBudget = Number(f.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='budget'").get()?.assigned_minor);
      const beforeAllocation = Number(f.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='allocation'").get()?.amount_minor);
      const result = await f.run([action("ratify", "finance.task_budget.adjust", { taskId: "task-1", adjustments: [{ allocationId: "allocation", amountMinor: beforeAllocation }] })]);
      assert.equal(result.payload.results.length, 1, `ratification passes with ${count} historical expenses`);
      assert.equal(f.sqlite.prepare("SELECT assigned_minor FROM finance_budgets WHERE id='budget'").get()?.assigned_minor, beforeBudget);
      assert.equal(f.sqlite.prepare("SELECT amount_minor FROM finance_task_budget_allocations WHERE id='allocation'").get()?.amount_minor, beforeAllocation);
      assert.ok(result.payload.changes.some((change) => change.table === "home_tasks" && change.id === "task-1" && change.after?.expense_adjustment_pending === 0));
      assert.equal(result.payload.changes.filter((change) => change.table === "finance_budgets").length, 0);
      assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id=?").get(actor.userId)?.n, count);
    } finally { f.close(); }
  }
});

test("gasto por tarea consulta distribuciones históricas sin listas de binds y excluye otros propietarios", async () => {
  const f = fixture();
  try {
    for (let index = 0; index < 120; index++) {
      const transactionId = `task-spend-${index}`;
      f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,task_id,recharge_tax_minor,created_at,updated_at) VALUES(?,?,'expense','account',500,?,'confirmed','Synthetic distributed spend',NULL,0,?,?)")
        .run(transactionId, actor.userId, date, stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?,?)")
        .run(`${transactionId}-task`, actor.userId, transactionId, "category-1", "concept-1", 250, "Synthetic task line", "task-1", stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?,?)")
        .run(`${transactionId}-other`, actor.userId, transactionId, "category-2", "concept-2", 250, "Synthetic other task line", "task-2", stamp, stamp);
    }
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,task_id,recharge_tax_minor,created_at,updated_at) VALUES('header-task',?,'expense','account',1000,?,'confirmed','Synthetic header task','task-1',20,?,?)")
      .run(actor.userId, date, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES('header-task-line',?,'header-task','category-2','concept-2',1000,'Synthetic different task',0,'task-2',?,?)")
      .run(actor.userId, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,task_id,recharge_tax_minor,created_at,updated_at) VALUES('direct-task',?,'expense','account',700,?,'confirmed','Synthetic direct task spend','task-1',25,?,?)")
      .run(actor.userId, date, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,task_id,recharge_tax_minor,created_at,updated_at) VALUES('future-task',?,'expense','account',300,'2027-01-05','confirmed','Synthetic future dated confirmed spend','task-1',0,?,?)")
      .run(actor.userId, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,task_id,recharge_tax_minor,created_at,updated_at) VALUES('void-task',?,'expense','account',900,?,'voided','Synthetic voided task spend','task-1',0,?,?)")
      .run(actor.userId, date, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,description,recharge_tax_minor,created_at,updated_at) VALUES('independent-category',?,'expense','account',900,?,'confirmed','category-1','concept-1','Synthetic same-classification independent spend',0,?,?)")
      .run(actor.userId, date, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,task_id,recharge_tax_minor,created_at,updated_at) VALUES('foreign-task','another-owner','expense','account',9000,?,'confirmed','Synthetic foreign-owner spend','task-1',0,?,?)")
      .run(date, stamp, stamp);
    const spend = await taskBudgetSpendByMonth(f.database, actor.userId, "task-1");
    assert.equal(spend.get("2026-12"), 120 * 250 + 20 + 700 + 25, "distribution principal and task-owned tax are counted once");
    assert.equal(spend.get("2027-01"), 300, "confirmed future-dated spend follows the UI's same task-spend rule");
    assert.equal(spend.size, 2, "voided, independent same-classification, and foreign-owner expenses are excluded");
    assert.deepEqual([...await taskBudgetSpendByMonth(f.database, actor.userId, "task-1")], [...spend], "repeated reads do not add or mutate spend");
  } finally { f.close(); }
});

test("la eliminación de una jerarquía de 121 tareas conserva la guarda financiera bajo el límite D1", async () => {
  const f = fixture();
  try {
    let parent: string | null = null;
    for (let index = 0; index < 121; index++) {
      const id = `deep-task-${index}`;
      f.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,parent_id,scheduled_date,done,archived,priority,effort,owner,description,start_date,due_date,created_at,updated_at,expense_adjustment_pending) VALUES(?,?,?,?,'',0,0,'P','media','', '', '', '',?, ?,0)")
        .run(id, HOUSEHOLD_SCOPE, `Deep synthetic task ${index}`, parent, stamp, stamp);
      parent = id;
    }
    await runWithDomainDatabase(f.database, () => homeAction(actor.userId, actor.fullName, { action: "deleteTask", id: "deep-task-0" }));
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM home_tasks WHERE id LIKE 'deep-task-%'").get()?.n, 0);
  } finally { f.close(); }
});

test("la edición de una distribución amplia elimina líneas mediante JSON y conserva un único débito", async () => {
  const f = fixture();
  try {
    const created = await runWithDomainDatabase(f.database, () => v2Action(actor.userId, {
      action: "finance.transaction.create", type: "expense", accountId: "account", amountMinor: 101,
      occurredOn: date, categoryId: "category-1", conceptId: "concept-1", description: "Synthetic wide distribution",
    })) as { id: string };
    for (let index = 0; index < 101; index++) {
      f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,1,'Synthetic historical line',?,?,?,?)")
        .run(`wide-line-${index}`, actor.userId, created.id, "category-1", "concept-1", index, index === 0 ? "task-1" : null, stamp, stamp);
    }
    const before = f.sqlite.prepare("SELECT amount_minor,account_id,occurred_on,distribution_revision,updated_at FROM finance_transactions WHERE id=?").get(created.id) as Record<string, unknown>;
    await runWithDomainDatabase(f.database, () => v2Action(actor.userId, {
      action: "finance.transaction.redistribute", id: created.id, expectedUpdatedAt: before.updated_at,
      expectedDistributionRevision: String(before.distribution_revision || ""), distributions: [],
    }));
    const after = f.sqlite.prepare("SELECT amount_minor,account_id,occurred_on FROM finance_transactions WHERE id=?").get(created.id) as Record<string, unknown>;
    assert.deepEqual({ ...after }, { amount_minor: 101, account_id: "account", occurred_on: date });
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE id=?").get(created.id)?.n, 1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transaction_distributions WHERE transaction_id=?").get(created.id)?.n, 0);
    assert.equal((await runWithDomainDatabase(f.database, () => v2StateFor(actor.userId))).finance.accounts.find((account) => account.id === "account")?.balanceMinor, 999899);
  } finally { f.close(); }
});

test("ajuste y gasto distribuido en una propuesta concilian el gasto de tarea una sola vez", async () => {
  const f = fixture();
  try {
    const result = await f.run([
      action("distributed", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 2000, occurredOn: date, description: "Synthetic combined expense", distributions: [
        { categoryId: "category-1", conceptId: "concept-1", amountMinor: 1000, taskId: "task-1" },
        { categoryId: "category-2", conceptId: "concept-2", amountMinor: 1000 },
      ] }),
      action("adjust", "finance.task_budget.adjust", { taskId: "task-1", adjustments: [{ allocationId: "allocation", amountMinor: 5000 }] }),
    ]);
    assert.equal(result.payload.results.length, 2);
    assert.equal(result.payload.changes.filter((change) => change.table === "finance_transactions").length, 1);
    assert.equal(result.payload.changes.filter((change) => change.table === "finance_transaction_distributions").length, 2);
    assert.equal(result.payload.changes.filter((change) => change.table === "finance_budgets").length, 0);
    assert.equal(result.payload.changes.filter((change) => change.table === "finance_task_budget_allocations").length, 0);
    assert.ok(result.payload.changes.some((change) => change.table === "home_tasks" && change.id === "task-1" && change.after?.expense_adjustment_pending === 0));
  } finally { f.close(); }
});

test("distribuciones inválidas devuelven una validación accionable y no publican staging ni movimiento", async () => {
  const f = fixture();
  try {
    await assert.rejects(() => f.run([action("incomplete", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 1000, occurredOn: date, description: "Synthetic invalid distribution", distributions: [
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 400 },
      { categoryId: "category-2", conceptId: "concept-2", amountMinor: 400 },
    ] })]), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "distribution_invalid");
      assert.match(String((error as Error).message), /centavos por distribuir/);
      return true;
    });
    await assert.rejects(() => f.run([action("duplicate", "finance.transaction.create", { type: "expense", accountId: "account", amountMinor: 1000, occurredOn: date, description: "Synthetic duplicate attribution", distributions: [
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 400, taskId: "task-1", detail: "same attribution" },
      { categoryId: "category-1", conceptId: "concept-1", amountMinor: 600, taskId: "task-1", detail: " SAME   ATTRIBUTION " },
    ] })]), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "distribution_invalid");
      assert.match(String((error as Error).message), /misma partida, concepto y atribución/);
      return true;
    });
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id=?").get(actor.userId)?.n, 0);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM mcp_proposals WHERE owner_id=?").get(actor.userId)?.n, 0);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM mcp_stage_leases WHERE owner_id=?").get(actor.userId)?.n, 0);
  } finally { f.close(); }
});

test("search_tasks pagina tareas con 120 gastos distribuidos sin superar el máximo D1", async () => {
  const f = fixture();
  try {
    for (let index = 51; index <= 105; index++) {
      f.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,scheduled_date,estimated_expense_minor,expense_category_id,expense_concept_id,expense_adjustment_pending,created_at,updated_at) VALUES(?,?,?,'2026-12-21',5000,'category-1','concept-1',0,?,?)")
        .run(`task-${index}`, HOUSEHOLD_SCOPE, `Synthetic task ${index}`, stamp, stamp);
    }
    for (let index = 0; index < 120; index++) {
      const transactionId = `search-distributed-${index}`;
      f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,created_at,updated_at) VALUES(?,?,'expense','account',1000,?,'confirmed','Synthetic search expense',?,?)")
        .run(transactionId, actor.userId, date, stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,0,?,?,?)")
        .run(`${transactionId}-one`, actor.userId, transactionId, "category-1", "concept-1", 250, "Synthetic task one", "task-1", stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,?,?,?)")
        .run(`${transactionId}-two`, actor.userId, transactionId, "category-2", "concept-2", 750, "Synthetic task two", "task-2", stamp, stamp);
    }
    const spendAggregationQueries: string[] = [];
    const observedDatabase = {
      prepare(sql: string) {
        if (sql.includes("SUM(amount_minor) spent_minor") && sql.includes("finance_transaction_distributions")) spendAggregationQueries.push(sql);
        return f.database.prepare(sql);
      },
    } as unknown as D1Database;
    const reads = createMcpReadService(observedDatabase, actor, () => new Date(stamp));
    const all: Array<{ id: string; taskFinancialSummary?: { executedMinor: number } }> = [];
    let cursor: string | undefined;
    do {
      const page = await reads.searchTasks({ limit: 50, status: "all", cursor }) as { items: Array<{ id: string; taskFinancialSummary?: { executedMinor: number } }>; page: { total: number; nextCursor: string | null } };
      assert.ok(page.items.length <= 50);
      assert.equal(page.page.total, 105);
      all.push(...page.items);
      cursor = page.page.nextCursor || undefined;
    } while (cursor);
    assert.equal(all.length, 105);
    assert.equal(new Set(all.map((item) => item.id)).size, 105);
    assert.equal(all.find((item) => item.id === "task-1")?.taskFinancialSummary?.executedMinor, 120 * 250);
    assert.equal(spendAggregationQueries.length, 3, "one grouped spend query runs per bounded task page, not per historical expense");
    assert.ok(spendAggregationQueries.every((sql) => sql.includes("json_each(?)") && sql.includes("GROUP BY task_id")));
  } finally { f.close(); }
});
