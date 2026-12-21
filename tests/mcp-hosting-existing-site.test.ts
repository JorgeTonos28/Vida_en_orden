import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyExistingSiteCodeOnly, assertFixedAuthenticatedInstallerContract, validatePrivateSiteAudience, validateAuthenticatedSchemaEvidence } from "../scripts/verify-existing-site-code-only.mjs";
import { inspectHostingMigrations } from "../scripts/hosting-migration-audit.mjs";
import { MCP_SCHEMA_MANIFEST } from "../lib/mcp/schema/manifest.generated.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { testDatabase as syntheticDatabase } from "./helpers/d1.ts";

const sourceRoot = fileURLToPath(new URL("..", import.meta.url));
type ExistingEvidence = {
  schemaVersion: number;
  provenance: string;
  observedAt: string;
  site: {
    projectId: string; status: string; currentUserRole: string; currentVersion: number; latestVersion: number;
    unpublishedVersions: Array<{ version: number; sourceSha: string; deploymentId: string | null; deploymentStatus: "not_attempted" | "failed" | "pending" | "building" | "publishing" | "succeeded" }>;
    currentSourceSha: string; deploymentStatus: string; releasePin: string; pinnedReleaseSourceSha?: string; pinnedReleaseVersion?: number; pinnedReleaseDeploymentStatus?: string;
    access: { mode: string; policyMode: string; users: Array<{ role: string; pending?: boolean | null; external?: boolean | null }>; groups: number; workspaceGroups: number; tenantGroups: number; externalVisitors: number; applicationMembers: number };
  };
  database: {
    binding: string; tables: string[]; columns: { finance_transactions: string[]; mcp_stage_finance_transactions: string[]; [table: string]: string[] };
    installationMarker: { rowCount: number; id: number; manifestVersion: number; manifestDigest: string };
  };
  compatibility: { checkedAgainstVersion: number; manifestVersion: number; compatible: boolean; ready: boolean; conflicts: Array<{ name: string }>; objectsToAdd: Array<{ kind?: string; name: string }> };
  runtimeConfiguration: { siteProjectIdMatchesSite: boolean; releaseMatches?: boolean; businessWritesEnabled?: boolean; identityProof: Record<string, unknown> };
  candidateManifest: { version: number; digest: string };
  release: { sourceSha: string; workerSha: string; artifactSha256: string };
};
type Fixture = {
  root: string; archivePath: string; packageArchive: () => void; sourceSha: string; schemaCandidateSha: string; evidence: ExistingEvidence; now: number;
  cleanup: () => Promise<void>;
};
type GateResult = {
  status: string; sourceSha: string; artifactSha256: string; installedManifestVersion: number; candidateManifestVersion: number;
  pendingMigrations: string[]; additiveStatements: number; databaseChangesApplied: boolean; stagedSchemaPublication: boolean;
};
const runGate = verifyExistingSiteCodeOnly as unknown as (input: {
  root: string; archivePath: string; sourceSha: string; evidence: ExistingEvidence; manifest: typeof MCP_SCHEMA_MANIFEST;
  verifyGeneratedManifest: boolean; now: number;
}) => Promise<GateResult>;

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "veo-existing-site-gate-"));
  const archivePath = root + ".tar.gz";
  const installedSchema = syntheticDatabase(21);
  const installedTables = (installedSchema.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>).map(row => row.name);
  const installedColumnsBase = Object.fromEntries(["shopping_lists", "mcp_stage_shopping_lists", "finance_accounts", "finance_budgets", "mcp_stage_finance_accounts", "mcp_stage_finance_budgets", "finance_goals", "finance_obligations", "finance_transactions", "home_tasks", "mcp_stage_finance_goals", "mcp_stage_finance_obligations", "mcp_stage_finance_transactions", "mcp_stage_home_tasks"].map(table => [table, (installedSchema.sqlite.prepare(`PRAGMA table_info(\"${table}\")`).all() as Array<{ name: string }>).map(row => row.name)]));
  const installedColumns = { ...installedColumnsBase, finance_transactions: installedColumnsBase.finance_transactions || [], mcp_stage_finance_transactions: installedColumnsBase.mcp_stage_finance_transactions || [] };
  installedSchema.close();
  const write = async (relative: string, content: string) => {
    const file = path.join(root, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  };
  await write(".gitignore", "dist/\n");
  const hosting = { project_id: "synthetic-site", d1: "DB", r2: null, capabilities: ["mcp"] };
  await write(".openai/hosting.json", JSON.stringify(hosting, null, 2) + "\n");
  await write(".openai/site-build.json", JSON.stringify({ d1Migrations: "existing-site-code-only" }) + "\n");
  // Derive the synthetic v21 baseline from the candidate's migration prefix; this fixture must not rely on private Site git history.
  const baselineVersion = 21;
  const baselinePayload = {
    version: baselineVersion,
    sourceMigrations: MCP_SCHEMA_MANIFEST.sourceMigrations.filter(file => Number(file.slice(0, 4)) <= baselineVersion),
    steps: MCP_SCHEMA_MANIFEST.steps.filter(step => Number(step.file.slice(0, 4)) <= baselineVersion),
  };
  const baselineManifest = { ...baselinePayload, digest: createHash("sha256").update(JSON.stringify(baselinePayload)).digest("hex") };
  await write("lib/mcp/schema/manifest.generated.ts", `export const MCP_SCHEMA_MANIFEST = ${JSON.stringify(baselineManifest)} as const;\\n`);
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", root]);
  execFileSync("git", ["-C", root, "config", "user.name", "Synthetic Test"]);
  execFileSync("git", ["-C", root, "config", "user.email", "synthetic@example.test"]);
  execFileSync("git", ["-C", root, "add", "."]);
  execFileSync("git", ["-C", root, "commit", "--quiet", "-m", "synthetic published v21 Site source"]);
  const currentSourceSha = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await mkdir(path.join(root, "drizzle"), { recursive: true });
  const candidateMigrations = MCP_SCHEMA_MANIFEST.sourceMigrations.filter(file => Number(file.slice(0, 4)) > 21);
  for (const name of candidateMigrations) {
    await cp(path.join(sourceRoot, "drizzle", name), path.join(root, "drizzle", name));
  }
  for (const name of ["app/api/admin/mcp-schema/route.ts", "lib/mcp/schema/installer-http.ts", "lib/mcp/schema/installer.ts", "lib/mcp/plans/build-release.ts", "vite.config.ts"]) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await cp(path.join(sourceRoot, name), path.join(root, name));
  }
  await cp(path.join(sourceRoot, "lib/mcp/schema/manifest.generated.ts"), path.join(root, "lib/mcp/schema/manifest.generated.ts"));
  execFileSync("git", ["-C", root, "add", "."]);
  execFileSync("git", ["-C", root, "commit", "--quiet", "-m", "synthetic saved v88 schema candidate"]);
  const savedSourceSha = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await write("candidate-marker.txt", "synthetic later code-only candidate\n");
  execFileSync("git", ["-C", root, "add", "candidate-marker.txt"]);
  execFileSync("git", ["-C", root, "commit", "--quiet", "-m", "synthetic code-only candidate"]);
  const sourceSha = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const hostingPath = path.join(root, "dist/.openai/hosting.json");
  await mkdir(path.dirname(hostingPath), { recursive: true });
  await writeFile(hostingPath, JSON.stringify(hosting, null, 2) + "\n");
  await write("dist/server/index.js", "export default { fetch(){ return new Response('" + sourceSha + "') } };\n");
  await write("dist/server/wrangler.json", JSON.stringify({ d1_databases: [{ binding: "DB" }], vars: {}, secrets: [], secrets_store_secrets: [] }) + "\n");
  const packageArchive = () => {
    execFileSync("tar", ["-C", root, "-czf", archivePath, "dist"]);
  };
  packageArchive();
  const archiveSha = createHash("sha256").update(await readFile(archivePath)).digest("hex");
  const now = Date.now();
  const evidence: ExistingEvidence = {
    schemaVersion: 1,
    provenance: "official-sites-tools+owner-authenticated-schema-endpoint",
    observedAt: new Date(now).toISOString(),
    site: {
      projectId: hosting.project_id,
      status: "active",
      currentUserRole: "owner",
      currentVersion: 87,
      latestVersion: 88,
      unpublishedVersions: [{ version: 88, sourceSha: savedSourceSha, deploymentId: null, deploymentStatus: "not_attempted" }],
      currentSourceSha,
      deploymentStatus: "succeeded",
      releasePin: currentSourceSha,
      access: { mode: "custom", policyMode: "custom", users: [{ role: "owner", pending: false, external: false }], groups: 0, workspaceGroups: 0, tenantGroups: 0, externalVisitors: 0, applicationMembers: 0 },
    },
    database: {
      binding: "DB",
      tables: [...new Set([...installedTables, "mcp_schema_installation", "finance_transactions", "mcp_stage_finance_transactions", "mcp_installation"])],
      columns: installedColumns,
      installationMarker: { rowCount: 1, id: 1, manifestVersion: 21, manifestDigest: "98dab0a324a2ffbcc027b7b9f04fca8333b5c4a90b8816c6bbb2cbbba7b5277f" },
    },
    compatibility: { checkedAgainstVersion: 87, manifestVersion: 21, compatible: true, ready: true, conflicts: [], objectsToAdd: [] },
    runtimeConfiguration: {
      siteProjectIdMatchesSite: true,
      identityProof: {
        method: "official-sites-environment-write-readback",
        variable: "MCP_SITE_PROJECT_ID",
        target: "canonical-site-project-id",
        writeSucceeded: true,
        writeRevision: 35,
        readbackSucceeded: true,
        readbackRevision: 35,
        currentRevision: 35,
        present: true,
        markedSensitive: true,
        redacted: true,
      },
    },
    candidateManifest: { version: MCP_SCHEMA_MANIFEST.version, digest: MCP_SCHEMA_MANIFEST.digest },
    release: { sourceSha, workerSha: sourceSha, artifactSha256: archiveSha },
  };
  return { root, archivePath, packageArchive, sourceSha, schemaCandidateSha: savedSourceSha, evidence, now, cleanup: async () => { await rm(root, { recursive: true, force: true }); await rm(archivePath, { force: true }); } };
}

