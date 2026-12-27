import { seedFinanceSpace } from "./helpers/finance-space.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createMcpReadService, McpReadError, type McpReadDatabase, type ReadPreparedStatement } from "../lib/mcp/read-service.ts";
import { domainFixture, planAction as a, localReference as ref } from "./helpers/domain.ts";
import { dateInTimeZone } from "../lib/finance-math.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { defaultTaskOrganizationConfig } from "../lib/task-organization.ts";
import { deriveTaskFinancialSummary } from "../lib/task-financial-planning.ts";

class RecordingStatement implements ReadPreparedStatement {
  values: unknown[] = [];
  readonly sql: string;
  constructor(sql: string) { this.sql = sql; }
  bind(...values: unknown[]) { this.values = values; return this; }
  async first<T>() { return (/COUNT\(/i.test(this.sql) ? { total: 0 } : null) as T | null; }
  async all<T>() { return { results: [] as T[] }; }
}

test("toda consulta del servicio MCP es SELECT y conserva el owner en consultas privadas", async () => {
  const statements: RecordingStatement[] = [];
  const database: McpReadDatabase = {
    prepare(sql) { const statement = new RecordingStatement(sql); statements.push(statement); return statement; },
  };
  const service = createMcpReadService(database, { userId: "owner-id", email: "owner@example.com", fullName: null });
  await service.searchTasks({ status: "all" });
  await assert.rejects(() => service.getTask({ task_id: "missing" }), (error) => error instanceof McpReadError && error.code === "not_found");
  await service.listAccounts({});
  await service.getBudget({ month: "2026-11" });
  await service.listObligations({});
  await service.listGoals({});
  await service.searchAll({ query: "casa" });
  assert.ok(statements.length > 10);
  assert.ok(statements.every((statement) => /^\s*SELECT\b/i.test(statement.sql) || /^\s*PRAGMA table_info\([a-z_]+\)$/i.test(statement.sql)));
  const privateQueries = statements.filter((statement) => /^\s*SELECT\b/i.test(statement.sql) && /finance_|calendar_events|audit_log/.test(statement.sql));
  assert.ok(privateQueries.length > 0);
  assert.ok(privateQueries.every((statement) => statement.values.includes("owner-id")));
});

test("rechaza cursores manipulados antes de consultar", async () => {
  const database: McpReadDatabase = { prepare() { throw new Error("No debe consultar"); } };
  const service = createMcpReadService(database, { userId: "owner-id", email: "owner@example.com", fullName: null });
  await assert.rejects(() => service.listAccounts({ cursor: "***" }), (error) => error instanceof McpReadError && error.code === "invalid_input");
});

test("calcula el presupuesto con el mismo líquido y colchón que Finanzas", async () => {
  const database: McpReadDatabase = {
    prepare(sql) {
      const statement = new RecordingStatement(sql);
      statement.first = async <T>() => {
        if (/finance_settings/.test(sql)) return { safety_buffer_minor: 5000 } as T;
        return (/COUNT\(/i.test(sql) ? { total: 0 } : null) as T | null;
      };
      statement.all = async <T>() => {
        if (/finance_categories/.test(sql)) return { results: [{ id: "cat-1", name: "Casa", color: "#fff" }] as T[] };
        if (/finance_budgets/.test(sql)) return { results: [{ id: "budget-1", category_id: "cat-1", assigned_minor: 50000, concept: "Base", allocation_type: "base" }] as T[] };
        if (/finance_accounts/.test(sql)) return { results: [{ id: "cash-1", type: "bank", opening_balance_minor: 100000, opening_balance_date: "2026-01-01", archived: 0 }] as T[] };
        if (/finance_transactions/.test(sql)) return { results: [{ type: "expense", account_id: "cash-1", destination_account_id: null, amount_minor: 10000, fee_minor: 0, fee_category_id: null, category_id: "cat-1", occurred_on: "2026-11-10", status: "confirmed", obligation_occurrence_id: null, goal_id: null, goal_reservation_consumed_minor: 0 }] as T[] };
        return { results: [] as T[] };
      };
      return statement;
    },
  };
  const service = createMcpReadService(database, { userId: "owner-id", email: "owner@example.com", fullName: null });
  const result = await service.getBudget({ month: "2026-11" }) as { summary: Record<string, number>; comparison: { previousMonth: { available: boolean; reason: string | null; actualExpenses: { available: boolean; percent: number | null; reason: string | null } }; sameDayPreviousMonth: { available: boolean; reason: string | null } } };
  assert.deepEqual(result.summary, {
    liquidMinor: 90000,
    safetyBufferMinor: 5000,
    budgetRemainingMinor: 40000,
    obligationReservedMinor: 0,
    goalReservedMinor: 0,
    coveredByBudgetMinor: 0,
    obligationCoverageMinor: 0,
    obligationUncoveredMinor: 0,
    obligationCoverageUnknownMinor: 0,
    committedMinor: 45000,
    uncommittedMinor: 45000,
    incomeExpectedMinor: 0,
    incomeReceivedMinor: 0,
    incomeRemainingMinor: 0,
    otherIncomeMinor: 0,
    otherExpenseMinor: 0,
    budgetExpenseActualMinor: 10000,
    forecastIncomeReceivedMinor: 0,
    expenseBudgetedMinor: 50000,
    expenseActualMinor: 10000,
    taskForecastUnbudgetedMinor: 0,
    taskForecastCount: 0,
  });
  assert.equal(result.comparison.previousMonth.available,false);
  assert.equal(result.comparison.previousMonth.reason,"sin base comparable");
  assert.equal(result.comparison.previousMonth.actualExpenses.percent,null);
  assert.equal(result.comparison.previousMonth.actualExpenses.reason,"sin base comparable");
  assert.equal(result.comparison.sameDayPreviousMonth.available,false);
  assert.equal(result.comparison.sameDayPreviousMonth.reason,"sin base comparable");
});

test("presupuesto, asignaciones e informe MCP respetan el espacio y la cuenta seleccionados", async () => {
  const f = domainFixture();
  try {
    const ownerId = "synthetic-owner";
    const spaceA = seedFinanceSpace(f.sqlite, ownerId, ["space-account-a"]);
    const spaceB = "synthetic-finance-space-b";
    const stamp = "2026-12-01T12:00:00.000Z";
    f.sqlite.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)").run(spaceB, ownerId, "Synthetic second space", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)").run("space-assignment-b", ownerId, spaceB, "space-account-b", stamp);
    for (const [id, spaceId, opening, categoryId, assigned] of [
      ["space-account-a", spaceA, 10_000, "space-category-a", 5_000],
      ["space-account-b", spaceB, 100_000, "space-category-b", 20_000],
    ] as const) {
      f.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES(?,?,?,'bank','DOP',?,'2026-01-01',0,?,?,'Synthetic bank')").run(id, ownerId, `Synthetic ${id}`, opening, stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,?,'expense','#2463eb',?,?)").run(categoryId, ownerId, categoryId, stamp, stamp);
      f.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'base',?,?)").run(`budget-${id}`, ownerId, "2026-12", categoryId, assigned, spaceId, `Synthetic ${id}`, stamp, stamp);
    }
    for (const [id, accountId, categoryId, amount] of [["space-expense-a", "space-account-a", "space-category-a", 1_000], ["space-expense-b", "space-account-b", "space-category-b", 4_000]] as const) {
      f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,payment_method,counterparty_bank,created_at,updated_at) VALUES(?,?,'expense',?,?, '2026-12-10','confirmed',?,?,'standard','',?,?)").run(id, ownerId, accountId, amount, categoryId, `Synthetic ${id}`, stamp, stamp);
    }
    const reads = createMcpReadService(f.database, { userId: ownerId, email: "owner@example.test", fullName: "Synthetic owner" }, () => new Date("2026-12-21T12:00:00.000Z"));
    const budget = await reads.getBudget({ month: "2026-12", finance_space_id: spaceA }) as { financeSpaceId: string; summary: Record<string, number>; items: Array<{ categoryId: string }> };
    assert.equal(budget.financeSpaceId, spaceA);
    assert.equal(budget.summary.liquidMinor, 9_000);
    assert.equal(budget.summary.expenseBudgetedMinor, 5_000);
    assert.equal(budget.summary.expenseActualMinor, 1_000);
    assert.deepEqual(budget.items.map((row) => row.categoryId), ["space-category-a"]);
    const allocations = await reads.listBudgetAllocations({ month: "2026-12", finance_space_id: spaceA }) as { items: Array<{ id: string }> };
    assert.deepEqual(allocations.items.map((row) => row.id), ["budget-space-account-a"]);
    const report = await reads.getFinanceReport({ group_by: "category", finance_space_id: spaceA, account_id: "space-account-a", date_from: "2026-12-01", date_to: "2026-12-31" }) as { summary: { transactionCount: number; grossMinor: number } };
    assert.deepEqual(report.summary, { transactionCount: 1, grossMinor: 1_000, rechargeTaxMinor: 0, feesMinor: 0, netCashImpactMinor: -1_000 });
    const projection = await reads.getFinancialDayProjection({ date: "2026-12-21", finance_space_id: spaceA }) as { financeSpaceId: string; metrics?: { liquidConfirmedMinor: number } };
    assert.equal(projection.financeSpaceId, spaceA);
    assert.equal(projection.metrics?.liquidConfirmedMinor, 9_000);
    await assert.rejects(() => reads.getBudget({ month: "2026-12", finance_space_id: "foreign-space" }), (error) => error instanceof McpReadError && error.code === "not_found");
    await assert.rejects(() => reads.getFinanceReport({ account_id: "foreign-account" }), (error) => error instanceof McpReadError && error.code === "not_found");
  } finally { f.close(); }
});

