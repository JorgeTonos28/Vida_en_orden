import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { testDatabase } from "./helpers/d1.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { isShoppingSchemaReady } from "../lib/shopping-schema.ts";
import { BUSINESS_TABLES } from "../lib/mcp/plans/tables.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { canonicalize } from "../lib/mcp/plans/canonical.ts";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
import { inspectMcpSchema, installMcpSchema } from "../lib/mcp/schema/installer.ts";
import { handleMcpSchemaInstallerRequest } from "../lib/mcp/schema/installer-http.ts";
import { MCP_BUSINESS_WRITES_ENABLED, MCP_PRODUCTION_EXECUTION_ENABLED, MCP_PRODUCTION_EXECUTION_RELEASE_ID } from "../lib/mcp/future-contracts.ts";

const actor = { userId: "synthetic-owner", email: "owner@example.test", fullName: "Synthetic owner" };
const identity = { "oai-authenticated-user-id": actor.userId, "oai-authenticated-user-email": actor.email };
const origin = "https://site.example.test";
const fixtureRoot = new URL("./fixtures/sites-phase2-migrations/", import.meta.url);

function sitePhase2Database(transform?: (file: string, sql: string) => string, options: { includeShoppingMigration?: boolean } = {}) {
  const fixture = testDatabase(7, transform);
  for (const file of readdirSync(fixtureRoot).sort()) fixture.sqlite.exec(readFileSync(new URL(file, fixtureRoot), "utf8"));
  if (options.includeShoppingMigration !== false) fixture.sqlite.exec(readFileSync(new URL("../drizzle/0019_bizarre_sister_grimm.sql", import.meta.url), "utf8"));
  const createdAt = "2026-11-24T12:00:00.000Z";
  fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").run("synthetic-task", "home", "Synthetic preserved task", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-account", actor.userId, "Synthetic account", "bank", 10000, "2026-11-01", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("synthetic-category", actor.userId, "Synthetic category", "expense", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-budget", actor.userId, "2026-11", "synthetic-category", 5000, createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-transaction", actor.userId, "expense", "synthetic-account", 1000, "2026-11-24", "confirmed", "synthetic-category", "Synthetic expense", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_obligations(id,owner_id,title,kind,expected_amount_minor,reserved_minor,account_id,frequency,next_due_date,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-legacy-income", actor.userId, "Synthetic legacy income", "income", 2000, 0, "synthetic-account", "monthly", "2026-11-25", 1, createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-audit", actor.userId, "finance_transaction", "synthetic-transaction", "created", "{}", createdAt);
  return fixture;
}

function siteV18Database() {
  const fixture = testDatabase(18);
  const createdAt = "2026-11-24T12:00:00.000Z";
  fixture.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)").run("synthetic-task", "home", "Synthetic preserved task", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-account", actor.userId, "Synthetic account", "bank", 10000, "2026-11-01", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("synthetic-category", actor.userId, "Synthetic category", "expense", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-budget", actor.userId, "2026-11", "synthetic-category", 5000, createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-transaction", actor.userId, "expense", "synthetic-account", 1000, "2026-11-24", "confirmed", "synthetic-category", "Synthetic expense", createdAt, createdAt);
  fixture.sqlite.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,18,?,1,?)").run("a".repeat(64), actor.userId);
  return fixture;
}

