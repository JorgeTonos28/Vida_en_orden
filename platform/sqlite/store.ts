import { createHash, randomBytes } from "node:crypto";
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { MCP_SCHEMA_MANIFEST, MCP_SCHEMA_PREFIX_DIGESTS } from "../../lib/mcp/schema/manifest.generated.ts";

export type Migration = { name: string; sql: string; sha256: string };
export type SyntheticStore = { sqlite: DatabaseSync; installationId: string; directory: string; close: () => void };
export const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const migrationDirectory = fileURLToPath(new URL("../../drizzle/", import.meta.url));
const markerName = "synthetic-installation.json";
export const syntheticDatabaseName = "vida.sqlite";

export function loadMigrations(directory = migrationDirectory): Migration[] {
  const names = readdirSync(directory).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort();
  if (!names.length || names.some((name, index) => Number(name.slice(0, 4)) !== index)) {
    throw new Error("Migration files must be a contiguous sequence starting at 0000");
  }
  return names.map(name => {
    const sql = readFileSync(join(directory, name), "utf8");
    return { name, sql, sha256: sha256(sql) };
  });
}

function ledgerExists(db: DatabaseSync) {
  return !!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='veo_schema_migrations'").get();
}

function checkedLedger(db: DatabaseSync, migrations: Migration[]) {
  if (!ledgerExists(db)) return null;
  const rows = db.prepare("SELECT position, name, sha256 FROM veo_schema_migrations ORDER BY position").all();
  for (const [index, row] of rows.entries()) {
    const expected = migrations[index];
    if (!expected || row.position !== index || row.name !== expected.name || row.sha256 !== expected.sha256 ||
        sha256(expected.sql) !== expected.sha256) {
      throw new Error("Migration ledger differs from the checked source");
    }
  }
  return rows.length;
}

/** Schema definitions only. Business rows and the local ledger are excluded. */
export function schemaFingerprint(db: DatabaseSync) {
  const objects = db.prepare(`SELECT type,name,tbl_name,sql FROM sqlite_schema
    WHERE tbl_name <> 'veo_schema_migrations' AND name <> 'sqlite_sequence'
    ORDER BY type,name`).all();
  return sha256(JSON.stringify(objects));
}

function expectedSchemaFingerprint(migrations: Migration[]) {
  const expected = new DatabaseSync(":memory:");
  try {
    for (const migration of migrations) expected.exec(migration.sql);
    return schemaFingerprint(expected);
  } finally { expected.close(); }
}

export function verifyMigrations(db: DatabaseSync, migrations = loadMigrations()) {
  const count = checkedLedger(db, migrations);
  if (count === null || count !== migrations.length) throw new Error("Database migrations are not current");
  if (schemaFingerprint(db) !== expectedSchemaFingerprint(migrations)) throw new Error("Database schema differs from the checked source");
  return count;
}

export function verifyIntegrity(db: DatabaseSync) {
  const integrity = db.prepare("PRAGMA integrity_check").all();
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length) {
    throw new Error("SQLite integrity or foreign key validation failed");
  }
}

/** Apply only the verified suffix. All schema changes and ledger entries share one transaction. */
export function applyMigrations(db: DatabaseSync, migrations = loadMigrations(), finalize?: (db: DatabaseSync) => void) {
  if (!migrations.length || migrations.some((m, i) => Number(m.name.slice(0, 4)) !== i || sha256(m.sql) !== m.sha256)) {
    throw new Error("Invalid migration source");
  }
  db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
  try {
    let count = checkedLedger(db, migrations);
    if (count === null) {
      const existing = db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get();
      if (existing) throw new Error("Refusing to adopt a database without a migration ledger");
      db.exec("CREATE TABLE veo_schema_migrations (position INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, applied_at TEXT NOT NULL)");
      count = 0;
    } else if (schemaFingerprint(db) !== expectedSchemaFingerprint(migrations.slice(0, count))) {
      throw new Error("Database schema differs from the applied migration prefix");
    }
    const insert = db.prepare("INSERT INTO veo_schema_migrations(position,name,sha256,applied_at) VALUES(?,?,?,?)");
    for (let index = count; index < migrations.length; index++) {
      const migration = migrations[index];
      db.exec(migration.sql);
      insert.run(index, migration.name, migration.sha256, new Date().toISOString());
    }
    finalize?.(db);
    verifyIntegrity(db);
    verifyMigrations(db, migrations);
    db.exec("COMMIT");
    return { applied: migrations.length - count, total: migrations.length };
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* Keep the original failure. */ }
    throw error;
  }
}

