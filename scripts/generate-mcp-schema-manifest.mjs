import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { hostingStatements } from "./hosting-migration-audit.mjs";
import { projectSitesMigration } from "./sites-migration-projection.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "lib/mcp/schema/manifest.generated.ts");
const files = readdirSync(join(root, "drizzle")).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort();
const sourceFiles = files.filter(file => Number(file.slice(0, 4)) >= 8);
const safeColumnAdds = new Set([
  "finance_transactions.obligation_coverage_snapshot",
  "mcp_stage_finance_transactions.obligation_coverage_snapshot",
  "mcp_plan_audit.metrics",
  "mcp_installation.metadata_version",
  "finance_obligations.income_payment_mode",
  "finance_obligations.expense_payment_mode",
  "finance_obligations.stopped_from_month",
  "finance_obligations.income_reliable",
  "finance_obligations.concept_id",
  "finance_obligations.budget_coverage_scope",
  "mcp_stage_finance_obligations.income_payment_mode",
  "mcp_stage_finance_obligations.expense_payment_mode",
  "mcp_stage_finance_obligations.stopped_from_month",
  "mcp_stage_finance_obligations.income_reliable",
  "mcp_stage_finance_obligations.concept_id",
  "mcp_stage_finance_obligations.budget_coverage_scope",
  "finance_settings.recharge_tax_rate_bps",
  "finance_transactions.recharge_tax_minor",
  "mcp_stage_finance_settings.recharge_tax_rate_bps",
  "mcp_stage_finance_transactions.recharge_tax_minor",
  "finance_concepts.active",
  "mcp_stage_finance_concepts.active",
  "home_tasks.estimated_expense_minor",
  "home_tasks.expense_category_id",
  "home_tasks.expense_concept_id",
  "home_tasks.expense_adjustment_pending",
  "mcp_stage_home_tasks.estimated_expense_minor",
  "mcp_stage_home_tasks.expense_category_id",
  "mcp_stage_home_tasks.expense_concept_id",
  "mcp_stage_home_tasks.expense_adjustment_pending",
  "home_tasks.finance_space_id",
  "mcp_stage_home_tasks.finance_space_id",
  "finance_transactions.concept_id",
  "finance_transactions.detail",
  "finance_transactions.concept_review_status",
  "mcp_stage_finance_transactions.concept_id",
  "mcp_stage_finance_transactions.detail",
  "mcp_stage_finance_transactions.concept_review_status",
  "finance_transactions.distribution_revision",
  "mcp_stage_finance_transactions.distribution_revision",
  "finance_transactions.source_account_name_snapshot",
  "finance_transactions.source_bank_name_snapshot",
  "finance_transactions.source_bank_id_snapshot",
  "finance_transactions.destination_account_name_snapshot",
  "finance_transactions.destination_bank_name_snapshot",
  "finance_transactions.destination_bank_id_snapshot",
  "finance_transactions.transfer_fee_rate_bps_snapshot",
  "finance_transactions.transfer_fee_surcharge_minor_snapshot",
  "mcp_stage_finance_transactions.source_account_name_snapshot",
  "mcp_stage_finance_transactions.source_bank_name_snapshot",
  "mcp_stage_finance_transactions.source_bank_id_snapshot",
  "mcp_stage_finance_transactions.destination_account_name_snapshot",
  "mcp_stage_finance_transactions.destination_bank_name_snapshot",
  "mcp_stage_finance_transactions.destination_bank_id_snapshot",
  "mcp_stage_finance_transactions.transfer_fee_rate_bps_snapshot",
  "mcp_stage_finance_transactions.transfer_fee_surcharge_minor_snapshot",
  "finance_obligations.space_id",
  "mcp_stage_finance_obligations.space_id",
  "finance_goals.space_id",
  "mcp_stage_finance_goals.space_id",
  "finance_budgets.concept_id",
  "finance_budgets.source_task_id",
  "finance_accounts.bank_id",
  "finance_accounts.holder_name",
  "finance_accounts.holder_identification",
  "finance_accounts.account_number",
  "finance_accounts.account_type",
  "finance_accounts.safety_buffer_minor",
  "mcp_stage_finance_accounts.safety_buffer_minor",
  "finance_budgets.space_id",
  "finance_budgets.allocation_detail",
  "mcp_stage_finance_budgets.allocation_detail",
  "mcp_stage_finance_budgets.concept_id",
  "mcp_stage_finance_budgets.source_task_id",
  "mcp_stage_finance_accounts.bank_id",
  "mcp_stage_finance_accounts.holder_name",
  "mcp_stage_finance_accounts.holder_identification",
  "mcp_stage_finance_accounts.account_number",
  "mcp_stage_finance_accounts.account_type",
  "mcp_stage_finance_budgets.space_id",
  "privacy_authenticators.sign_count",
  "shopping_lists.planned_for",
  "mcp_stage_shopping_lists.planned_for",
]);

