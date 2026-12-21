import type { DomainDatabase } from "../../domain/context.ts";
import type { McpIdentity } from "../auth.ts";
import { BUSINESS_TABLES } from "../plans/tables.ts";
import { PlanError } from "../plans/types.ts";
import { MCP_SCHEMA_MANIFEST } from "./manifest.generated.ts";
import { normalizeSchemaSql } from "./sql-normalize.ts";
import { digest } from "../plans/canonical.ts";

type SchemaRow = { type: string; name: string; sql: string | null };
type ColumnRow = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };
type Conflict = { name: string; reason: string };
type MissingStep = { kind: "create" | "add_column"; name: string };
type Marker = { manifest_version: number; manifest_digest: string; installed_at: number; installed_by: string };

const maxD1BatchStatements = 2_000;
const maxConcurrentSchemaReads = 24;
const noStoreHeaders = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const objects = MCP_SCHEMA_MANIFEST.objects;

function sqlForStep(step: typeof MCP_SCHEMA_MANIFEST.steps[number]): string {
  if (step.kind === "create") return step.sql;
  return step.sql;
}

function sameColumnDefinition(actual: ColumnRow, expected: { name: string; type: string; notnull: number; defaultValue: string | null; primaryKey: number }) {
  return actual.name === expected.name
    && actual.type.trim().toLocaleLowerCase("en-US") === expected.type.trim().toLocaleLowerCase("en-US")
    && Number(actual.notnull) === Number(expected.notnull)
    && normalizeSchemaSql(actual.dflt_value) === normalizeSchemaSql(expected.defaultValue)
    && Number(actual.pk) === Number(expected.primaryKey);
}

async function tableColumns(database: DomainDatabase, name: string): Promise<ColumnRow[]> {
  if (!/^[a-z_]+$/.test(name)) throw new PlanError("schema_manifest_invalid", "El manifiesto contiene un identificador inválido.", 500);
  try {
    return (await database.prepare(`PRAGMA table_info("${name}")`).all<ColumnRow>()).results;
  } catch {
    throw new PlanError("schema_inspection_unavailable", "D1 no permitió inspeccionar la estructura requerida.", 503);
  }
}

async function readSchema(database: DomainDatabase): Promise<SchemaRow[]> {
  try {
    return (await database.prepare("SELECT type,name,sql FROM sqlite_master WHERE type IN ('table','index','trigger')").all<SchemaRow>()).results;
  } catch {
    throw new PlanError("schema_inspection_unavailable", "D1 no permitió inspeccionar sqlite_master.", 503);
  }
}

async function readMarker(database: DomainDatabase, rows: readonly SchemaRow[]): Promise<Marker | null> {
  if (!rows.some(row => row.type === "table" && row.name === "mcp_schema_installation")) return null;
  try {
    return await database.prepare("SELECT manifest_version,manifest_digest,installed_at,installed_by FROM mcp_schema_installation WHERE id=1").first<Marker>();
  } catch {
    throw new PlanError("schema_inspection_unavailable", "No se pudo leer el estado del instalador MCP.", 503);
  }
}

export type McpSchemaInspection = {
  compatible: boolean;
  ready: boolean;
  manifestVersion: number;
  manifestDigest: string;
  schemaDigest: string;
  missing: MissingStep[];
  conflicts: Conflict[];
  marker: Marker | null;
};

