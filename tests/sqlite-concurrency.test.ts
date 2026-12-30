import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { Worker } from "node:worker_threads";
import { verifyIntegrity } from "../platform/sqlite/store.ts";

function worker(data: Record<string, unknown>) {
  const instance = new Worker(new URL("./helpers/sqlite-writer.mjs", import.meta.url), { workerData: data });
  const message = new Promise<unknown>((accept, reject) => {
    instance.once("message", accept);
    instance.once("error", reject);
    instance.once("exit", code => { if (code !== 0) reject(Error("Worker failed: " + code)); });
  });
  return { instance, message };
}

test("parallel writers, duplicate requests and abrupt interruption remain atomic", { timeout: 30000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-concurrency-test-"));
  const path = join(root, "synthetic.sqlite");
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE accounts(id TEXT PRIMARY KEY, balance INTEGER NOT NULL);
      CREATE TABLE postings(request_key TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), amount INTEGER NOT NULL);
      CREATE TABLE audit(request_key TEXT NOT NULL);
      CREATE TRIGGER posting_audit AFTER INSERT ON postings BEGIN INSERT INTO audit VALUES(NEW.request_key); END;
      INSERT INTO accounts VALUES('a',0);`);
    const writers = [0, 1, 2].map(index => worker({ path, count: 40, prefix: "synthetic-" + index }));
    const results = await Promise.all(writers.map(item => item.message)) as { committed: number; rejected: number }[];
    assert.equal(results.reduce((sum, item) => sum + item.committed, 0), 120);
    const duplicates = [0, 1].map(() => worker({ path, count: 5, shared: true }));
    const repeated = await Promise.all(duplicates.map(item => item.message)) as { committed: number; rejected: number }[];
    assert.equal(repeated.reduce((sum, item) => sum + item.committed, 0), 1);
    assert.equal(repeated.reduce((sum, item) => sum + item.rejected, 0), 9);
    const crashing = worker({ path, mode: "crash" });
    assert.equal(await crashing.message, "transaction-open");
    await crashing.instance.terminate();
    assert.equal(db.prepare("SELECT count(*) n FROM postings WHERE request_key='synthetic-uncommitted'").get()?.n, 0);
    assert.equal(db.prepare("SELECT balance FROM accounts WHERE id='a'").get()?.balance, 121);
    assert.equal(db.prepare("SELECT count(*) n FROM postings").get()?.n, 121);
    assert.equal(db.prepare("SELECT count(*) n FROM audit").get()?.n, 121);
    verifyIntegrity(db);
  } finally {
    db.close();
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-concurrency-test-")) throw Error("Unexpected temporary path");
    rmSync(root, { recursive: true, force: true });
  }
});
