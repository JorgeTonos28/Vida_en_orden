import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { applyMigrations, initializeSyntheticStore, loadMigrations, openSyntheticStore, sha256, verifyIntegrity, verifyMigrations } from "../platform/sqlite/store.ts";

function temporary(run: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), "veo-store-test-"));
  try { run(root); } finally {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-store-test-")) throw Error("Unexpected temporary path");
    rmSync(root, { recursive: true, force: true });
  }
}

test("persistent synthetic installation reopens in WAL with the same identity", () => temporary(root => {
  const path = join(root, "installation");
  const initial = initializeSyntheticStore(path);
  const id = initial.installationId;
  try {
    assert.equal(verifyMigrations(initial.sqlite), 35);
    assert.equal(initial.sqlite.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
    assert.equal(initial.sqlite.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
    assert.equal(initial.sqlite.prepare("PRAGMA busy_timeout").get()?.timeout, 5000);
    initial.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at) VALUES(?,?,?,?)").run("synthetic-task", "synthetic-owner", "Synthetic", "2026-01-01");
  } finally { initial.close(); }
  assert.throws(() => initializeSyntheticStore(path));
  const reopened = openSyntheticStore(path);
  try {
    assert.equal(reopened.installationId, id);
    assert.equal(reopened.sqlite.prepare("SELECT title FROM home_tasks WHERE id=?").get("synthetic-task")?.title, "Synthetic");
    verifyIntegrity(reopened.sqlite);
  } finally { reopened.close(); }
  const marker = join(path, "synthetic-installation.json");
  const data = JSON.parse(readFileSync(marker, "utf8"));
  writeFileSync(marker, JSON.stringify({ ...data, mode: "production" }));
  assert.throws(() => openSyntheticStore(path), /marker/);
  assert.throws(() => openSyntheticStore("relative"), /absolute/);
}));

test("a versioned upgrade applies the suffix once and detects altered history", () => {
  const db = new DatabaseSync(":memory:");
  const migrations = loadMigrations();
  try {
    assert.deepEqual(applyMigrations(db, migrations.slice(0, 34)), { applied: 34, total: 34 });
    db.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at) VALUES(?,?,?,?)").run("synthetic-task", "synthetic-owner", "Synthetic", "2026-01-01");
    assert.deepEqual(applyMigrations(db, migrations), { applied: 1, total: 35 });
    assert.deepEqual(applyMigrations(db, migrations), { applied: 0, total: 35 });
    assert.equal(db.prepare("SELECT count(*) n FROM home_tasks").get()?.n, 1);
    db.exec("UPDATE veo_schema_migrations SET sha256='altered' WHERE position=0");
    assert.throws(() => verifyMigrations(db, migrations), /ledger/);
    assert.throws(() => applyMigrations(db, migrations), /ledger/);
  } finally { db.close(); }
});

test("a failed migration rolls back its DDL and ledger without adopting an unknown database", () => {
  const db = new DatabaseSync(":memory:");
  const migration = (name: string, sql: string) => ({ name, sql, sha256: sha256(sql) });
  const first = migration("0000_initial.sql", "CREATE TABLE synthetic(id INTEGER PRIMARY KEY)");
  const broken = migration("0001_failure.sql", "CREATE TABLE partial(id INTEGER); INSERT INTO missing VALUES(1)");
  try {
    applyMigrations(db, [first]);
    assert.throws(() => applyMigrations(db, [first, broken]));
    assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='partial'").get()?.n, 0);
    assert.equal(verifyMigrations(db, [first]), 1);
    assert.throws(() => verifyMigrations(db, [first, broken]), /not current/);
  } finally { db.close(); }
  const unknown = new DatabaseSync(":memory:");
  try {
    unknown.exec("CREATE TABLE unrelated(id INTEGER)");
    assert.throws(() => applyMigrations(unknown, [first]), /without a migration ledger/);
    assert.equal(unknown.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='veo_schema_migrations'").get()?.n, 0);
  } finally { unknown.close(); }
});

test("a matching ledger does not hide schema drift", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const migrations = loadMigrations();
    applyMigrations(db, migrations);
    db.exec("ALTER TABLE home_tasks ADD COLUMN unexpected TEXT");
    assert.throws(() => verifyMigrations(db, migrations), /schema differs/);
    assert.throws(() => applyMigrations(db, migrations), /schema differs/);
  } finally { db.close(); }
});