/** Read-only compatibility check. It never changes D1 or the migration ledger. */
export async function inspectMcpSchema(database: DomainDatabase): Promise<McpSchemaInspection> {
  const rows = await readSchema(database);
  const byName = new Map(rows.map(row => [row.name, row]));
  const conflicts: Conflict[] = [];
  const columnSnapshots = new Map<string, ColumnRow[]>();
  const columnTables = [...new Set([
    ...BUSINESS_TABLES.map(table => table.name),
    ...objects.filter(object => object.type === "table").map(object => object.name),
    ...MCP_SCHEMA_MANIFEST.columnTargets.map(target => target.table),
    ...MCP_SCHEMA_MANIFEST.steps.filter(step => step.kind === "add_column").map(step => step.table),
  ])].filter(name => byName.get(name)?.type === "table").sort();
  for (let start = 0; start < columnTables.length; start += maxConcurrentSchemaReads) {
    const snapshots = await Promise.all(columnTables.slice(start, start + maxConcurrentSchemaReads).map(async name => [name, await tableColumns(database, name)] as const));
    for (const [name, columns] of snapshots) columnSnapshots.set(name, columns);
  }
  // Tables created by the fixed additive manifest can be absent on an older
  // compatible Site until the owner-only installer applies the pending chain.
  // Core application tables outside this manifest remain strict prerequisites.
  const manifestCreatedTables = new Set<string>(MCP_SCHEMA_MANIFEST.steps
    .filter(step => step.kind === "create" && step.objectType === "table")
    .map(step => step.name));

  for (const table of BUSINESS_TABLES) {
    const row = byName.get(table.name);
    if (!row || row.type !== "table") {
      if (manifestCreatedTables.has(table.name)) continue;
      conflicts.push({ name: table.name, reason: "required_application_table_missing" });
      continue;
    }
    const info = columnSnapshots.get(table.name)!;
    const actual = new Set(info.map(column => column.name));
    const target = MCP_SCHEMA_MANIFEST.columnTargets.find(item => item.table === table.name);
    const manifestTable = objects.find(item => item.type === "table" && item.name === table.name);
    const additive = new Set<string>([
      ...(target?.columns.filter(column => column.additive).map(column => String(column.name)) || []),
      ...(manifestTable?.additiveColumns.map(column => String(column.name)) || []),
    ]);
    for (const column of table.columns) if (!actual.has(column) && !additive.has(column)) conflicts.push({ name: `${table.name}.${column}`, reason: "required_application_column_missing" });
    const primaryKey = info.filter(column => Number(column.pk) > 0).sort((left, right) => Number(left.pk) - Number(right.pk)).map(column => column.name);
    if (primaryKey.length !== 1 || primaryKey[0] !== table.primaryKey) conflicts.push({ name: table.name, reason: "required_application_primary_key_mismatch" });
    const scopeColumn = info.find(column => column.name === table.scopeColumn);
    if (scopeColumn && Number(scopeColumn.notnull) !== 1) conflicts.push({ name: `${table.name}.${table.scopeColumn}`, reason: "required_application_scope_nullable" });
  }

  const expectedNames = new Set<string>(objects.map(object => object.name));
  for (const row of rows) {
    if (row.name.startsWith("mcp_") && !expectedNames.has(row.name) && !row.name.startsWith("sqlite_")) {
      conflicts.push({ name: row.name, reason: "unrecognized_mcp_object" });
    }
  }

  const presentColumns = new Map<string, Set<string>>();
  for (const object of objects) {
    const actual = byName.get(object.name);
    if (!actual) continue;
    if (actual.type !== object.type) {
      conflicts.push({ name: object.name, reason: "object_type_mismatch" });
      continue;
    }
    const signatures = object.signatures.map(normalizeSchemaSql);
    if (!actual.sql || !signatures.includes(normalizeSchemaSql(actual.sql))) {
      conflicts.push({ name: object.name, reason: "object_definition_mismatch" });
      continue;
    }
    if (object.type === "table") {
      const info = columnSnapshots.get(object.name)!;
      const columns = new Map(info.map(column => [column.name, column]));
      presentColumns.set(object.name, new Set(columns.keys()));
      const expectedNames = new Set<string>(object.columns.map(column => column.name));
      for (const expected of object.columns) {
        const found = columns.get(expected.name);
        if (!found && !object.additiveColumns.some(column => column.name === expected.name)) {
          conflicts.push({ name: `${object.name}.${expected.name}`, reason: "required_column_missing" });
        } else if (found && !sameColumnDefinition(found, expected)) {
          conflicts.push({ name: `${object.name}.${expected.name}`, reason: "column_definition_mismatch" });
        }
      }
      for (const column of info) if (!expectedNames.has(column.name)) conflicts.push({ name: `${object.name}.${column.name}`, reason: "unrecognized_column" });
    }
  }

  for (const target of MCP_SCHEMA_MANIFEST.columnTargets) {
    const table = byName.get(target.table);
    if (!table || table.type !== "table") {
      if (manifestCreatedTables.has(target.table)) continue;
      conflicts.push({ name: target.table, reason: "column_target_table_missing" });
      continue;
    }
    const actual = new Map((columnSnapshots.get(target.table) || []).map(column => [column.name, column]));
    for (const expected of target.columns) {
      const found = actual.get(expected.name);
      if (!found && !expected.additive) conflicts.push({ name: `${target.table}.${expected.name}`, reason: "required_column_missing" });
      else if (found && !sameColumnDefinition(found, expected)) conflicts.push({ name: `${target.table}.${expected.name}`, reason: "column_definition_mismatch" });
    }
  }

  const marker = await readMarker(database, rows);
  if (marker) {
    if (!Number.isInteger(Number(marker.manifest_version)) || Number(marker.manifest_version) > MCP_SCHEMA_MANIFEST.version) {
      conflicts.push({ name: "mcp_schema_installation", reason: "newer_manifest_already_installed" });
    } else if (Number(marker.manifest_version) === MCP_SCHEMA_MANIFEST.version && marker.manifest_digest !== MCP_SCHEMA_MANIFEST.digest) {
      conflicts.push({ name: "mcp_schema_installation", reason: "same_version_digest_mismatch" });
    }
  }

  const missing: MissingStep[] = [];
  for (const step of MCP_SCHEMA_MANIFEST.steps) {
    if (step.kind === "create") {
      if (!byName.has(step.name)) missing.push({ kind: "create", name: step.name });
      continue;
    }
    const columns = presentColumns.get(step.table) ?? new Set((columnSnapshots.get(step.table) || []).map(column => column.name));
    if (!columns.has(step.column)) missing.push({ kind: "add_column", name: `${step.table}.${step.column}` });
  }

  const compatible = conflicts.length === 0;
  const ready = compatible && missing.length === 0 && Number(marker?.manifest_version) === MCP_SCHEMA_MANIFEST.version && marker?.manifest_digest === MCP_SCHEMA_MANIFEST.digest;
  const schemaDigest = await digest({
    objects: rows.slice().sort((left, right) => left.type.localeCompare(right.type) || left.name.localeCompare(right.name)),
    columns: [...columnSnapshots].sort(([left], [right]) => left.localeCompare(right)).map(([table, columns]) => ({ table, columns: columns.slice().sort((left, right) => left.name.localeCompare(right.name)) })),
  });
  return { compatible, ready, manifestVersion: MCP_SCHEMA_MANIFEST.version, manifestDigest: MCP_SCHEMA_MANIFEST.digest, schemaDigest, missing, conflicts, marker };
}