test("el presupuesto y la proyección atribuyen las distribuciones al mismo concepto y categoría", async () => {
  const f = domainFixture();
  try {
    const ownerId = "synthetic-owner";
    const stamp = "2026-12-01T12:00:00.000Z";
    for (const [id, name] of [["synthetic-header-category", "Synthetic header category"], ["synthetic-line-category", "Synthetic line category"]] as const) {
      f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,?,'expense','#2463eb',?,?)")
        .run(id, ownerId, name, stamp, stamp);
    }
    f.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,currency,opening_balance_minor,opening_balance_date,archived,created_at,updated_at,bank_name) VALUES(?,?,?,'bank','DOP',1000000,'2026-01-01',0,?,?,'Synthetic bank')")
      .run("synthetic-distribution-account", ownerId, "Synthetic distribution account", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,'Synthetic line concept','synthetic line concept',1,?,?)")
      .run("synthetic-line-concept", ownerId, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,payment_method,counterparty_bank,created_at,updated_at) VALUES(?,?,'expense',?,231500,'2026-12-10','confirmed',?,'Synthetic distributed expense','standard','',?,?)")
      .run("synthetic-distribution-transaction", ownerId, "synthetic-distribution-account", "synthetic-header-category", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,created_at,updated_at) VALUES(?,?,?,?,?,231500,'Synthetic line',0,?,?)")
      .run("synthetic-distribution-line", ownerId, "synthetic-distribution-transaction", "synthetic-line-category", "synthetic-line-concept", stamp, stamp);

    const reads = createMcpReadService(f.database, { userId: ownerId, email: "owner@example.test", fullName: "Synthetic owner" }, () => new Date("2026-12-21T12:00:00.000Z"));
    const budget = await reads.getBudget({ month: "2026-12" }) as { items: Array<{ categoryId: string; spentMinor: number }> };
    const projection = await reads.getFinancialDayProjection({ date: "2026-12-21" }) as { commitments: { categories: { items: Array<{ categoryId: string; spentMinor: number }> } } };
    const budgetLine = budget.items.find((row) => row.categoryId === "synthetic-line-category");
    const projectionLine = projection.commitments.categories.items.find((row) => row.categoryId === "synthetic-line-category");
    const budgetHeader = budget.items.find((row) => row.categoryId === "synthetic-header-category");
    const projectionHeader = projection.commitments.categories.items.find((row) => row.categoryId === "synthetic-header-category");
    assert.equal(budgetLine?.spentMinor, 231_500);
    assert.equal(projectionLine?.spentMinor, 231_500);
    assert.equal(budgetHeader?.spentMinor ?? 0, 0);
    assert.equal(projectionHeader?.spentMinor ?? 0, 0);
  } finally { f.close(); }
});