async function run(f: Fixture, changes: { evidence?: ExistingEvidence; now?: number } = {}) {
  return runGate({
    root: f.root,
    archivePath: f.archivePath,
    sourceSha: f.sourceSha,
    evidence: changes.evidence || f.evidence,
    manifest: MCP_SCHEMA_MANIFEST,
    verifyGeneratedManifest: false,
    now: changes.now ?? f.now,
  });
}

async function recommitAndRestamp(f: Fixture) {
  execFileSync("git", ["-C", f.root, "add", "drizzle/0022_cold_spirit.sql"]);
  execFileSync("git", ["-C", f.root, "commit", "--quiet", "-m", "mutated migration"]);
  f.sourceSha = execFileSync("git", ["-C", f.root, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await writeFile(path.join(f.root, "dist/server/index.js"), "export default { fetch(){ return new Response('" + f.sourceSha + "') } };\n");
  f.packageArchive();
  const archiveSha = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
  f.evidence.release.sourceSha = f.sourceSha;
  f.evidence.release.workerSha = f.sourceSha;
  f.evidence.release.artifactSha256 = archiveSha;
  f.now = Date.now();
  f.evidence.observedAt = new Date(f.now).toISOString();
}

test("existing-site-code-only aprueba únicamente fuente, esquema base y TAR exactos", async () => {
  const f = await fixture();
  const candidateMigrations = MCP_SCHEMA_MANIFEST.sourceMigrations.filter(file => Number(file.slice(0, 4)) > 21);
  try {
    const result = await run(f);
    assert.equal(result.status, "approved_for_existing_site_code_only_prepublication");
    assert.equal(result.installedManifestVersion, 21);
    assert.equal(result.candidateManifestVersion, MCP_SCHEMA_MANIFEST.version);
    assert.deepEqual(result.pendingMigrations, candidateMigrations);
    const expectedAdditiveStatements = MCP_SCHEMA_MANIFEST.steps
      .filter(step => Number(step.file.slice(0, 4)) > 21)
      .length;
    assert.equal(result.additiveStatements, expectedAdditiveStatements);
    assert.equal(result.databaseChangesApplied, false);
    const optionalAccess = structuredClone(f.evidence);
    delete (optionalAccess.site.access.users[0] as { pending?: boolean }).pending;
    delete (optionalAccess.site.access.users[0] as { external?: boolean }).external;
    assert.equal((await run(f, { evidence: optionalAccess })).status, result.status);
  } finally { await f.cleanup(); }
});

test("el gate admite visitantes Viewer solo cuando cada uno tiene una membresía personal registrada", async () => {
  const invitedViewer = { mode: "custom", policyMode: "custom", users: [{ role: "owner", pending: false, external: false }], groups: 0, workspaceGroups: 0, tenantGroups: 0, externalVisitors: 1, applicationMembers: 1 };
  assert.equal(validatePrivateSiteAudience(invitedViewer, ["app_users"]), true);
  assert.equal(validatePrivateSiteAudience({ ...invitedViewer, users: [{ role: "owner", pending: null, external: null }] }, ["app_users"]), true);
  assert.equal(validatePrivateSiteAudience({ ...invitedViewer, users: [{ role: "owner" }] }, ["app_users"]), true);
  assert.throws(() => validatePrivateSiteAudience({ ...invitedViewer, applicationMembers: 0 }, ["app_users"]), /visitantes externos de solo lectura no coinciden/);
  assert.throws(() => validatePrivateSiteAudience(invitedViewer, []), /tabla de membresías personales instalada/);
  assert.throws(() => validatePrivateSiteAudience({ ...invitedViewer, users: [{ role: "owner", pending: false, external: true }] }, ["app_users"]), /únicamente al propietario/);
  assert.throws(() => validatePrivateSiteAudience({ ...invitedViewer, users: [{ role: "owner", pending: true, external: false }] }, ["app_users"]), /únicamente al propietario/);
  assert.throws(() => validatePrivateSiteAudience({ ...invitedViewer, users: [...invitedViewer.users, { role: "editor", pending: false, external: false }] }, ["app_users"]), /únicamente al propietario/);
  assert.throws(() => validatePrivateSiteAudience({ ...invitedViewer, groups: 1 }, ["app_users"]), /grupos de espacio de trabajo/);
});

test("el diagnóstico autenticado completo resuelve nombres omitidos por el resumen D1", () => {
  const partialOverview = { tables: ["mcp_schema_installation"] };
  const authenticatedInspection = { compatible: true, ready: true, conflicts: [], objectsToAdd: [] };
  assert.equal(validateAuthenticatedSchemaEvidence(partialOverview, authenticatedInspection), true);
  assert.throws(() => validateAuthenticatedSchemaEvidence(partialOverview, { ...authenticatedInspection, objectsToAdd: [{ name: "pending" }] }), /todos los objetos del manifiesto/);
  const exactPendingPlan = { compatible: true, ready: false, conflicts: [], objectsToAdd: [{ kind: "create", name: "home_user_preferences" }] };
  assert.equal(validateAuthenticatedSchemaEvidence(partialOverview, exactPendingPlan, [{ kind: "create", name: "home_user_preferences" }]), true);
  assert.throws(() => validateAuthenticatedSchemaEvidence(partialOverview, exactPendingPlan, [{ kind: "create", name: "other_table" }]), /exactamente la cadena aditiva pendiente/);
  assert.throws(() => validateAuthenticatedSchemaEvidence(partialOverview, { ...exactPendingPlan, ready: true }, [{ kind: "create", name: "home_user_preferences" }]), /exactamente la cadena aditiva pendiente/);
  assert.throws(() => validateAuthenticatedSchemaEvidence({ tables: [] }, authenticatedInspection), /marcador MCP/);
});

test("la transición publicada con esquema pendiente solo pasa si el pin conserva el baseline y MCP sigue cerrado", async () => {
  const f = await fixture();
  try {
    const baselineSha = f.evidence.site.currentSourceSha;
    f.evidence.site.currentSourceSha = f.schemaCandidateSha;
    f.evidence.site.currentVersion = 88;
    f.evidence.site.latestVersion = 88;
    f.evidence.site.unpublishedVersions = [];
    f.evidence.site.releasePin = baselineSha;
    f.evidence.site.pinnedReleaseSourceSha = baselineSha;
    f.evidence.site.pinnedReleaseVersion = 87;
    f.evidence.site.pinnedReleaseDeploymentStatus = "succeeded";
    f.evidence.runtimeConfiguration.releaseMatches = false;
    f.evidence.runtimeConfiguration.businessWritesEnabled = false;
    const pending = MCP_SCHEMA_MANIFEST.steps.filter(step => Number(step.file.slice(0, 4)) > 21)
      .map(step => ({ kind: step.kind, name: step.kind === "create" ? step.name : `${step.table}.${step.column}` }));
    f.evidence.compatibility = { checkedAgainstVersion: 88, manifestVersion: MCP_SCHEMA_MANIFEST.version, compatible: true, ready: false, conflicts: [], objectsToAdd: pending };
    f.evidence.observedAt = new Date(Date.now()).toISOString();

    const result = await run(f);
    assert.equal(result.status, "approved_for_existing_site_staged_schema_prepublication");
    assert.equal(result.stagedSchemaPublication, true);
    assert.equal(result.installedManifestVersion, 21);
    assert.equal(result.candidateManifestVersion, MCP_SCHEMA_MANIFEST.version);
    assert.equal(result.databaseChangesApplied, false);

    const writesEnabled = structuredClone(f.evidence);
    writesEnabled.runtimeConfiguration.businessWritesEnabled = true;
    await assert.rejects(() => run(f, { evidence: writesEnabled }), /MCP confirma que las escrituras siguen cerradas/);

    const wrongPin = structuredClone(f.evidence);
    wrongPin.site.pinnedReleaseDeploymentStatus = "pending";
    await assert.rejects(() => run(f, { evidence: wrongPin }), /versión guardada y desplegada verificable/);

    const wrongPlan = structuredClone(f.evidence);
    wrongPlan.compatibility.objectsToAdd = [{ kind: "create", name: "unexpected_table" }];
    await assert.rejects(() => run(f, { evidence: wrongPlan }), /exactamente la cadena aditiva pendiente/);
  } finally { await f.cleanup(); }
});

test("el gate reconcilia intentos fallidos terminales y rechaza deployments aún activos", async () => {
  const f = await fixture();
  try {
    const original = f.evidence.site.unpublishedVersions[0];
    const savedSha = original.sourceSha;
    f.evidence.site.currentVersion = 86;
    f.evidence.site.latestVersion = 88;
    f.evidence.compatibility.checkedAgainstVersion = 86;
    f.evidence.site.unpublishedVersions = [
      { version: 87, sourceSha: savedSha, deploymentId: "terminal-failed-attempt", deploymentStatus: "failed" },
      { version: 88, sourceSha: f.sourceSha, deploymentId: null, deploymentStatus: "not_attempted" },
    ];
    assert.equal((await run(f)).status, "approved_for_existing_site_code_only_prepublication");

    const pending = structuredClone(f.evidence);
    pending.site.unpublishedVersions[0].deploymentStatus = "building";
    await assert.rejects(() => run(f, { evidence: pending }), /versiones posteriores sin reconciliar o con deployments no terminales/);

    const ambiguous = structuredClone(f.evidence);
    ambiguous.site.unpublishedVersions[0].deploymentId = null;
    await assert.rejects(() => run(f, { evidence: ambiguous }), /versiones posteriores sin reconciliar o con deployments no terminales/);
  } finally { await f.cleanup(); }
});

test("v84 conserva sus lecturas y filas al instalar v20/v21 sobre D1 sintética v19", async () => {
  const db = syntheticDatabase(19);
  try {
    const stamp = "2026-12-09T12:00:00.000Z";
    db.sqlite.prepare("UPDATE mcp_schema_installation SET manifest_version=19,manifest_digest=? WHERE id=1").run("b".repeat(64));
    db.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-account", "synthetic-owner", "Synthetic account", "bank", 100_000, "2026-12-01", stamp, stamp);
    db.sqlite.prepare("INSERT INTO finance_categories(id,owner_id,name,kind,created_at,updated_at) VALUES(?,?,?,?,?,?)").run("synthetic-category", "synthetic-owner", "Synthetic category", "expense", stamp, stamp);
    db.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("synthetic-transaction", "synthetic-owner", "expense", "synthetic-account", 30_000, "2026-12-09", "confirmed", "synthetic-category", "Synthetic transition", stamp, stamp);
    const before = db.sqlite.prepare("SELECT id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,fee_minor,fee_category_id,recharge_tax_minor,description FROM finance_transactions WHERE id=?").get("synthetic-transaction");
    const beforeTotal = db.sqlite.prepare("SELECT SUM(amount_minor) AS total FROM finance_transactions WHERE owner_id=? AND type='expense' AND status='confirmed'").get("synthetic-owner")?.total;
    const beforeAudits = db.sqlite.prepare("SELECT COUNT(*) AS total FROM audit_log WHERE owner_id=?").get("synthetic-owner")?.total;
    db.sqlite.exec(await readFile(path.join(sourceRoot, "drizzle/0020_warm_praxagora.sql"), "utf8"));
    db.sqlite.exec(await readFile(path.join(sourceRoot, "drizzle/0021_brave_iron_patriot.sql"), "utf8"));
    const after = db.sqlite.prepare("SELECT id,owner_id,type,account_id,amount_minor,occurred_on,status,category_id,fee_minor,fee_category_id,recharge_tax_minor,description FROM finance_transactions WHERE id=?").get("synthetic-transaction");
    assert.deepEqual(after, before, "las columnas originales leídas por v84 conservan la fila bancaria");
    assert.equal(db.sqlite.prepare("SELECT SUM(amount_minor) AS total FROM finance_transactions WHERE owner_id=? AND type='expense' AND status='confirmed'").get("synthetic-owner")?.total, beforeTotal);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS total FROM audit_log WHERE owner_id=?").get("synthetic-owner")?.total, beforeAudits);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS total FROM finance_transaction_distributions").get()?.total, 0);
    assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS total FROM mcp_stage_finance_transaction_distributions").get()?.total, 0);
    assert.ok(db.sqlite.prepare("PRAGMA table_info(finance_transactions)").all().some(column => column["name"] === "distribution_revision"));
    assert.ok(db.sqlite.prepare("PRAGMA table_info(mcp_stage_finance_transactions)").all().some(column => column["name"] === "distribution_revision"));
    assert.equal(db.sqlite.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    assert.equal(db.sqlite.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally { db.close(); }
});

test("la lectura de conciliación de Compras sigue compatible con el esquema publicado v19", async () => {
  const db = syntheticDatabase(19);
  try {
    const stamp = "2026-12-09T12:00:00.000Z";
    db.sqlite.prepare("INSERT INTO finance_accounts(id,owner_id,name,type,opening_balance_minor,opening_balance_date,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("synthetic-account", "synthetic-owner", "Synthetic account", "bank", 100_000, "2026-12-01", stamp, stamp);
    db.sqlite.prepare("INSERT INTO finance_transactions(id,owner_id,type,account_id,amount_minor,occurred_on,status,description,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run("synthetic-transaction", "synthetic-owner", "expense", "synthetic-account", 2_000, "2026-12-09", "confirmed", "Synthetic transition", stamp, stamp);
    db.sqlite.prepare("INSERT INTO shopping_receipts(id,owner_id,fingerprint,fingerprint_strength,status,currency,total_minor,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)").run("synthetic-receipt", "synthetic-owner", "synthetic-fingerprint", "strong", "pending", "DOP", 2_000, stamp, stamp);
    db.sqlite.prepare("INSERT INTO shopping_finance_links(id,owner_id,receipt_id,transaction_id,amount_minor,created_at) VALUES(?,?,?,?,?,?)").run("synthetic-link", "synthetic-owner", "synthetic-receipt", "synthetic-transaction", 2_000, stamp);
    assert.ok(!db.sqlite.prepare("PRAGMA table_info(finance_transactions)").all().some(column => column["name"] === "distribution_revision"));
    const reads = createMcpReadService(db.database, { userId: "synthetic-owner", email: "owner@example.test", fullName: "Synthetic owner" });
    const result = await reads.getShoppingReconciliation({ receipt_id: "synthetic-receipt" }) as { distributionProposal: { eligible: boolean; distributionRevision: string | null; createsFinanceTransaction: boolean }; reconciliation: { linkedPaidMinor: number } };
    assert.equal(result.distributionProposal.eligible, false);
    assert.equal(result.distributionProposal.distributionRevision, null);
    assert.equal(result.distributionProposal.createsFinanceTransaction, false);
    assert.equal(result.reconciliation.linkedPaidMinor, 2_000);
  } finally { db.close(); }
});

test("la misma candidata rechaza usuarios internos extra y visitantes externos sin membresía", async () => {
  const f = await fixture();
  try {
    const mutators: Array<(evidence: ExistingEvidence) => void> = [
      evidence => { evidence.site.status = "suspended"; },
      evidence => { evidence.site.currentUserRole = "editor"; },
      evidence => { evidence.site.access.users.push({ role: "viewer", pending: false, external: false }); },
      evidence => { evidence.site.access.externalVisitors = 1; },
      evidence => { evidence.site.access.groups = 1; },
      evidence => { evidence.site.releasePin = "f".repeat(40); },
    ];
    for (const mutate of mutators) {
      const evidence = structuredClone(f.evidence); mutate(evidence);
      await assert.rejects(() => run(f, { evidence }), /Site|audiencia|owner-only|externos|propietario|pin del release|pin anterior/);
    }
  } finally { await f.cleanup(); }
});

test("el gate falla cerrado si la identidad privada de runtime no coincide con el Site", async () => {
  const f = await fixture();
  try {
    const evidence = structuredClone(f.evidence);
    evidence.runtimeConfiguration.siteProjectIdMatchesSite = false;
    await assert.rejects(() => run(f, { evidence }), /MCP_SITE_PROJECT_ID no está verificada/);
    const missing = structuredClone(f.evidence) as Partial<ExistingEvidence>;
    delete missing.runtimeConfiguration;
    await assert.rejects(() => run(f, { evidence: missing as ExistingEvidence }), /MCP_SITE_PROJECT_ID no está verificada/);
  } finally { await f.cleanup(); }
});

test("la identidad del Site acepta solo comparación oficial o escritura y readback en la misma revisión", async () => {
  const f = await fixture();
  try {
    const comparator = structuredClone(f.evidence);
    comparator.runtimeConfiguration.identityProof = {
      method: "official-same-site-comparator",
      scope: "same-site",
      source: "MCP_SITE_PROJECT_ID",
      target: "canonical-site-project-id",
      result: "match",
    };
    assert.equal((await run(f, { evidence: comparator })).status, "approved_for_existing_site_code_only_prepublication");

    const failures = [
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.readbackRevision = 34; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.currentRevision = 34; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.target = "unverified-value"; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.present = false; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.markedSensitive = false; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.redacted = false; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.writeSucceeded = false; },
      (evidence: ExistingEvidence) => { evidence.runtimeConfiguration.identityProof.readbackSucceeded = false; },
    ];
    for (const mutate of failures) {
      const evidence = structuredClone(f.evidence);
      mutate(evidence);
      await assert.rejects(() => run(f, { evidence }), /MCP_SITE_PROJECT_ID no está verificada/);
    }

    const bareBoolean = structuredClone(f.evidence);
    delete (bareBoolean.runtimeConfiguration as { identityProof?: Record<string, unknown> }).identityProof;
    await assert.rejects(() => run(f, { evidence: bareBoolean }), /MCP_SITE_PROJECT_ID no está verificada/);
  } finally { await f.cleanup(); }
});

test("la evidencia caducada, un binding distinto o un esquema incompatible bloquean la publicación", async () => {
  const f = await fixture();
  try {
    const stale = structuredClone(f.evidence); stale.observedAt = new Date(f.now - 16 * 60_000).toISOString();
    await assert.rejects(() => run(f, { evidence: stale }), /vencida/);
    const wrongBinding = structuredClone(f.evidence); wrongBinding.database.binding = "OTHER";
    await assert.rejects(() => run(f, { evidence: wrongBinding }), /binding/);
    const conflict = structuredClone(f.evidence); conflict.compatibility.conflicts = [{ name: "synthetic" }];
    await assert.rejects(() => run(f, { evidence: conflict }), /diagnóstico autenticado/);
    const wrongVersion = structuredClone(f.evidence); wrongVersion.database.installationMarker.manifestVersion = 20; wrongVersion.compatibility.manifestVersion = 20;
    await assert.rejects(() => run(f, { evidence: wrongVersion }), /manifiesto publicado no acredita la versión/);
    const wrongInstalledDigest = structuredClone(f.evidence); wrongInstalledDigest.database.installationMarker.manifestDigest = "b".repeat(64);
    await assert.rejects(() => run(f, { evidence: wrongInstalledDigest }), /digest del manifiesto instalado/);
    const wrongDigest = structuredClone(f.evidence); wrongDigest.candidateManifest.digest = "0".repeat(64);
    await assert.rejects(() => run(f, { evidence: wrongDigest }), /manifiesto candidato/);
  } finally { await f.cleanup(); }
});

test("una migración destructiva, alterada o fuera del manifiesto no puede aprobarse", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, "drizzle/0022_cold_spirit.sql"), "DROP TABLE finance_transactions;\n");
    await recommitAndRestamp(f);
    await assert.rejects(() => run(f), /no estructural|no coincide exactamente/);
  } finally { await f.cleanup(); }
});

