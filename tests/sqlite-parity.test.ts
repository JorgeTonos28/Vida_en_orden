import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { getPlatformProxy } from "wrangler";
import { createSqliteD1 } from "../platform/sqlite/d1.ts";

test("SQLite operations match isolated local D1 for bindings, JSON, triggers and atomic batches", { timeout: 120000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-d1-parity-"));
  const config = join(root, "wrangler.json");
  writeFileSync(config, JSON.stringify({ name: "veo-synthetic-parity", compatibility_date: "2026-05-15",
    compatibility_flags: ["nodejs_compat"], d1_databases: [{ binding: "DB", database_name: "synthetic", database_id: "00000000-0000-4000-8000-000000000000" }] }));
  const sqlite = new DatabaseSync(":memory:");
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>> | undefined;
  const settings = ["WRANGLER_REGISTRY_PATH", "CLOUDFLARE_DEV_REGISTRY_PATH", "WRANGLER_WRITE_LOGS", "WRANGLER_SEND_METRICS", "CLOUDFLARE_CF_FETCH_ENABLED", "XDG_CONFIG_HOME"] as const;
  const previous = Object.fromEntries(settings.map(key => [key, process.env[key]]));
  Object.assign(process.env, {
    WRANGLER_REGISTRY_PATH: join(root, "wrangler-registry"), CLOUDFLARE_DEV_REGISTRY_PATH: join(root, "cloudflare-registry"),
    WRANGLER_WRITE_LOGS: "false", WRANGLER_SEND_METRICS: "false", CLOUDFLARE_CF_FETCH_ENABLED: "false", XDG_CONFIG_HOME: root,
  });
  try {
    const wrangler = await import("wrangler");
    proxy = await wrangler.getPlatformProxy<{ DB: D1Database }>({ configPath: config, envFiles: [], persist: false, remoteBindings: false });
    const databases = [createSqliteD1(sqlite), proxy.env.DB];
    const schema = [
      "CREATE TABLE accounts(id TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance >= 0))",
      "CREATE TABLE postings(id TEXT PRIMARY KEY, account_id TEXT REFERENCES accounts(id), amount INTEGER NOT NULL, details TEXT NOT NULL)",
      "CREATE TABLE audit(posting_id TEXT NOT NULL)",
      "CREATE TRIGGER posting_audit AFTER INSERT ON postings BEGIN INSERT INTO audit VALUES(NEW.id); END",
    ];
    const observed: unknown[] = [];
    for (const db of databases) {
      for (const sql of schema) await db.prepare(sql).run();
      await db.prepare("INSERT INTO accounts VALUES(?,?)").bind("a", 5000001).run();
      await assert.rejects(db.batch([
        db.prepare("UPDATE accounts SET balance=balance-? WHERE id=?").bind(100, "a"),
        db.prepare("INSERT INTO postings VALUES(?,?,?,?)").bind("p", "a", 100, '{"tags":["synthetic"]}'),
        db.prepare("INSERT INTO postings VALUES(?,?,?,?)").bind("bad", "missing", 1, "{}"),
      ]));
      assert.equal(await db.prepare("SELECT count(*) n FROM audit").first<number>("n"), 0);
      await db.batch([
        db.prepare("UPDATE accounts SET balance=balance-? WHERE id=?").bind(100, "a"),
        db.prepare("INSERT INTO postings VALUES(?,?,?,?)").bind("p", "a", 100, '{"tags":["synthetic"]}'),
      ]);
      const rows = (await db.prepare("SELECT a.balance,p.amount,j.value FROM accounts a JOIN postings p ON a.id=p.account_id, json_each(p.details,'$.tags') j ORDER BY p.id").all()).results;
      const raw = await db.prepare("SELECT posting_id FROM audit ORDER BY posting_id").raw({ columnNames: true });
      const missing = await db.prepare("SELECT id FROM accounts WHERE id=?").bind("missing").first();
      observed.push(JSON.parse(JSON.stringify({ rows, raw, missing })));
    }
    assert.deepEqual(observed[0], observed[1]);
  } finally {
    await proxy?.dispose();
    for (const key of settings) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    sqlite.close();
    rmSync(root, { recursive: true, force: true });
  }
});