test("el inspector D1 reutiliza las columnas por tabla y prepara las adiciones pendientes", async () => {
  const fixture = testDatabase(31);
  try {
    let pragmaCount = 0;
    const database = {
      prepare(sql: string) {
        if (sql.startsWith("PRAGMA table_info")) pragmaCount++;
        return fixture.database.prepare(sql);
      },
    } as unknown as Parameters<typeof inspectMcpSchema>[0];
    const actualTables = new Set((fixture.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(row => row.name));
    const expectedTables = new Set([
      ...BUSINESS_TABLES.map(table => table.name),
      ...MCP_SCHEMA_MANIFEST.objects.filter(object => object.type === "table").map(object => object.name),
      ...MCP_SCHEMA_MANIFEST.columnTargets.map(target => target.table),
      ...MCP_SCHEMA_MANIFEST.steps.filter(step => step.kind === "add_column").map(step => step.table),
    ].filter(name => actualTables.has(name)));
    const plan = await inspectMcpSchema(database);
    assert.equal(pragmaCount, expectedTables.size, "Each existing table must be inspected once, not once per manifest rule.");
    assert.equal(plan.compatible, true, JSON.stringify(plan.conflicts));
    assert.equal(plan.ready, false);
    assert.equal(plan.manifestVersion, 34);
    assert.deepEqual(plan.missing.slice(0, 7), [
      { kind: "create", name: "home_user_preferences" },
      { kind: "add_column", name: "finance_obligations.concept_id" },
      { kind: "add_column", name: "finance_obligations.budget_coverage_scope" },
      { kind: "add_column", name: "mcp_stage_finance_obligations.concept_id" },
      { kind: "add_column", name: "mcp_stage_finance_obligations.budget_coverage_scope" },
      { kind: "add_column", name: "finance_transactions.obligation_coverage_snapshot" },
      { kind: "add_column", name: "mcp_stage_finance_transactions.obligation_coverage_snapshot" },
    ]);
    assert.deepEqual(plan.missing.slice(7).map(item => item.name), [
      "finance_fund_flow_links", "finance_fund_flow_links_owner_transaction_unique", "finance_fund_flow_links_owner_flow_idx",
      "finance_fund_flows", "finance_fund_flows_owner_space_idx", "mcp_stage_finance_fund_flow_links",
      "mcp_stage_fund_links_transaction_unique", "mcp_stage_finance_fund_flow_links_partition",
      "mcp_stage_finance_fund_flows", "mcp_stage_finance_fund_flows_partition",
      "mcp_revision_finance_fund_flows_insert", "mcp_revision_finance_fund_flows_update", "mcp_revision_finance_fund_flows_delete",
      "mcp_revision_finance_fund_flow_links_insert", "mcp_revision_finance_fund_flow_links_update", "mcp_revision_finance_fund_flow_links_delete",
    ]);
    assert.deepEqual(plan.conflicts, []);
  } finally { fixture.close(); }
});

test("v32 conserva lecturas presupuestarias y declara no disponible el vínculo por concepto hasta v33", async () => {
  const fixture = testDatabase(32);
  try {
    const stamp = "2026-12-10T12:00:00.000Z";
    fixture.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
      .run("synthetic-v32-account", actor.userId, "Synthetic account", "bank", 100_000, "2026-12-01", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)")
      .run("synthetic-v32-category", actor.userId, "Synthetic category", "expense", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_obligations(id,owner_id,title,concept,kind,expected_amount_minor,reserved_minor,account_id,category_id,frequency,next_due_date,active,covered_by_budget,reserve_month,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("synthetic-v32-obligation", actor.userId, "Synthetic legacy obligation", "Unclassified label", "expense", 3_000, 0, "synthetic-v32-account", "synthetic-v32-category", "once", "2026-12-20", 1, 1, "", stamp, stamp);
    fixture.sqlite.prepare("INSERT INTO finance_obligation_occurrences(id,owner_id,obligation_id,due_date,expected_minor,paid_minor,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
      .run("synthetic-v32-occurrence", actor.userId, "synthetic-v32-obligation", "2026-12-20", 3_000, 0, "pending", stamp, stamp);
    const state = await runWithDomainDatabase(fixture.database, () => v2StateFor(actor.userId));
    assert.equal(state.finance.settings.obligationConceptSchemaReady, false);
    const service = createMcpReadService(fixture.database, actor);
    const budget = await service.getBudget({ month: "2026-12", limit: 20 }) as { summary: Record<string, unknown> };
    assert.equal(typeof budget.summary.committedMinor, "number");
    assert.equal(budget.summary.obligationCoverageUnknownMinor, 3_000);
    const initial = await inspectMcpSchema(fixture.database);
    assert.equal(initial.marker?.manifest_version, 32);
    assert.ok(initial.missing.some(step => step.name === "finance_obligations.concept_id"));
    assert.ok(initial.missing.some(step => step.name === "finance_obligations.budget_coverage_scope"));
    assert.ok(initial.missing.some(step => step.name === "mcp_stage_finance_obligations.concept_id"));
    assert.ok(initial.missing.some(step => step.name === "mcp_stage_finance_obligations.budget_coverage_scope"));
    const installed = await installMcpSchema(fixture.database, actor, 1_800_000_000_000, initial.schemaDigest);
    assert.equal(installed.status, "installed");
    assert.equal(installed.inspection.marker?.manifest_version, 34);
    const row = fixture.sqlite.prepare("SELECT concept_id,budget_coverage_scope FROM finance_obligations WHERE id=? AND owner_id=?")
      .get("synthetic-v32-obligation", actor.userId);
    assert.deepEqual({ ...row }, { concept_id: null, budget_coverage_scope: null });
    const afterState = await runWithDomainDatabase(fixture.database, () => v2StateFor(actor.userId));
    assert.equal(afterState.finance.settings.obligationConceptSchemaReady, true);
    const after = await service.getBudget({ month: "2026-12", limit: 20 }) as { summary: Record<string, unknown> };
    assert.equal(after.summary.obligationCoverageUnknownMinor, 3_000);
    assert.equal(after.summary.committedMinor, budget.summary.committedMinor);
    assert.equal(fixture.sqlite.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally { fixture.close(); }
});

async function businessSnapshot(fixture: ReturnType<typeof sitePhase2Database>) {
  const result: Record<string, unknown[]> = {};
  const additiveColumns = new Map<string, Set<string>>();
  for (const target of MCP_SCHEMA_MANIFEST.columnTargets) additiveColumns.set(target.table, new Set<string>(target.columns.filter(column => column.additive).map(column => column.name)));
  for (const object of MCP_SCHEMA_MANIFEST.objects) if (object.type === "table" && object.additiveColumns.length) additiveColumns.set(object.name, new Set<string>(object.additiveColumns.map(column => column.name)));
  for (const table of BUSINESS_TABLES) {
    const available = new Set((await fixture.database.prepare(`PRAGMA table_info("${table.name}")`).all<{ name: string }>()).results.map(row => row.name));
    const columns = table.columns.filter(column => available.has(column) && !additiveColumns.get(table.name)?.has(column));
    if (!columns.length) { result[table.name] = []; continue; }
    const rows = (await fixture.database.prepare(`SELECT ${columns.join(",")} FROM ${table.name} ORDER BY ${table.primaryKey}`).all()).results;
    result[table.name] = rows.map(row => JSON.parse(canonicalize(row)) as unknown);
  }
  return canonicalize(result);
}

async function financialViews(fixture: ReturnType<typeof sitePhase2Database>) {
  const service = createMcpReadService(fixture.database, actor, () => new Date("2026-11-24T16:00:00.000Z"));
  return canonicalize({
    accounts: await service.listAccounts({ as_of: "2026-11-24", include_archived: true, limit: 20 }),
    budget: await service.getBudget({ month: "2026-11", limit: 20 }),
    finance: await service.getFinanceReport({ date_from: "2026-11-01", date_to: "2026-11-30", group_by: "category", limit: 20 }),
    references: await service.validateReferences({ limit: 20 }),
  });
}

test("an existing v18 Site installs the additive manifest through v27 atomically and preserves finance", async () => {
  const fixture = siteV18Database();
  try {
    const beforeRows = await businessSnapshot(fixture);
    const beforeViews = await financialViews(fixture);
    const beforeBusinessRevision = fixture.sqlite.prepare("SELECT business_revision FROM mcp_installation WHERE id=1").get()?.business_revision;
    assert.equal(await isShoppingSchemaReady(fixture.database), false, "A v18 marker must keep Shopping disabled.");
    const beforeAppState = await runWithDomainDatabase(fixture.database, () => v2StateFor(actor.userId));
    assert.equal(beforeAppState.shopping.available, false, "The published code must not query missing Shopping tables during installation.");
    await assert.rejects(
      () => runWithDomainDatabase(fixture.database, () => v2Action(actor.userId, { action: "shopping.session.start" })),
      /Compras aún no está disponible/,
    );
    const initial = await inspectMcpSchema(fixture.database);
    assert.equal(initial.compatible, true, JSON.stringify(initial.conflicts));
    assert.equal(initial.ready, false);
    assert.ok(initial.missing.some(item => item.kind === "create" && item.name === "shopping_products"));
    assert.ok(initial.missing.some(item => item.kind === "create" && item.name === "mcp_stage_shopping_products"));
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND (name GLOB 'shopping_*' OR name GLOB 'mcp_stage_shopping_*')").get()?.n, 0);

    fixture.failWhen(sql => sql.includes("CREATE TABLE IF NOT EXISTS `shopping_products`"));
    await assert.rejects(() => installMcpSchema(fixture.database, actor, 1_795_000_000_000, initial.schemaDigest), /Injected batch failure/);
    fixture.failWhen();
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND (name GLOB 'shopping_*' OR name GLOB 'mcp_stage_shopping_*')").get()?.n, 0, "A failed DDL batch must roll back every Shopping object.");
    assert.equal(await businessSnapshot(fixture), beforeRows);

    const installed = await installMcpSchema(fixture.database, actor, 1_795_000_000_001, (await inspectMcpSchema(fixture.database)).schemaDigest);
    assert.equal(installed.status, "installed");
    assert.equal(installed.inspection.ready, true);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name GLOB 'shopping_*'").get()?.n, 21);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name GLOB 'mcp_stage_shopping_*'").get()?.n, 21);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'mcp_revision_shopping_%'").get()?.n, 63);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products").get()?.n, 0, "Schema installation must not import products.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM shopping_establishments").get()?.n, 0, "Schema installation must not seed store records.");
    assert.equal(fixture.sqlite.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.equal(await businessSnapshot(fixture), beforeRows);
    assert.equal(await financialViews(fixture), beforeViews);
    assert.equal(await isShoppingSchemaReady(fixture.database), true, "Shopping becomes available only after the current marker and full table set are present.");
    const afterAppState = await runWithDomainDatabase(fixture.database, () => v2StateFor(actor.userId));
    assert.equal(afterAppState.shopping.available, true, "The app state enables Shopping only after all business and staging tables exist.");
    assert.equal(fixture.sqlite.prepare("SELECT business_revision FROM mcp_installation WHERE id=1").get()?.business_revision, beforeBusinessRevision, "Installing schema must not change the business revision.");
    assert.equal((await installMcpSchema(fixture.database, actor, 1_795_000_000_002, installed.inspection.schemaDigest)).status, "already_ready");
  } finally { fixture.close(); }
});

test("the fixed schema manifest composes an existing Sites phase-2 D1 without changing business rows or calculations", async () => {
  const fixture = sitePhase2Database();
  try {
    const beforeRows = await businessSnapshot(fixture);
    const beforeViews = await financialViews(fixture);
    const beforeBusinessRevision = 0;
    const initial = await inspectMcpSchema(fixture.database);
    assert.equal(initial.compatible, true, JSON.stringify(initial.conflicts));
    assert.equal(initial.ready, false);
    assert.ok(initial.missing.some(item => item.kind === "create" && item.name === "finance_concept_categories"));
    assert.ok(initial.missing.some(item => item.kind === "create" && item.name === "finance_task_budget_allocations"));
    assert.ok(initial.missing.length > 100);
    assert.ok(initial.missing.some(item => item.name === "finance_obligations.income_reliable"));
    assert.ok(initial.missing.some(item => item.name === "mcp_stage_finance_obligations.income_reliable"));
    const installed = await installMcpSchema(fixture.database, actor, 1_795_000_000_000);
    assert.equal(installed.status, "installed");
    assert.equal(installed.inspection.ready, true);
    for (const table of ["finance_concept_categories", "finance_task_budget_allocations"]) {
      assert.ok(fixture.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table), `${table} is created by the fixed additive manifest.`);
    }
    for (const table of ["finance_obligations", "mcp_stage_finance_obligations"]) {
      const columns = new Set(fixture.sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => String(row.name)));
      assert.ok(columns.has("income_reliable"), `${table} receives the nullable confidence column.`);
    }
    assert.equal(fixture.sqlite.prepare("SELECT income_reliable FROM finance_obligations WHERE id='synthetic-legacy-income'").get()?.income_reliable, null, "The migration leaves existing income unclassified.");
    assert.equal(await businessSnapshot(fixture), beforeRows);
    assert.equal(await financialViews(fixture), beforeViews);
    assert.equal(fixture.sqlite.prepare("SELECT business_revision FROM mcp_installation WHERE id=1").get()?.business_revision, beforeBusinessRevision);
    assert.equal(fixture.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='d1_migrations'").get(), undefined, "Installer must not create or modify the historical migration ledger.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='schema_installed'").get()?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'mcp_revision_%'").get()?.n, 144);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='audit_log_seed_context_idx'").get()?.n, 1);
    const tables = fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'mcp_%'").get()?.n;
    assert.ok(Number(tables) > 20);
    assert.equal((await installMcpSchema(fixture.database, actor, 1_795_000_000_001)).status, "already_ready");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='schema_installed'").get()?.n, 1);
    assert.equal(await businessSnapshot(fixture), beforeRows);
  } finally { fixture.close(); }
});

