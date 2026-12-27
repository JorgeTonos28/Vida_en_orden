import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { getPlatformProxy, type PlatformProxy } from "wrangler";
import { authorizationMaintenanceDatabase } from "../lib/maintenance/authorization-database.ts";
import { siteDatabase, WriteSuspendedError } from "../lib/maintenance/write-suspension.ts";
import { AUTHORIZATION_SQL } from "../lib/mcp/plans/temporary-authorization-sql.ts";

test("D1/workerd: la capacidad de renovación solo admite SQL fijo y sus propios lotes", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-renewal-test-"));
  let proxy: PlatformProxy<{ DB: D1Database }> | undefined;
  try {
    const config = join(root, "wrangler.json");
    writeFileSync(config, JSON.stringify({ name: "veo-renewal-test", compatibility_date: "2026-05-15",
      compatibility_flags: ["nodejs_compat"], d1_databases: [{ binding: "DB", database_name: "synthetic",
        database_id: "00000000-0000-4000-8000-000000000000" }] }));
    proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: config, envFiles: [], persist: false, remoteBindings: false });
    const raw = proxy.env.DB;
    await raw.prepare("CREATE TABLE mcp_owner_authorization_challenges(challenge TEXT PRIMARY KEY,owner_id TEXT,installation_id TEXT,origin TEXT,release_id TEXT,catalog_digest TEXT,created_at INTEGER,expires_at INTEGER,used INTEGER)").run();
    await raw.prepare("CREATE TABLE business(id INTEGER PRIMARY KEY,amount INTEGER)").run();
    await raw.prepare("INSERT INTO business VALUES(1,100)").run();
    const maintenance = authorizationMaintenanceDatabase(raw);
    for (const sql of ["UPDATE business SET amount=0", "DELETE FROM business", "CREATE TABLE other(id)", "PRAGMA writable_schema=ON",
      "WITH a AS (SELECT 1) DELETE FROM business", "SELECT 1; DELETE FROM business",
      AUTHORIZATION_SQL.challenge + " "])
      assert.throws(() => maintenance.prepare(sql), WriteSuspendedError);
    const inserts = Array.from({ length: 12 }, (_, i) => maintenance.prepare(AUTHORIZATION_SQL.challenge)
      .bind("synthetic-" + i, "owner", "installation", "https://example.test", "release", "catalog", 1, 2));
    await maintenance.batch(inserts);
    await assert.rejects(() => maintenance.batch([maintenance.prepare("SELECT 1"), raw.prepare("DELETE FROM business")]), WriteSuspendedError);
    const paused = siteDatabase({ DB: raw, VEO_WRITE_MODE: "paused" })!;
    await assert.rejects(() => maintenance.batch([paused.prepare("SELECT 1")]), WriteSuspendedError);
    assert.throws(() => paused.prepare(AUTHORIZATION_SQL.challenge), WriteSuspendedError);
    assert.equal((await maintenance.prepare("SELECT COUNT(*) n FROM mcp_owner_authorization_challenges").first<{ n: number }>())?.n, 12);
    assert.equal((await raw.prepare("SELECT amount FROM business WHERE id=1").first<{ amount: number }>())?.amount, 100);
  } finally {
    await proxy?.dispose();
    rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
});