test("el artefacto no puede incorporar SQL, respaldos, secretos ni una ficha Site distinta", async () => {
  const f = await fixture();
  try {
    await mkdir(path.join(f.root, "dist/.openai/drizzle"), { recursive: true });
    await writeFile(path.join(f.root, "dist/.openai/drizzle/9999.sql"), "DROP TABLE synthetic;");
    f.packageArchive();
    await assert.rejects(() => run(f), /SQL, migraciones, respaldos o configuración privada/);
  } finally { await f.cleanup(); }
});

test("el empaquetador oficial puede normalizar solo el formato de la ficha mínima Sites", async () => {
  const f = await fixture();
  try {
    const hosting = JSON.parse(await readFile(path.join(f.root, ".openai/hosting.json"), "utf8"));
    await writeFile(path.join(f.root, "dist/.openai/hosting.json"), JSON.stringify(hosting));
    f.packageArchive();
    f.evidence.release.artifactSha256 = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
    const result = await run(f);
    assert.equal(result.status, "approved_for_existing_site_code_only_prepublication");

    hosting.project_id = "synthetic-other-site";
    await writeFile(path.join(f.root, "dist/.openai/hosting.json"), JSON.stringify(hosting));
    f.packageArchive();
    f.evidence.release.artifactSha256 = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
    await assert.rejects(() => run(f), /no identifica el mismo Site y binding/);
  } finally { await f.cleanup(); }
});

