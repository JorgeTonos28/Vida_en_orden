import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { hostingStatements } from "./hosting-migration-audit.mjs";
import { projectSitesMigration } from "./sites-migration-projection.mjs";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const migrationFiles = (directory) => readdirSync(directory).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();

const safeRepeatableColumns = new Set([
  "finance_transactions.obligation_coverage_snapshot",
  "mcp_stage_finance_transactions.obligation_coverage_snapshot",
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
]);

export function filterVerifiedAdditions(sql, columns) {
  const retained = [];
  const skippedColumns = [];
  for (const item of hostingStatements(sql)) {
    const clean = item.sql.replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "").trim();
    const addColumn = clean.match(/^ALTER\s+TABLE\s+`?([a-z_]+)`?\s+ADD(?:\s+COLUMN)?\s+`?([a-z_]+)`?/i);
    if (addColumn) {
      const key = `${addColumn[1]}.${addColumn[2]}`;
      if (safeRepeatableColumns.has(key) && (columns?.[addColumn[1]] || []).includes(addColumn[2])) {
        skippedColumns.push({ table: addColumn[1], column: addColumn[2], reason: "verified_present" });
        continue;
      }
    }
    retained.push(item.sql.replace(/(?:^|\n)\s*--> statement-breakpoint\s*(?:\n|$)/g, "\n").trim().replace(/;\s*$/, ""));
  }
  return { sql: retained.length ? `${retained.join(";\n--> statement-breakpoint\n")};\n` : "", skippedColumns };
}

/**
 * Build a dry-run, versioned migration chain for a legacy personal Site.
 * It consumes only an attested read-only ledger/schema manifest and canonical
 * reviewed migration SQL. It never applies SQL or edits the supplied ledger.
 */
export function planSitesUpgrade({ directory, lineage, ledger, columns }) {
  if (lineage !== "sites-phase2") throw new Error("Only the verified Sites phase-2 lineage is supported.");
  if (!Array.isArray(ledger) || !ledger.length) throw new Error("A complete native D1 migration ledger is required.");
  const ordered = [...ledger].sort((a, b) => Number(a.id) - Number(b.id));
  const names = new Set();
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index];
    if (!Number.isInteger(Number(entry.id)) || Number(entry.id) !== index + 1 || typeof entry.name !== "string" || !entry.name || names.has(entry.name)) {
      throw new Error("The migration ledger is not a unique contiguous native sequence; no plan was produced.");
    }
    names.add(entry.name);
  }
  if (ordered.some((entry) => /^000[8-9]_mcp_|^001[0-3]_mcp_/.test(entry.name))) {
    throw new Error("The ledger already contains GitHub MCP migrations; use its canonical migration lineage instead.");
  }
  const obligationColumns = new Set(columns?.finance_obligations || []);
  if (!["income_payment_mode", "expense_payment_mode", "stopped_from_month"].every((column) => obligationColumns.has(column))) {
    throw new Error("The current Site obligation columns are not fully attested; refusing to replay a conflicting migration.");
  }

  const nextId = Number(ordered.at(-1).id) + 1;
  const files = migrationFiles(directory).filter((file) => Number(file.slice(0, 4)) >= 8);
  const canonicalNames = files.map((file) => file.slice(5, -4));
  const migrations = [];
  const skippedColumns = [];
  const removedOperations = [];
  for (const sourceFile of files) {
    const source = readFileSync(join(directory, sourceFile), "utf8");
    const projected = projectSitesMigration(sourceFile, source);
    const conditional = filterVerifiedAdditions(projected.sql, columns);
    skippedColumns.push(...conditional.skippedColumns.map((item) => ({ migration: sourceFile, ...item })));
    removedOperations.push(...projected.removed.map((item) => ({ migration: sourceFile, ...item })));
    const sql = conditional.sql;
    if (!sql) continue;
    const id = nextId + migrations.length;
    const suffix = sourceFile.slice(5, -4);
    const file = `${String(id).padStart(4, "0")}_sites_${suffix}.sql`;
    migrations.push({ id, file, basedOn: sourceFile, sql, sha256: sha256(sql), originalSha256: projected.originalSha256, projectedSha256: projected.projectedSha256 });
  }
  if (migrations.length !== files.length) throw new Error("The planned migration chain is incomplete.");
  return {
    status: "dry_run_only",
    lineage,
    ledgerBefore: ordered.map((entry) => ({ id: Number(entry.id), name: entry.name })),
    ledgerUnchanged: true,
    startsAt: nextId,
    migrations,
    skippedColumns,
    removedOperations,
    canonicalMigrationsUnchanged: canonicalNames,
    appliesSql: false,
    modifiesLedger: false,
  };
}