test("la proyección conserva su estado sin historial cuando la tabla de distribuciones aún no existe", async () => {
  const f = domainFixture();
  try {
    f.sqlite.exec("DROP TABLE finance_transaction_distributions");
    const reads = createMcpReadService(f.database, { userId: "synthetic-owner", email: "owner@example.test", fullName: "Synthetic owner" }, () => new Date("2026-12-21T12:00:00.000Z"));
    const projection = await reads.getFinancialDayProjection({ date: "2026-12-21" }) as { status: string; reason?: string };
    assert.equal(projection.status, "insufficient_history");
    assert.match(projection.reason || "", /No hay cuentas líquidas/);
  } finally { f.close(); }
});

test("get_task devuelve ancestros, herencia de área/proyecto, estados y discrepancias estructuradas",async()=>{
 const f=domainFixture();try{
  const made=await f.run([a("area","area.create",{name:"Synthetic read area"}),a("project","project.create",{name:"Synthetic read project",areaId:ref("area")}),a("parent","task.create",{title:"Synthetic read parent",areaId:ref("area"),projectId:ref("project"),startDate:"2026-11-20",scheduledDate:"2026-11-22",dueDate:"2026-11-24"}),a("child","task.create",{title:"Synthetic read child",parentId:ref("parent"),startDate:"2026-11-21",scheduledDate:"2026-11-22",dueDate:"2026-11-24"}),a("grandchild","task.create",{title:"Synthetic read grandchild",parentId:ref("child")})]);
  const [,,parent,child,grandchild]=made.receipt.results.map(r=>r.entityId!);await f.run([a("done","task.complete",{id:grandchild,done:true,keepParentPending:true})]);
  f.sqlite.prepare("UPDATE home_tasks SET due_date=? WHERE id=?").run("2026-11-26",child);
  const reads=createMcpReadService(f.database,{userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"});
  const result=await reads.getTask({task_id:child,limit:10}) as {task:Record<string,unknown>;relationships:{ancestors:Array<Record<string,unknown>>;descendants:Array<Record<string,unknown>>};ownerFinancialSummary:Record<string,unknown>};
  assert.equal(result.relationships.ancestors.length,1);assert.equal(result.relationships.ancestors[0].id,parent);assert.equal(result.task.effectiveAreaId,made.receipt.results[0].entityId);assert.equal(result.task.effectiveProjectId,made.receipt.results[1].entityId);assert.equal(result.task.done,false);assert.equal(result.relationships.descendants[0].id,grandchild);assert.equal(result.relationships.descendants[0].done,true);assert.equal(result.relationships.descendants[0].depth,1);
  const discrepancies=result.task.dateDiscrepancies as Array<{key:string;violationDays:number;parentId:string;childId:string}>;assert.ok(discrepancies.some(item=>item.key==="child-deadline-after-parent-deadline"&&item.violationDays===2&&item.parentId===parent&&item.childId===child));
 }finally{f.close();}
});

test("get_task y search_tasks exponen cobertura de tarea desde la misma distribución financiera", async () => {
  const f = domainFixture();
  try {
    const spaceId = seedFinanceSpace(f.sqlite, "synthetic-owner");
    const categoryId = "synthetic-task-finance-category";
    const conceptId = "synthetic-task-finance-concept";
    const taskId = "synthetic-task-finance-covered";
    const budgetId = "synthetic-task-finance-linked-budget";
    const otherBudgetId = "synthetic-task-finance-independent-budget";
    const stamp = "2026-12-01T12:00:00.000Z";
    f.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,color,created_at,updated_at) VALUES(?,?,'Synthetic task category','expense','#2463eb',?,?)").run(categoryId, "synthetic-owner", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_concepts(id,owner_id,concept,normalized,active,created_at,updated_at) VALUES(?,?,'Synthetic task concept','synthetic task concept',1,?,?)").run(conceptId, "synthetic-owner", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_concept_categories(id,owner_id,concept_id,category_id,active,created_at,updated_at) VALUES(?,?,?, ?,1,?,?)").run("synthetic-task-finance-relation", "synthetic-owner", conceptId, categoryId, stamp, stamp);
    f.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,priority,effort,scheduled_date,updated_at,estimated_expense_minor,expense_category_id,expense_concept_id,finance_space_id) VALUES(?,?,'Synthetic covered task','P+','media','2026-12-15',?,700000,?,?,?)").run(taskId, HOUSEHOLD_SCOPE, stamp, categoryId, conceptId, spaceId);
    f.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(budgetId, "synthetic-owner", "2026-12", categoryId, 900_000, spaceId, "Linked task budget", conceptId, "additional", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,space_id,concept,concept_id,allocation_type,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(otherBudgetId, "synthetic-owner", "2026-12", categoryId, 2_000_000, spaceId, "Independent same concept", conceptId, "additional", stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_task_budget_allocations(id,owner_id,task_id,budget_id,amount_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)")
      .run("synthetic-task-finance-link", "synthetic-owner", taskId, budgetId, 700_000, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,detail,description,payment_method,counterparty_bank,task_id,created_at,updated_at) VALUES(?,?,'expense','synthetic-account',200000,'2026-12-10','confirmed',?,?, 'Synthetic distribution','Synthetic distributed expense','standard','',NULL,?,?)")
      .run("synthetic-task-finance-distributed-expense", "synthetic-owner", categoryId, conceptId, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transaction_distributions(id,owner_id,transaction_id,category_id,concept_id,amount_minor,detail,position,task_id,created_at,updated_at) VALUES(?,?,?,?,?,200000,'Synthetic assigned line',0,?,?,?)")
      .run("synthetic-task-finance-distribution-line", "synthetic-owner", "synthetic-task-finance-distributed-expense", categoryId, conceptId, taskId, stamp, stamp);
    f.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,concept_id,detail,description,payment_method,counterparty_bank,task_id,voided_at,created_at,updated_at) VALUES(?,?,'expense','synthetic-account',80000,'2026-12-11','voided',?,?, 'Voided line','Synthetic voided expense','standard','',?,'2026-12-11T13:00:00.000Z',?,?)")
      .run("synthetic-task-finance-voided-expense", "synthetic-owner", categoryId, conceptId, taskId, stamp, stamp);

    const reads = createMcpReadService(f.database, { userId: "synthetic-owner", email: "owner@example.test", fullName: "Synthetic owner" });
    const detail = await reads.getTask({ task_id: taskId }) as { task: { taskFinancialSummary: Record<string, unknown> } };
    const search = await reads.searchTasks({ query: "Synthetic covered task", status: "all", limit: 10 }) as { items: Array<{ id: string; taskFinancialSummary: Record<string, unknown> }> };
    const summary = detail.task.taskFinancialSummary;
    assert.equal(summary.availability, "available");
    assert.equal(summary.estimateMinor, 700_000);
    assert.equal(summary.assignedEligibleMinor, 700_000, "the independent same-concept budget is not attributed to the task");
    assert.equal(summary.executedMinor, 200_000, "only the confirmed distributed line is attributed; the voided transaction is ignored");
    assert.equal(summary.budgetRemainderMinor, 500_000);
    assert.equal(summary.effectiveCoveredMinor, 500_000);
    assert.equal(summary.uncoveredEstimateMinor, 0);
    assert.equal(summary.uncoveredExecutedMinor, 0);
    assert.equal(summary.period, "2026-12");
    assert.equal((summary.classification as Record<string, unknown>).categoryName, "Synthetic task category");
    assert.equal((summary.classification as Record<string, unknown>).conceptName, "Synthetic task concept");
    assert.equal((summary.classification as Record<string, unknown>).financeSpaceId, spaceId);
    assert.equal(search.items[0]?.taskFinancialSummary.estimateMinor, 700_000);
    assert.equal(search.items[0]?.taskFinancialSummary.executedMinor, 200_000);

    f.sqlite.prepare("UPDATE finance_task_budget_allocations SET amount_minor=100000 WHERE id='synthetic-task-finance-link'").run();
    const undercovered = (await reads.getTask({ task_id: taskId }) as { task: { taskFinancialSummary: { uncoveredExecutedMinor: number; deviationMinor: number; review: { status: string; reason: string | null }; classification: Record<string, unknown>; [key: string]: unknown } } }).task.taskFinancialSummary;
    assert.equal(undercovered.uncoveredExecutedMinor, 100_000, "actual uncovered spend is distinct from estimate variance");
    assert.equal(undercovered.deviationMinor, -500_000);
    assert.equal(undercovered.review.status, "pending");
    const uiSummary = deriveTaskFinancialSummary({
      task: { id: taskId, scheduledDate: "2026-12-15", estimatedExpenseMinor: 700_000, expenseCategoryId: categoryId, expenseConceptId: conceptId, financeSpaceId: spaceId, expenseAdjustmentPending: false },
      allocations: [{ id: "synthetic-task-finance-link", taskId, budgetId, amountMinor: 100_000, month: "2026-12", categoryId, conceptId, allocationType: "additional", spaceId }],
      taskSpendMinor: 200_000, taskSpendByMonth: { [`${taskId}|2026-12`]: 200_000 },
    });
    const mcpCore = { ...undercovered, classification: { categoryId, conceptId, financeSpaceId: spaceId } };
    assert.deepEqual(mcpCore, uiSummary, "MCP and UI call the same summary rules and return identical financial fields");
  } finally {
    f.close();
  }
});

test("MCP usa preferencias personales por propietario, ordena antes de paginar y hereda favoritos por jerarquía", async () => {
  const f = domainFixture();
  try {
    const stamp = "2026-12-20T12:00:00.000Z";
    for (const [id, name] of [["favorite-area", "Synthetic favorite area"], ["other-area", "Synthetic other area"]]) {
      f.sqlite.prepare("INSERT INTO home_areas(id,scope_id,name,color,order_index,created_at,updated_at) VALUES(?,?,?,'#2463eb',0,?,?)").run(id, HOUSEHOLD_SCOPE, name, stamp, stamp);
    }
    const addTask = (id: string, title: string, priority: string, order: number, areaId: string, parentId: string | null = null) => {
      f.sqlite.prepare("INSERT INTO home_tasks(id,user_id,parent_id,title,priority,effort,area_id,start_date,scheduled_date,due_date,updated_at,order_index) VALUES(?,?,?,?,?,'media',?,'2026-12-20','2026-12-20','2026-12-31',?,?)").run(id, HOUSEHOLD_SCOPE, parentId, title, priority, areaId, stamp, order);
    };
    addTask("org-root-low", "Synthetic low root", "P", 0, "favorite-area");
    addTask("org-root-high", "Synthetic high root", "P+++", 10, "favorite-area");
    addTask("org-child-low", "Synthetic low child", "P", 0, "favorite-area", "org-root-high");
    addTask("org-child-high", "Synthetic high child", "P+++", 10, "favorite-area", "org-root-high");
    addTask("org-other", "Synthetic nonfavorite", "P+++", 20, "other-area");

    const ownerConfig = defaultTaskOrganizationConfig();
    ownerConfig.activeMode = "strict";
    ownerConfig.favorites.areaIds = ["favorite-area"];
    ownerConfig.profiles.strict[0].layers = [
      { id: "priority", field: "priority", active: true, direction: "asc", unknown: "last" },
      { id: "manual", field: "manual_order", active: true, direction: "asc", unknown: "last" },
    ];
    const otherConfig = defaultTaskOrganizationConfig();
    otherConfig.favorites.areaIds = ["other-area"];
    f.sqlite.prepare("INSERT INTO home_user_preferences(user_id,task_organization_json,updated_at) VALUES(?,?,?)").run("synthetic-owner", JSON.stringify(ownerConfig), stamp);
    f.sqlite.prepare("INSERT INTO home_user_preferences(user_id,task_organization_json,updated_at) VALUES(?,?,?)").run("other-owner", JSON.stringify(otherConfig), stamp);

    const reads = createMcpReadService(f.database, { userId: "synthetic-owner", email: "owner@example.test", fullName: "Synthetic owner" });
    const first = await reads.searchTasks({ status: "all", limit: 1 }) as { items: Array<{ id: string; organization: { rank: number } }>; page: { nextCursor: string | null; total: number } };
    assert.equal(first.items[0]?.id, "org-root-high");
    assert.equal(first.items[0]?.organization.rank, 1);
    assert.equal(first.page.total, 5);
    const second = await reads.searchTasks({ status: "all", limit: 1, cursor: first.page.nextCursor || undefined }) as { items: Array<{ id: string; organization: { rank: number } }> };
    assert.equal(second.items[0]?.id, "org-child-high");
    assert.equal(second.items[0]?.organization.rank, 2);
    const favorites = await reads.searchTasks({ status: "all", favorites_only: true, limit: 20 }) as { items: Array<{ id: string }> };
    assert.deepEqual(new Set(favorites.items.map((item) => item.id)), new Set(["org-root-high", "org-child-high", "org-child-low", "org-root-low"]));
    const detail = await reads.getTask({ task_id: "org-root-high" }) as { task: { organization: { metrics: { directChildCount: number; descendantCount: number } } }; relationships: { children: Array<{ id: string }> } };
    assert.equal(detail.task.organization.metrics.directChildCount, 2);
    assert.equal(detail.task.organization.metrics.descendantCount, 2);
    assert.deepEqual(detail.relationships.children.map((item) => item.id), ["org-child-high", "org-child-low"]);
    const children = await reads.listTaskRelations({ task_id: "org-root-high", relation: "children" }) as { items: Array<{ id: string }> };
    assert.deepEqual(children.items.map((item) => item.id), ["org-child-high", "org-child-low"]);

    const ownerSettings = await reads.getConfiguration({ section: "home" }) as { home: { taskOrganization: { favorites: { areaIds: string[] } } } };
    assert.deepEqual(ownerSettings.home.taskOrganization.favorites.areaIds, ["favorite-area"]);
    const otherReads = createMcpReadService(f.database, { userId: "other-owner", email: "other@example.test", fullName: "Other synthetic owner" });
    const otherSettings = await otherReads.getConfiguration({ section: "home" }) as { home: { taskOrganization: { favorites: { areaIds: string[] } } } };
    assert.deepEqual(otherSettings.home.taskOrganization.favorites.areaIds, ["other-area"]);
  } finally {
    f.close();
  }
});

test("agenda separa cuadrícula pendiente del historial y conserva pagos, ACH y auditoría por dominio",async()=>{
 const f=domainFixture();try{
  const spaceId=seedFinanceSpace(f.sqlite,"synthetic-owner");
  const date=dateInTimeZone(new Date(),"America/Santo_Domingo"),made=await f.run([a("pending","task.create",{title:"Synthetic agenda pending",scheduledDate:date,dueDate:date}),a("completed","task.create",{title:"Synthetic agenda completed",scheduledDate:date}),a("event","event.create",{title:"Synthetic agenda event",startDate:date,allDay:true}),a("account","finance.account.create",{spaceId,name:"Synthetic agenda account",type:"bank",bankName:"Synthetic origin bank",openingBalanceMinor:50000,openingBalanceDate:date}),a("destination","finance.account.create",{spaceId,name:"Synthetic agenda destination",type:"bank",bankName:"Synthetic destination bank",openingBalanceMinor:0,openingBalanceDate:date}),a("category","finance.category.create",{name:"Synthetic agenda category",kind:"expense"}),a("concept","finance.concept.create",{concept:"Synthetic agenda payment",categoryIds:[ref("category")]}),a("settings","finance.settings.update",{timezone:"America/Santo_Domingo",safetyBufferMinor:0,transferSameBankRateBps:0,transferAchRateBps:5,transferLbtrSurchargeMinor:100,transferBankFees:{}}),a("obligation","finance.obligation.create",{title:"Synthetic agenda obligation",kind:"expense",expectedAmountMinor:2000,accountId:ref("account"),spaceId,categoryId:ref("category"),frequency:"monthly",nextDueDate:date})]);
  const ids=Object.fromEntries(made.receipt.results.map(r=>[r.actionId,r.entityId!]));
  await f.run([a("complete","task.complete",{id:ids.completed,done:true}),a("cancel","event.cancel",{id:ids.event}),a("pay","finance.obligation.pay",{occurrenceId:String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(ids.obligation)?.id),accountId:ids.account,conceptId:ids.concept,amountMinor:2000,occurredOn:date}),a("transfer","finance.transaction.create",{type:"transfer",accountId:ids.account,destinationAccountId:ids.destination,amountMinor:12345,occurredOn:date,description:"Synthetic ACH read",transferMode:"ach"})]);
  const nextUtcDay=new Date(`${date}T12:00:00.000Z`);nextUtcDay.setUTCDate(nextUtcDay.getUTCDate()+1);const rolloverStamp=`${nextUtcDay.toISOString().slice(0,10)}T00:30:00.000Z`;f.sqlite.prepare("UPDATE home_tasks SET created_at=?,completed_at=?,updated_at=? WHERE id=?").run(rolloverStamp,rolloverStamp,rolloverStamp,ids.completed);
  const reads=createMcpReadService(f.database,{userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"});
  const agenda=await reads.getAgenda({date_from:date,date_to:date,include_history:true,limit:50}) as {pendingItems:Array<{type:string;id:string;status:string}>;historyItems:Array<{type:string;id:string;date:string;activity:string;transaction?:{transferMode:string;feeMinor:number;totalDebitMinor:number;destinationBankName:string|null}}>;items:{obligations:Array<{status:string;paymentMode:string}>}};
  assert.ok(agenda.pendingItems.some(item=>item.type==="task"&&item.id===ids.pending&&item.status==="pending"));assert.ok(!agenda.pendingItems.some(item=>item.id===ids.completed));assert.ok(agenda.pendingItems.some(item=>item.type==="obligation"&&item.status==="paid")===false);
  assert.ok(agenda.historyItems.some(item=>item.type==="task"&&item.id===ids.completed&&item.activity==="completed"&&item.date===date));assert.ok(agenda.historyItems.some(item=>item.type==="event"&&item.id===ids.event&&item.activity==="cancelled"));assert.ok(agenda.historyItems.some(item=>item.type==="obligation"&&item.id===String(f.sqlite.prepare("SELECT id FROM finance_obligation_occurrences WHERE obligation_id=?").get(ids.obligation)?.id)&&item.activity==="paid"));
  const obligations=await reads.listObligations({kind:"expense",status:"all",month:date.slice(0,7),payment_mode:"fixed",limit:50}) as {items:Array<{id:string;status:string;totalPaidMinor:number;paymentHistory:Array<{amountMinor:number}>}>};assert.equal(obligations.items[0].id,ids.obligation);assert.equal(obligations.items[0].totalPaidMinor,2000);assert.equal(obligations.items[0].paymentHistory[0].amountMinor,2000);
  const transfer=await reads.searchTransactions({query:"Synthetic ACH read",limit:10}) as {items:Array<{transferMode:string;feeMinor:number;totalDebitMinor:number;destinationBankName:string}>};assert.equal(transfer.items[0].transferMode,"ach");assert.equal(transfer.items[0].feeMinor,6);assert.equal(transfer.items[0].totalDebitMinor,12351);assert.equal(transfer.items[0].destinationBankName,"Synthetic destination bank");
  f.sqlite.prepare("INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES(?,?,'task',?,'updated','{}',?)").run("synthetic-home-audit","synthetic-owner",ids.pending,date+"T12:00:00.000Z");
  const homeAudit=await reads.listAuditLog({domain:"home",limit:50}) as {items:Array<{entityType:string}>};const financeAudit=await reads.listAuditLog({domain:"finance",limit:50}) as {items:Array<{entityType:string}>};assert.ok(homeAudit.items.some(item=>item.entityType==="task"));assert.ok(!homeAudit.items.some(item=>item.entityType==="transaction"));assert.ok(financeAudit.items.some(item=>item.entityType==="transaction"||item.entityType==="obligation"));assert.ok(!financeAudit.items.some(item=>item.entityType==="task"));
 }finally{f.close();}
});

test("la proyección diaria admite un esquema anterior a las porciones de tareas", async () => {
  const fixture = domainFixture();
  try {
    fixture.sqlite.exec("DROP TABLE finance_task_budget_allocations");
    const reads = createMcpReadService(fixture.database, { userId: "synthetic-owner", email: "owner@example.test", fullName: null });
    const projection = await reads.getFinancialDayProjection({ date: "2026-11-15" }) as { methodology: string };
    assert.equal(projection.methodology, "financial-day-v1");
  } finally {
    fixture.close();
  }
});