function sourceStatements(omit = new Set(), maxVersion = Infinity) {
  const all = [];
  for (const file of files) {
    if (Number(file.slice(0, 4)) > maxVersion) continue;
    const original = readFileSync(join(root, "drizzle", file), "utf8");
    const source = Number(file.slice(0, 4)) >= 8 ? projectSitesMigration(file, original).sql : original;
    for (const item of hostingStatements(source).filter(statement => statement.schemaOnly)) {
      const clean = item.sql.replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "").trim();
      const add = clean.match(/^ALTER\s+TABLE\s+`?([a-z_]+)`?\s+ADD(?:\s+COLUMN)?\s+`?([a-z_]+)`?/i);
      if (add) {
        const key = `${add[1]}.${add[2]}`;
        if (Number(file.slice(0, 4)) >= 8 && !safeColumnAdds.has(key)) throw Error(`Unreviewed MCP schema alteration: ${key}`);
        if (omit.has(key)) continue;
      }
      all.push({ file, sql: item.sql.trim().replace(/;\s*$/, "") });
    }
  }
  return all;
}

function databaseFor(omit, maxVersion = Infinity) {
  const database = new DatabaseSync(":memory:");
  for (const step of sourceStatements(omit, maxVersion)) database.exec(step.sql);
  return database;
}