test("the authenticated additive installer upgrades synthetic v21 through v33 atomically and preserves finance", async () => {
  const fixture = testDatabase(21);
  try {
    fixture.sqlite.prepare("UPDATE mcp_schema_installation SET manifest_version=21,manifest_digest=? WHERE id=1").run("98dab0a324a2ffbcc027b7b9f04fca8333b5c4a90b8816c6bbb2cbbba7b5277f");
    const createdAt = "2026-12-10T12:00:00.000Z";
    fixture.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-v21-account", actor.userId, "Synthetic v21 account", "bank", 250_000, "2026-12-01", createdAt, createdAt);
    fixture.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("synthetic-v21-category", actor.userId, "Synthetic v21 category", "expense", createdAt, createdAt);
    fixture.sqlite.prepare("INSERT INTO finance_obligations(id,owner_id,title,concept,kind,expected_amount_minor,reserved_minor,account_id,category_id,frequency,next_due_date,active,covered_by_budget,reserve_month,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run("synthetic-v21-obligation", actor.userId, "Synthetic legacy obligation", "Unclassified legacy obligation", "expense", 3000, 0, "synthetic-v21-account", "synthetic-v21-category", "once", "2026-12-20", 1, 1, "", createdAt, createdAt);
    fixture.sqlite.prepare("INSERT INTO finance_budgets(id,owner_id,month,category_id,assigned_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run("synthetic-v21-budget", actor.userId, "2026-12", "synthetic-v21-category", 7_500, createdAt, createdAt);
    fixture.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-v21-transaction", actor.userId, "expense", "synthetic-v21-account", 1_250, "2026-12-10", "confirmed", "synthetic-v21-category", "Synthetic v21 expense", createdAt, createdAt);
    const beforeRows = await businessSnapshot(fixture);
    const beforeViews = await financialViews(fixture);
    const initial = await inspectMcpSchema(fixture.database);
    assert.equal(initial.compatible, true, JSON.stringify(initial.conflicts));
    assert.equal(initial.ready, false);
    assert.equal(initial.marker?.manifest_version, 21);
    assert.equal(initial.missing.some(step => step.name === "privacy_authenticators"), true);
    assert.equal(initial.missing.some(step => step.name === "shopping_lists.planned_for"), true);

    fixture.failWhen(sql => sql.includes("CREATE TABLE IF NOT EXISTS `privacy_authenticators`"));
    await assert.rejects(() => installMcpSchema(fixture.database, actor, 1_800_000_000_000, initial.schemaDigest), /Injected batch failure/);
    fixture.failWhen();
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='table' AND name LIKE 'privacy_%'").get()?.total, 0, "el fallo del lote DDL debe revertir todas las tablas de privacidad");
    assert.equal((await inspectMcpSchema(fixture.database)).marker?.manifest_version, 21);
    assert.equal(await businessSnapshot(fixture), beforeRows);

    const installed = await installMcpSchema(fixture.database, actor, 1_800_000_000_001, (await inspectMcpSchema(fixture.database)).schemaDigest);
    assert.equal(installed.status, "installed");
    assert.equal(installed.inspection.ready, true);
    assert.deepEqual([installed.inspection.marker?.manifest_version, installed.inspection.marker?.manifest_digest], [34, MCP_SCHEMA_MANIFEST.digest]);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='table' AND name LIKE 'privacy_%'").get()?.total, 7);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='table' AND (name GLOB 'notification_*' OR name='notifications')").get()?.total, 4);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='table' AND name IN ('app_users','app_user_invites','app_access_audit')").get()?.total, 3);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM app_users").get()?.total, 0, "Installing access schema must not create invited users.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM app_user_invites").get()?.total, 0, "Installing access schema must not create invitations.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM app_access_audit").get()?.total, 0, "Installing access schema must not create audit rows.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM finance_banks").get()?.total, 0, "Installing bank schema must not seed banks.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM finance_spaces").get()?.total, 0, "Installing finance spaces must not create sample spaces.");
    const neutralAccount = fixture.sqlite.prepare("SELECT bank_id,holder_name,holder_identification,account_number,account_type FROM finance_accounts WHERE id='synthetic-v21-account'").get();
    assert.deepEqual({ ...neutralAccount }, { bank_id: null, holder_name: "", holder_identification: "", account_number: "", account_type: "" });
    assert.equal(fixture.sqlite.prepare("SELECT space_id FROM finance_budgets WHERE id='synthetic-v21-budget'").get()?.space_id, null, "existing budget rows remain unassigned until the owner chooses a space.");
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(shopping_lists)").all().some(column => column.name === "planned_for"));
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(mcp_stage_shopping_lists)").all().some(column => column.name === "planned_for"));
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(privacy_authenticators)").all().some(column => column["name"] === "sign_count"));
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(finance_obligations)").all().some(column => column["name"] === "concept_id"));
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(finance_obligations)").all().some(column => column["name"] === "budget_coverage_scope"));
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(mcp_stage_finance_obligations)").all().some(column => column["name"] === "concept_id"));
    assert.ok(fixture.sqlite.prepare("PRAGMA table_info(mcp_stage_finance_obligations)").all().some(column => column["name"] === "budget_coverage_scope"));
    assert.equal(fixture.sqlite.prepare("SELECT concept_id FROM finance_obligations WHERE id='synthetic-v21-obligation'").get()?.concept_id ?? null, null,
      "The additive schema must not infer links for historical obligations.");
    assert.equal(fixture.sqlite.prepare("SELECT budget_coverage_scope FROM finance_obligations WHERE id='synthetic-v21-obligation'").get()?.budget_coverage_scope ?? null, null,
      "The additive schema must not infer a general coverage scope for historical obligations.");
    assert.equal(await businessSnapshot(fixture), beforeRows);
    assert.equal(await financialViews(fixture), beforeViews);
    assert.equal(fixture.sqlite.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    assert.equal(fixture.sqlite.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.equal((await installMcpSchema(fixture.database, actor, 1_800_000_000_002)).status, "already_ready");
  } finally { fixture.close(); }
});

