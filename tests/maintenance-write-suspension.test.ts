import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getPlatformProxy, type PlatformProxy } from "wrangler";
import { guardEnvironment, isReadStatement, isSuspendedDatabase, siteDatabase, writesSuspended, WriteSuspendedError } from "../lib/maintenance/write-suspension.ts";

test("suspensión: solo lecturas reconocidas y configuración cerrada ante valores inválidos", () => {
  assert.equal(writesSuspended({}), false);
  assert.equal(writesSuspended({ VEO_WRITE_MODE: "open" }), false);
  for (const value of ["paused", "", "true", "unknown"]) assert.equal(writesSuspended({ VEO_WRITE_MODE: value }), true);
  for (const sql of ["SELECT 1", "  SELECT * FROM x", 'PRAGMA table_info("finance_accounts")', "PRAGMA foreign_key_check"])
    assert.equal(isReadStatement(sql), true, sql);
  for (const sql of ["INSERT INTO x VALUES(1)", "UPDATE x SET y=1", "DELETE FROM x", "WITH x AS (SELECT 1) DELETE FROM y",
    "PRAGMA writable_schema=ON", "PRAGMA table_info(x); DELETE FROM x", "SELECT 1; DELETE FROM x", "CREATE TABLE x(a)"])
    assert.equal(isReadStatement(sql), false, sql);
});

test("D1/workerd: concurrencia suspendida, lotes, sesiones y reapertura sin perder datos", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-pause-test-"));
  let proxy: PlatformProxy<{ DB: D1Database }> | undefined;
  try {
    const config = join(root, "wrangler.json");
    writeFileSync(config, JSON.stringify({ name: "veo-pause-test", compatibility_date: "2026-05-15",
      compatibility_flags: ["nodejs_compat"], d1_databases: [{ binding: "DB", database_name: "synthetic",
        database_id: "00000000-0000-4000-8000-000000000000" }] }));
    proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: config, envFiles: [], persist: false, remoteBindings: false });
    const raw = proxy.env.DB;
    await raw.prepare("CREATE TABLE synthetic (id INTEGER PRIMARY KEY, amount INTEGER NOT NULL)").run();
    const open = siteDatabase({ DB: raw, VEO_WRITE_MODE: "open" })!;
    await Promise.all(Array.from({ length: 20 }, (_, i) => open.prepare("INSERT INTO synthetic VALUES(?,?)").bind(i, i * 100).run()));
    const paused = siteDatabase({ DB: raw, VEO_WRITE_MODE: "paused" })!;
    assert.equal(isSuspendedDatabase(paused), true);
    assert.equal(guardEnvironment({ DB: raw, VEO_WRITE_MODE: "paused" }).DB, paused);
    assert.equal(siteDatabase({ DB: paused, VEO_WRITE_MODE: "paused" }), paused);
    const attempts = await Promise.all(Array.from({ length: 40 }, async (_, i) => {
      try { await paused.prepare("INSERT INTO synthetic VALUES(?,?)").bind(100 + i, 1).run(); return false; }
      catch (error) { return error instanceof WriteSuspendedError; }
    }));
    assert.ok(attempts.every(Boolean));
    assert.throws(() => paused.prepare("DELETE FROM synthetic"), WriteSuspendedError);
    const session = paused.withSession("first-primary");
    assert.throws(() => session.prepare("UPDATE synthetic SET amount=0"), WriteSuspendedError);
    assert.equal((await session.prepare("SELECT COUNT(*) n FROM synthetic").first<{ n: number }>())?.n, 20);
    await assert.rejects(() => paused.batch([paused.prepare("SELECT * FROM synthetic"), raw.prepare("DELETE FROM synthetic")]), WriteSuspendedError);
    const reads = await Promise.all(Array.from({ length: 20 }, () => paused.batch([paused.prepare("SELECT COUNT(*) n FROM synthetic")])));
    assert.ok(reads.every(result => (result[0].results[0] as { n: number }).n === 20));
    // A new open deployment uses the same database only after the operator reopens it.
    await Promise.all(Array.from({ length: 20 }, (_, i) => open.prepare("INSERT INTO synthetic VALUES(?,?)").bind(200 + i, 2).run()));
    assert.equal((await raw.prepare("SELECT COUNT(*) n FROM synthetic").first<{ n: number }>())?.n, 40);
    assert.throws(() => paused.prepare("DELETE FROM synthetic"), WriteSuspendedError);
  } finally {
    await proxy?.dispose();
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
});