function payloadFor(version) {
  const migrations = sourceFiles.filter(file => Number(file.slice(0, 4)) <= version);
  const steps = sourceStatements(new Set(), version).filter(step => Number(step.file.slice(0, 4)) >= 8).map(({ file, sql }) => {
    const clean = sql.replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "").trim();
    const create = clean.match(/^CREATE\s+(?:UNIQUE\s+)?(TABLE|INDEX|TRIGGER)\s+`?([a-z_]+)`?/i);
    if (create) {
      const kind = create[1];
      const name = create[2];
      return { file, kind: "create", objectType: kind.toLowerCase(), name, sql: clean.replace(/^(CREATE\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|TRIGGER))\s+/i, "$1 IF NOT EXISTS ") };
    }
    const add = clean.match(/^ALTER\s+TABLE\s+`?([a-z_]+)`?\s+ADD(?:\s+COLUMN)?\s+`?([a-z_]+)`?/i);
    if (add) return { file, kind: "add_column", table: add[1], column: add[2], sql: clean };
    throw Error(`Unsupported schema operation in ${file}: ${clean.slice(0, 100)}`);
  });
  const objectKeys = new Map();
  for (const step of steps) if (step.kind === "create") objectKeys.set(step.name, step.objectType);
  const finalDb = databaseFor(new Set(), version);
  const additions = new Map();
  for (const step of steps) if (step.kind === "add_column") {
    const list = additions.get(step.table) || [];
    list.push(step.column);
    additions.set(step.table, list);
  }
  const objects = [...objectKeys].sort(([a], [b]) => a.localeCompare(b)).map(([name, type]) => {
    const row = finalDb.prepare("SELECT sql FROM sqlite_master WHERE type=? AND name=?").get(type, name);
    if (!row?.sql) throw Error(`Expected ${type} ${name} was not present in projected schema.`);
    const signatures = new Set([row.sql]);
    if (type === "table" && additions.has(name)) {
      const columns = additions.get(name);
      const omittedColumns = new Set(columns.map(column => `${name}.${column}`));
      const baselineDb = databaseFor(omittedColumns, version);
      const baselineRow = baselineDb.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(name);
      baselineDb.close();
      if (!baselineRow?.sql) throw Error(`Could not project baseline schema for ${name}.`);
      const tableAdditions = steps.filter(step => step.kind === "add_column" && step.table === name);
      for (let mask = 0; mask < (1 << columns.length); mask++) {
        const variant = new DatabaseSync(":memory:");
        variant.exec(baselineRow.sql);
        for (let index = 0; index < columns.length; index++) {
          if ((mask & (1 << index)) === 0) variant.exec(tableAdditions[index].sql);
        }
        const variantRow = variant.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(name);
        variant.close();
        if (!variantRow?.sql) throw Error(`Could not project compatible variant for ${name}.`);
        signatures.add(variantRow.sql);
      }
    }
    const expectedColumnInfo = type === "table" && additions.has(name)
      ? finalDb.prepare(`PRAGMA table_info(${JSON.stringify(name)})`).all().filter(column => additions.get(name).includes(column.name))
        .map(({ name: column, type: columnType, notnull, dflt_value, pk }) => ({ name: column, type: columnType, notnull, defaultValue: dflt_value, primaryKey: pk }))
      : [];
    const columns = type === "table"
      ? finalDb.prepare(`PRAGMA table_info(${JSON.stringify(name)})`).all()
        .map(({ name: column, type: columnType, notnull, dflt_value, pk }) => ({ name: column, type: columnType, notnull, defaultValue: dflt_value, primaryKey: pk }))
      : [];
    return { name, type, signatures: [...signatures], columns, additiveColumns: expectedColumnInfo };
  });
  const columnTargets = [...additions].filter(([table]) => !objectKeys.has(table)).sort(([a], [b]) => a.localeCompare(b)).map(([table, additive]) => ({
    table,
    columns: finalDb.prepare(`PRAGMA table_info(${JSON.stringify(table)})`).all()
      .map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, defaultValue: dflt_value, primaryKey: pk, additive: additive.includes(name) })),
  }));
  finalDb.close();
  return { version: Math.max(...migrations.map(file => Number(file.slice(0, 4))), 0), sourceMigrations: migrations, steps, objects, columnTargets };
}

const versions = [...new Set(sourceFiles.map(file => Number(file.slice(0, 4))))].sort((a,b) => a-b);
const payload = payloadFor(Math.max(...versions));
const digest = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
const prefixDigests = Object.fromEntries(versions.map(version => [version, createHash("sha256").update(JSON.stringify(payloadFor(version))).digest("hex")]));
const content = `// Generated by scripts/generate-mcp-schema-manifest.mjs. Do not edit by hand.\nexport const MCP_SCHEMA_MANIFEST = ${JSON.stringify({ ...payload, digest }, null, 2)} as const;\nexport const MCP_SCHEMA_PREFIX_DIGESTS = ${JSON.stringify(prefixDigests, null, 2)} as const;\n`;
if (process.argv.includes("--check")) {
  const current = readFileSync(output, "utf8");
  if (current !== content) throw Error("The checked-in MCP schema manifest is stale; regenerate it from reviewed migrations.");
  console.log(JSON.stringify({ status: "passed", manifestVersion: payload.version, digest, steps: payload.steps.length, objects: payload.objects.length, sourceMigrations: sourceFiles }));
} else {
  writeFileSync(output, content);
  console.log(JSON.stringify({ status: "generated", manifestVersion: payload.version, digest, steps: payload.steps.length, objects: payload.objects.length, output, prefixVersions: versions.length }));
}