test("the installer resumes an existing partial MCP schema and preserves its proposal and staging rows", async () => {
  const fixture = sitePhase2Database();
  try {
    await installMcpSchema(fixture.database, actor, 1_795_000_000_000);
    fixture.sqlite.prepare("INSERT INTO mcp_proposals(proposal_id,revision,owner_id,state,digest,payload,base_revision,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)").run("synthetic-proposal", 1, actor.userId, "VALIDATED", "0".repeat(64), "{}", 0, 1_800_000_000_000, 1_795_000_000_000);
    fixture.sqlite.prepare("INSERT INTO mcp_stage_home_tasks SELECT 'synthetic-proposal',t.* FROM home_tasks t WHERE id='synthetic-task'").run();
    fixture.sqlite.exec("DROP INDEX mcp_registration_owner_expiry");
    fixture.sqlite.exec("DROP TRIGGER mcp_revision_home_tasks_update");
    const partial = await inspectMcpSchema(fixture.database);
    assert.equal(partial.compatible, true);
    assert.equal(partial.ready, false);
    assert.deepEqual(partial.missing.map(item => item.name).sort(), ["mcp_registration_owner_expiry", "mcp_revision_home_tasks_update"]);
    assert.equal((await installMcpSchema(fixture.database, actor, 1_795_000_000_002)).status, "installed");
    assert.equal(fixture.sqlite.prepare("SELECT state FROM mcp_proposals WHERE proposal_id='synthetic-proposal'").get()?.state, "VALIDATED");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM mcp_stage_home_tasks WHERE proposal_id='synthetic-proposal'").get()?.n, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='schema_installed'").get()?.n, 1);
  } finally { fixture.close(); }
});

