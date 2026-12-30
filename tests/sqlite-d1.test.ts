import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createSqliteD1 } from "../platform/sqlite/d1.ts";

function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  const db = createSqliteD1(sqlite);
  sqlite.exec(`
    CREATE TABLE accounts (id TEXT PRIMARY KEY, balance_minor INTEGER NOT NULL);
    CREATE TABLE entries (id TEXT PRIMARY KEY, account_id TEXT REFERENCES accounts(id), amount_minor INTEGER NOT NULL, data TEXT);
    CREATE TABLE audit (entry_id TEXT);
    CREATE TRIGGER entry_audit AFTER INSERT ON entries BEGIN INSERT INTO audit VALUES (NEW.id); END;
  `);
  return { sqlite, db };
}

test("ordered bindings, first, all, raw and metadata", async () => {
  const { sqlite, db } = fixture();
  try {
    const insert = db.prepare("INSERT INTO accounts VALUES (?, ?)");
    const a = insert.bind("a", 12345);
    const b = insert.bind("b", 98765);
    const results = await db.batch([a, b]);
    assert.deepEqual(results.map(result => result.meta.changes), [1, 1]);
    assert.equal(await db.prepare("SELECT balance_minor FROM accounts WHERE id=?").bind("a").first<number>("balance_minor"), 12345);
    assert.equal(await db.prepare("SELECT * FROM accounts WHERE id=?").bind("missing").first(), null);
    assert.deepEqual((await db.prepare("SELECT id FROM accounts ORDER BY id").all()).results, [{ id: "a" }, { id: "b" }]);
    assert.deepEqual(await db.prepare("SELECT id, balance_minor FROM accounts WHERE id=?").bind("a").raw({ columnNames: true }), [["id", "balance_minor"], ["a", 12345]]);
    assert.equal(await db.prepare("SELECT 1 AS a, 2 AS a").raw().then(rows => rows[0]?.[1]), 2);
  } finally { sqlite.close(); }
});

test("batch rolls back writes and trigger effects on constraint failure", async () => {
  const { sqlite, db } = fixture();
  try {
    await db.prepare("INSERT INTO accounts VALUES (?, ?)").bind("a", 100).run();
    await assert.rejects(db.batch([
      db.prepare("INSERT INTO entries VALUES (?, ?, ?, ?)").bind("e1", "a", 25, '{"tags":["x"]}'),
      db.prepare("INSERT INTO entries VALUES (?, ?, ?, ?)").bind("e2", "missing", 10, "{}"),
    ]));
    assert.equal(await db.prepare("SELECT count(*) AS n FROM entries").first<number>("n"), 0);
    assert.equal(await db.prepare("SELECT count(*) AS n FROM audit").first<number>("n"), 0);
    await db.prepare("INSERT INTO entries VALUES (?, ?, ?, ?)").bind("e3", "a", 25, '{"tags":["x"]}').run();
    assert.equal(await db.prepare("SELECT value FROM entries, json_each(entries.data, '$.tags')").first<string>("value"), "x");
    assert.equal(await db.prepare("SELECT entry_id FROM audit").first<string>("entry_id"), "e3");
    assert.deepEqual(sqlite.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(sqlite.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
  } finally { sqlite.close(); }
});

test("money remains integer minor units and statements cannot cross databases", async () => {
  const first = fixture();
  const second = fixture();
  try {
    await first.db.prepare("INSERT INTO accounts VALUES (?, ?)").bind("a", 5000001).run();
    await first.db.batch([
      first.db.prepare("UPDATE accounts SET balance_minor=balance_minor-? WHERE id=?").bind(101, "a"),
      first.db.prepare("UPDATE accounts SET balance_minor=balance_minor+? WHERE id=?").bind(1, "a"),
    ]);
    assert.equal(await first.db.prepare("SELECT balance_minor FROM accounts").first<number>("balance_minor"), 4999901);
    await assert.rejects(first.db.batch([second.db.prepare("SELECT 1")]));
    await assert.rejects(first.db.prepare("BEGIN").run());
    assert.throws(() => first.db.prepare("SELECT ?").bind(undefined));
    assert.throws(() => first.db.prepare("SELECT ?").bind(Number.MAX_SAFE_INTEGER + 1), /Unsafe SQLite integer/);
  } finally { first.sqlite.close(); second.sqlite.close(); }
});