/** Initialize the application schema marker in the same transaction as migrations. */
export function applySyntheticMigrations(db: DatabaseSync) {
  return applyMigrations(db, loadMigrations(), database => {
    const current = database.prepare("SELECT manifest_version,manifest_digest FROM mcp_schema_installation WHERE id=1").get();
    if (current) {
      const expected = (MCP_SCHEMA_PREFIX_DIGESTS as unknown as Record<number, string>)[Number(current.manifest_version)];
      if (!expected || expected !== current.manifest_digest || Number(current.manifest_version) > MCP_SCHEMA_MANIFEST.version) {
        throw new Error("Incompatible application schema marker");
      }
    }
    database.prepare(`INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by)
      VALUES(1,?,?,?,'synthetic-owner') ON CONFLICT(id) DO UPDATE SET
      manifest_version=excluded.manifest_version,manifest_digest=excluded.manifest_digest,
      installed_at=excluded.installed_at,installed_by=excluded.installed_by
      WHERE mcp_schema_installation.manifest_version < excluded.manifest_version`)
      .run(MCP_SCHEMA_MANIFEST.version, MCP_SCHEMA_MANIFEST.digest, Date.now());
  });
}

export function verifySyntheticMetadata(db: DatabaseSync) {
  const marker = db.prepare("SELECT manifest_version,manifest_digest FROM mcp_schema_installation WHERE id=1").get();
  if (marker?.manifest_version !== MCP_SCHEMA_MANIFEST.version || marker.manifest_digest !== MCP_SCHEMA_MANIFEST.digest) {
    throw new Error("Application schema marker is not current");
  }
}

function checkedDirectory(directory: string) {
  if (!isAbsolute(directory) || resolve(directory) !== directory) throw new Error("An absolute, normalized data directory is required");
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || relative(directory, realpathSync(directory)) !== "") {
    throw new Error("Data directory must be a real directory without symlink components");
  }
  return directory;
}

function regularFile(path: string) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Expected a regular local file");
}

function connect(directory: string, installationId: string): SyntheticStore {
  const path = join(directory, syntheticDatabaseName);
  regularFile(path);
  const sqlite = new DatabaseSync(path);
  try {
    sqlite.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL");
    const journal = sqlite.prepare("PRAGMA journal_mode=WAL").get();
    if (journal?.journal_mode !== "wal") throw new Error("WAL mode is required");
    return { sqlite, installationId, directory, close: () => sqlite.close() };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

export function createSyntheticDirectory(directory: string) {
  if (!isAbsolute(directory) || resolve(directory) !== directory) throw new Error("An absolute, normalized data directory is required");
  checkedDirectory(dirname(directory));
  mkdirSync(directory, { mode: 0o700 });
  checkedDirectory(directory);
}

export function writeSyntheticMarker(directory: string, installationId: string) {
  checkedDirectory(directory);
  if (!/^veo_[a-f0-9]{32}$/.test(installationId)) throw new Error("Invalid synthetic installation identity");
  writeFileSync(join(directory, markerName), JSON.stringify({ format: 1, mode: "synthetic", installationId }) + "\n", { flag: "wx", mode: 0o600 });
}

/** Explicitly initialize a NEW synthetic directory. Never adopts an existing directory. */
export function initializeSyntheticStore(directory: string): SyntheticStore {
  createSyntheticDirectory(directory);
  const installationId = "veo_" + randomBytes(16).toString("hex");
  writeSyntheticMarker(directory, installationId);
  const fd = openSync(join(directory, syntheticDatabaseName), "wx", 0o600);
  closeSync(fd);
  const store = connect(directory, installationId);
  try {
    applySyntheticMigrations(store.sqlite);
    return store;
  } catch (error) {
    store.close();
    throw error;
  }
}

/** Opening never creates a database or runs migrations. */
export function openSyntheticStore(directory: string): SyntheticStore {
  checkedDirectory(directory);
  const marker = join(directory, markerName);
  regularFile(marker);
  const data = JSON.parse(readFileSync(marker, "utf8")) as Record<string, unknown>;
  if (data.format !== 1 || data.mode !== "synthetic" || typeof data.installationId !== "string" || !/^veo_[a-f0-9]{32}$/.test(data.installationId)) {
    throw new Error("Invalid synthetic installation marker");
  }
  return connect(directory, data.installationId);
}