test("a failed installation marker write is recoverable after the atomic DDL batch committed", async () => {
  const fixture = sitePhase2Database();
  try {
    fixture.failWhen(sql => sql.startsWith("INSERT OR IGNORE INTO mcp_plan_audit"));
    await assert.rejects(() => installMcpSchema(fixture.database, actor), /Injected batch failure/);
    fixture.failWhen();
    const afterMarkerFailure = await inspectMcpSchema(fixture.database);
    assert.equal(afterMarkerFailure.compatible, true);
    assert.equal(afterMarkerFailure.missing.length, 0, "The successful DDL batch remains installed.");
    assert.equal(afterMarkerFailure.ready, false, "The installer marker is not claimed before it is recorded.");
    assert.equal(await isShoppingSchemaReady(fixture.database), false, "A complete DDL set without the v19 marker remains unavailable.");
    assert.equal((await installMcpSchema(fixture.database, actor)).status, "installed");
    assert.equal((await inspectMcpSchema(fixture.database)).ready, true);
    assert.equal(await isShoppingSchemaReady(fixture.database), true);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='schema_installed'").get()?.n, 1);
  } finally { fixture.close(); }
});

test("an incompatible same-name object blocks all DDL; a D1 batch failure rolls back and can be retried", async () => {
  const incompatible = sitePhase2Database();
  try {
    incompatible.sqlite.exec("CREATE TABLE mcp_installation(id INTEGER PRIMARY KEY, installation_id TEXT)");
    const beforeTables = incompatible.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n;
    const report = await inspectMcpSchema(incompatible.database);
    assert.equal(report.compatible, false);
    assert.ok(report.conflicts.some(item => item.name === "mcp_installation" && item.reason === "object_definition_mismatch"));
    await assert.rejects(() => installMcpSchema(incompatible.database, actor), { code: "schema_conflict" });
    assert.equal(incompatible.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, beforeTables);
  } finally { incompatible.close(); }

  const fixture = sitePhase2Database();
  try {
    const beforeRows = await businessSnapshot(fixture);
    const beforeMcpObjects = Number(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n ?? 0);
    fixture.failWhen(sql => sql.includes("CREATE TRIGGER IF NOT EXISTS mcp_revision_home_tasks_update"));
    await assert.rejects(() => installMcpSchema(fixture.database, actor), /Injected batch failure/);
    fixture.failWhen();
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, beforeMcpObjects);
    assert.equal(await businessSnapshot(fixture), beforeRows);
    assert.equal((await installMcpSchema(fixture.database, actor)).status, "installed");
    assert.equal((await inspectMcpSchema(fixture.database)).ready, true);
  } finally { fixture.close(); }
});

