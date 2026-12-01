import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { testDatabase } from "./helpers/d1.ts";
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

function sitePhase2Database(transform?: (file: string, sql: string) => string) {
  const fixture = testDatabase(7, transform);
  for (const file of readdirSync(fixtureRoot).sort()) fixture.sqlite.exec(readFileSync(new URL(file, fixtureRoot), "utf8"));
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

async function businessSnapshot(fixture: ReturnType<typeof sitePhase2Database>) {
  const result: Record<string, unknown[]> = {};
  for (const table of BUSINESS_TABLES) {
    const available = new Set((await fixture.database.prepare(`PRAGMA table_info("${table.name}")`).all<{ name: string }>()).results.map(row => row.name));
    const columns = table.columns.filter(column => available.has(column) && column !== "income_reliable");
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

test("the fixed schema manifest composes an existing Sites phase-2 D1 without changing business rows or calculations", async () => {
  const fixture = sitePhase2Database();
  try {
    const beforeRows = await businessSnapshot(fixture);
    const beforeViews = await financialViews(fixture);
    const beforeBusinessRevision = 0;
    const initial = await inspectMcpSchema(fixture.database);
    assert.equal(initial.compatible, true, JSON.stringify(initial.conflicts));
    assert.equal(initial.ready, false);
    assert.ok(initial.missing.length > 100);
    assert.ok(initial.missing.some(item => item.name === "finance_obligations.income_reliable"));
    assert.ok(initial.missing.some(item => item.name === "mcp_stage_finance_obligations.income_reliable"));
    const installed = await installMcpSchema(fixture.database, actor, 1_795_000_000_000);
    assert.equal(installed.status, "installed");
    assert.equal(installed.inspection.ready, true);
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
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'mcp_revision_%'").get()?.n, 54);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name='audit_log_seed_context_idx'").get()?.n, 1);
    const tables = fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'mcp_%'").get()?.n;
    assert.ok(Number(tables) > 20);
    assert.equal((await installMcpSchema(fixture.database, actor, 1_795_000_000_001)).status, "already_ready");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM mcp_plan_audit WHERE event='schema_installed'").get()?.n, 1);
    assert.equal(await businessSnapshot(fixture), beforeRows);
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
    assert.equal((await installMcpSchema(fixture.database, actor)).status, "installed");
    assert.equal((await inspectMcpSchema(fixture.database)).ready, true);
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
    fixture.failWhen(sql => sql.includes("CREATE TRIGGER IF NOT EXISTS mcp_revision_home_tasks_update"));
    await assert.rejects(() => installMcpSchema(fixture.database, actor), /Injected batch failure/);
    fixture.failWhen();
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, 0);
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
      const report = await inspectMcpSchema(fixture.database);
      assert.equal(report.compatible, false);
      assert.ok(report.conflicts.some(item => item.name === name && item.reason === reason));
      await assert.rejects(() => installMcpSchema(fixture.database, actor), { code: "schema_conflict" });
      assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, 0);
    } finally { fixture.close(); }
  }
});

test("the browser installer is owner-only, exact-origin and CSRF protected, and accepts no SQL", async () => {
  const fixture = sitePhase2Database();
  const deps = { database: fixture.database, ownerPolicy: { ownerUserId: actor.userId, ownerEmail: actor.email }, origin };
  const url = `${origin}/api/admin/mcp-schema`;
  const post = (headers: Record<string, string>, body: unknown) => handleMcpSchemaInstallerRequest(new Request(url, { method: "POST", headers: { ...identity, "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), deps);
  try {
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
    assert.equal((await post({ ...headers, "x-veo-schema-csrf": "bad" }, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest })).status, 403);
    assert.equal((await post({ ...headers, origin: "https://attacker.example" }, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest })).status, 403);
    assert.equal((await post(headers, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: plan.schemaDigest, sql: "DROP TABLE home_tasks" })).status, 400);
    const stale = await post(headers, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: "0".repeat(64) });
    assert.equal(stale.status, 409, "A plan must be bound to the exact inspected schema.");
    fixture.sqlite.exec("ALTER TABLE home_tasks ADD COLUMN site_extension TEXT");
    assert.equal((await post(headers, { action: "install", manifestVersion: plan.manifestVersion, manifestDigest: plan.manifestDigest, schemaDigest: plan.schemaDigest })).status, 409, "Schema drift after inspection requires a fresh plan.");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'mcp_%'").get()?.n, 0);
    const refreshed = await handleMcpSchemaInstallerRequest(new Request(url, { headers: identity }), deps);
    const refreshedPlan = await refreshed.json() as typeof plan;
    const response = await post(headers, { action: "install", manifestVersion: refreshedPlan.manifestVersion, manifestDigest: refreshedPlan.manifestDigest, schemaDigest: refreshedPlan.schemaDigest });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal((await response.json() as { ready: boolean }).ready, true);
    assert.equal(MCP_SCHEMA_MANIFEST.steps.length, 123);
    assert.equal(MCP_BUSINESS_WRITES_ENABLED, false);
    assert.equal(MCP_PRODUCTION_EXECUTION_ENABLED, false);
    assert.equal(MCP_PRODUCTION_EXECUTION_RELEASE_ID, null);
  } finally { fixture.close(); }
});