test("el gate detecta credenciales que quedaron dentro del contenido compilado", async () => {
  const f = await fixture();
  try {
    const simulatedCredential = "Bearer " + "synthetic-".repeat(3) + "credential";
    await mkdir(path.join(f.root, "dist/assets"), { recursive: true });
    const binary = path.join(f.root, "dist/assets/runtime-metadata.bin");
    await writeFile(binary, Buffer.from(simulatedCredential, "utf8"));
    f.packageArchive();
    f.evidence.release.artifactSha256 = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
    await assert.rejects(() => run(f), /credencial o dato privado detectable/i);

    await rm(binary);
    await writeFile(path.join(f.root, "dist/server/runtime-metadata.js"), "export const project = 'appgprj_" + "a".repeat(32) + "';\n");
    f.packageArchive();
    f.evidence.release.artifactSha256 = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
    await assert.rejects(() => run(f), /credencial o dato privado detectable/i);

    await rm(path.join(f.root, "dist/server/runtime-metadata.js"));
    await writeFile(path.join(f.root, "dist/server/application-metadata.js.map"), JSON.stringify({ version: 3, sources: ["../src/app.ts"], sourcesContent: ["export const contact = 'owner@example.test';"], names: [], mappings: "" }));
    f.packageArchive();
    f.evidence.release.artifactSha256 = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
    await assert.rejects(() => run(f), /credencial o dato privado detectable/i);

    await writeFile(path.join(f.root, "dist/server/application-metadata.js.map"), JSON.stringify({ version: 3, sources: ["../../node_modules/sample/src/license.js"], sourcesContent: ["// MIT License, author@example.test"], names: [], mappings: "" }));
    f.packageArchive();
    f.evidence.release.artifactSha256 = createHash("sha256").update(await readFile(f.archivePath)).digest("hex");
    assert.equal((await run(f)).status, "approved_for_existing_site_code_only_prepublication");
  } finally { await f.cleanup(); }
});