test("the manifest rejects extra or malformed columns on an otherwise familiar MCP table", async () => {
  const extra = sitePhase2Database();
  try {
    extra.sqlite.exec("CREATE TABLE mcp_installation (id INTEGER PRIMARY KEY CHECK(id=1), installation_id TEXT NOT NULL, business_revision INTEGER NOT NULL DEFAULT 0)");
    extra.sqlite.exec("ALTER TABLE mcp_installation ADD COLUMN unreviewed TEXT");
    const report = await inspectMcpSchema(extra.database);
    assert.equal(report.compatible, false);
    assert.ok(report.conflicts.some(item => item.name.startsWith("mcp_installation")));
  } finally { extra.close(); }

  const malformed = sitePhase2Database();
  try {
    malformed.sqlite.exec("CREATE TABLE mcp_installation (id INTEGER PRIMARY KEY CHECK(id=1), installation_id TEXT NOT NULL, business_revision INTEGER NOT NULL DEFAULT 0)");
    malformed.sqlite.exec("ALTER TABLE mcp_installation ADD COLUMN metadata_version TEXT NOT NULL DEFAULT '0'");
    const report = await inspectMcpSchema(malformed.database);
    assert.equal(report.compatible, false);
    assert.ok(report.conflicts.some(item => item.name.startsWith("mcp_installation")));
  } finally { malformed.close(); }
});