/**
 * Apply only fixed, reviewed DDL from the checked-in manifest. D1's batch is
 * atomic; a failed batch leaves the schema unchanged and the same action can be retried.
 * The installation identity is inserted at the end of that batch so newly
 * created business-revision triggers cannot run before their singleton exists.
 * The manifest marker/audit row is written in a second fixed batch after verification.
 */
export async function installMcpSchema(database: DomainDatabase, actor: McpIdentity, now = Date.now(), expectedSchemaDigest?: string) {
  if (MCP_SCHEMA_MANIFEST.steps.length > maxD1BatchStatements) throw new PlanError("schema_manifest_too_large", "El manifiesto excede el límite de operaciones de D1.", 500);
  const before = await inspectMcpSchema(database);
  if (!before.compatible) throw new PlanError("schema_conflict", "La estructura actual no es compatible con el manifiesto MCP; no se aplicaron cambios.");
  if (expectedSchemaDigest && before.schemaDigest !== expectedSchemaDigest) throw new PlanError("schema_changed", "El esquema cambió después del diagnóstico; inspecciona de nuevo antes de instalar.", 409);
  if (before.ready) return { status: "already_ready" as const, inspection: before };

  const missingKeys = new Set(before.missing.map(step => `${step.kind}:${step.name}`));
  const statements = MCP_SCHEMA_MANIFEST.steps
    .filter(step => missingKeys.has(step.kind === "create" ? `create:${step.name}` : `add_column:${step.table}.${step.column}`))
    .map(step => database.prepare(sqlForStep(step)));
  const installationId = crypto.randomUUID().replaceAll("-", "");
  statements.push(database.prepare("INSERT OR IGNORE INTO mcp_installation(id,installation_id,business_revision,metadata_version) VALUES(1,?,0,0)").bind(installationId));
  await database.batch(statements);

  const afterDdl = await inspectMcpSchema(database);
  if (!afterDdl.compatible || afterDdl.missing.length) throw new PlanError("schema_install_incomplete", "D1 no confirmó todos los objetos del manifiesto; puedes volver a ejecutar el instalador para reanudar.", 503);

  const auditId = `schema:${MCP_SCHEMA_MANIFEST.version}:${MCP_SCHEMA_MANIFEST.digest}`;
  await database.batch([
    database.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET manifest_version=excluded.manifest_version,manifest_digest=excluded.manifest_digest,installed_at=excluded.installed_at,installed_by=excluded.installed_by WHERE mcp_schema_installation.manifest_version < excluded.manifest_version").bind(MCP_SCHEMA_MANIFEST.version, MCP_SCHEMA_MANIFEST.digest, now, actor.userId),
    database.prepare("INSERT OR IGNORE INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at,metrics) VALUES(?,?,'system:mcp-schema',?,'schema_installed',?,?)").bind(auditId, actor.userId, MCP_SCHEMA_MANIFEST.version, now, JSON.stringify({ manifestVersion: MCP_SCHEMA_MANIFEST.version, manifestDigest: MCP_SCHEMA_MANIFEST.digest, objectCount: objects.length })),
  ]);
  const final = await inspectMcpSchema(database);
  if (!final.ready) throw new PlanError("schema_install_incomplete", "D1 no confirmó el marcador de preparación MCP.", 503);
  return { status: "installed" as const, inspection: final };
}

export function schemaInstallSummary(inspection: McpSchemaInspection) {
  return {
    compatible: inspection.compatible,
    ready: inspection.ready,
    manifestVersion: inspection.manifestVersion,
    manifestDigest: inspection.manifestDigest,
    schemaDigest: inspection.schemaDigest,
    objectsToAdd: inspection.missing,
    conflicts: inspection.conflicts,
    installedManifestVersion: inspection.marker?.manifest_version ?? null,
  };
}

export function schemaInstallerJson(value: unknown, status = 200, csrfToken?: string) {
  return Response.json(value, {
    status,
    headers: {
      ...noStoreHeaders,
      ...(csrfToken ? { "set-cookie": `__Host-veo-schema-csrf=${csrfToken}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=600` } : {}),
    },
  });
}

export function schemaInstallerError(error: unknown) {
  if (error instanceof PlanError) return schemaInstallerJson({ error: error.code, message: error.message }, error.status);
  return schemaInstallerJson({ error: "schema_install_failed", message: "No se confirmó la instalación. Inspecciona el estado antes de reintentar." }, 409);
}