test("el artefacto y el Worker deben llevar el SHA exacto y el contenido de dist", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, "dist/server/index.js"), "export default { fetch(){ return new Response('wrong-sha') } };\n");
    f.packageArchive();
    await assert.rejects(() => run(f), /no contiene el SHA completo/);
    await writeFile(path.join(f.root, "dist/server/index.js"), "export default { fetch(){ return new Response('" + f.sourceSha + "') } };\n");
    f.packageArchive();
    const mismatched = structuredClone(f.evidence); mismatched.release.artifactSha256 = "0".repeat(64);
    await assert.rejects(() => run(f, { evidence: mismatched }), /no corresponden exactamente/);
  } finally { await f.cleanup(); }
});

test("un árbol sin guardar o un modo de instalación nueva rechaza el gate existente", async () => {
  const f = await fixture();
  try {
    await writeFile(path.join(f.root, ".openai/site-build.json"), JSON.stringify({ d1Migrations: "native" }));
    await assert.rejects(() => run(f), /no está configurada/);
    await writeFile(path.join(f.root, ".openai/site-build.json"), JSON.stringify({ d1Migrations: "existing-site-code-only" }));
    await assert.rejects(() => run(f), /cambios sin guardar/);
  } finally { await f.cleanup(); }
});

test("el contrato fijo del instalador rechaza campos SQL arbitrarios", async () => {
  const route = await readFile(path.join(sourceRoot, "app/api/admin/mcp-schema/route.ts"), "utf8");
  const http = await readFile(path.join(sourceRoot, "lib/mcp/schema/installer-http.ts"), "utf8");
  const installer = await readFile(path.join(sourceRoot, "lib/mcp/schema/installer.ts"), "utf8");
  assert.equal(assertFixedAuthenticatedInstallerContract({ route, http, installer }), true);
  await assert.rejects(async () => assertFixedAuthenticatedInstallerContract({ route, http: http.replace("}).strict();", ", sql: z.string() });"), installer }), /acepta SQL/);
});

test("verify:hosting mantiene fail-closed para una instalación nueva y conserva 0008/0010", async () => {
  const result = inspectHostingMigrations(path.join(sourceRoot, "drizzle"));
  assert.equal(result.status, "blocked_non_schema_migrations");
  assert.ok(result.findings.some(item => item.file === "0008_mcp_proposal_engine.sql"));
  assert.ok(result.findings.some(item => item.file === "0010_mcp_hardening.sql"));
  assert.ok(result.findings.every(item => item.operation !== "CREATE" && item.operation !== "ALTER"));
});