test("existing application tables with an incompatible primary key or nullable scope are rejected before DDL", async () => {
  const fixtures = [
    { fixture: sitePhase2Database((file, sql) => file === "0000_chunky_hellion.sql" ? sql.replace("`user_id` text PRIMARY KEY NOT NULL", "`user_id` text NOT NULL") : sql), name: "home_workspaces", reason: "required_application_primary_key_mismatch" },
    { fixture: sitePhase2Database((file, sql) => file === "0002_strange_tattoo.sql" ? sql.replace(/(CREATE TABLE `finance_accounts` \([\s\S]*?`owner_id` text) NOT NULL/, "$1") : sql), name: "finance_accounts.owner_id", reason: "required_application_scope_nullable" },
  ];
  for (const { fixture, name, reason } of fixtures) {
    try {
      const beforeMcpObjects = Number(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n ?? 0);
      const report = await inspectMcpSchema(fixture.database);
      assert.equal(report.compatible, false);
      assert.ok(report.conflicts.some(item => item.name === name && item.reason === reason));
      await assert.rejects(() => installMcpSchema(fixture.database, actor), { code: "schema_conflict" });
      assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, beforeMcpObjects);
    } finally { fixture.close(); }
  }
});

test("the browser installer is owner-only, exact-origin and CSRF protected, and accepts no SQL", async () => {
  const fixture = sitePhase2Database();
  const deps = { allowInstall: true, database: fixture.database, ownerPolicy: { ownerUserId: actor.userId, ownerEmail: actor.email }, origin };
  const url = `${origin}/api/admin/mcp-schema`;
  const post = (headers: Record<string, string>, body: unknown) => handleMcpSchemaInstallerRequest(new Request(url, { method: "POST", headers: { ...identity, "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), deps);
  try {
    const beforeMcpObjects = Number(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n ?? 0);
    const missingIdentity = await handleMcpSchemaInstallerRequest(new Request(url), deps);
    assert.equal(missingIdentity.status, 401);
    const wrongOwner = await handleMcpSchemaInstallerRequest(new Request(url, { headers: { ...identity, "oai-authenticated-user-id": "other-owner" } }), deps);
    assert.equal(wrongOwner.status, 403);
    const get = await handleMcpSchemaInstallerRequest(new Request(url, { headers: identity }), deps);
    assert.equal(get.status, 200);
    const plan = await get.json() as { csrfToken: string; manifestVersion: number; manifestDigest: string; schemaDigest: string; objectsToAdd: unknown[] };
    assert.ok(plan.objectsToAdd.length > 100);
    assert.equal(get.headers.get("cache-control"), "no-store");
    assert.equal(JSON.stringify(plan).includes("CREATE TABLE"), false);
    const cookie = get.headers.get("set-cookie")!.split(";")[0];
    const headers = { origin, cookie, "x-veo-schema-csrf": plan.csrfToken };
    const unpaused = await handleMcpSchemaInstallerRequest(new Request(url, { method: "POST", headers: { ...identity, ...headers, "content-type": "application/json" },
      body: JSON.stringify({ action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: plan.schemaDigest }) }), { ...deps, allowInstall: false });
    assert.equal(unpaused.status, 409, "An unpaused installer cannot perform DDL.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, beforeMcpObjects);
    assert.equal((await post({ ...headers, "x-veo-schema-csrf": "bad" }, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest })).status, 403);
    assert.equal((await post({ ...headers, origin: "https://attacker.example" }, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest })).status, 403);
    assert.equal((await post(headers, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: plan.schemaDigest, sql: "DROP TABLE home_tasks" })).status, 400);
    const stale = await post(headers, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: "0".repeat(64) });
    assert.equal(stale.status, 409, "A plan must be bound to the exact inspected schema.");
    fixture.sqlite.exec("ALTER TABLE home_tasks ADD COLUMN site_extension TEXT");
    assert.equal((await post(headers, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: plan.schemaDigest })).status, 409, "Schema drift after inspection requires a fresh plan.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, beforeMcpObjects);
    const refreshed = await handleMcpSchemaInstallerRequest(new Request(url, { headers: identity }), deps);
    const refreshedPlan = await refreshed.json() as typeof plan;
    const response = await post(headers, { action: "install", manifestVersion: refreshedPlan.manifestVersion, manifestDigest: refreshedPlan.manifestDigest, schemaDigest: refreshedPlan.schemaDigest });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal((await response.json() as { ready: boolean }).ready, true);
    assert.equal(MCP_SCHEMA_MANIFEST.version, 34);
    assert.equal(MCP_SCHEMA_MANIFEST.steps.length, 535);
    assert.equal(MCP_BUSINESS_WRITES_ENABLED, false);
    assert.equal(MCP_PRODUCTION_EXECUTION_ENABLED, false);
    assert.equal(MCP_PRODUCTION_EXECUTION_RELEASE_ID, null);
  } finally { fixture.close(); }
});
