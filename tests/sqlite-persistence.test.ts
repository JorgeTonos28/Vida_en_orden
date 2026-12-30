import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { backup, DatabaseSync } from "node:sqlite";
import test from "node:test";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action } from "../lib/domain/v2-service.ts";
import { createSqliteD1 } from "../platform/sqlite/d1.ts";
import { testDatabase } from "./helpers/d1.ts";

test("synthetic financial data survives reopening and SQLite backup recovery", async () => {
  const directory = mkdtempSync(join(tmpdir(), "veo-sqlite-recovery-"));
  const livePath = join(directory, "synthetic-live.sqlite");
  const backupPath = join(directory, "synthetic-backup.sqlite");
  const owner = "synthetic-persistence-owner";
  const fixture = testDatabase();
  let fixtureOpen = true;
  let connection: DatabaseSync | undefined;
  try {
    const run = <T>(fn: () => T) => runWithDomainDatabase(fixture.database, fn, () => new Date("2026-12-01T12:00:00Z"));
    const space = await run(() => v2Action(owner, { action: "finance.space.create", name: "Synthetic space" })) as { id: string };
    const account = await run(() => v2Action(owner, {
      action: "finance.account.create", name: "Synthetic account", type: "cash",
      openingBalanceMinor: 1234567, openingBalanceDate: "2026-12-01", spaceId: space.id,
    })) as { id: string };
    await backup(fixture.sqlite, livePath);
    fixture.close();
    fixtureOpen = false;

    connection = new DatabaseSync(livePath);
    connection.exec("PRAGMA journal_mode=WAL");
    const db = createSqliteD1(connection);
    assert.equal(await db.prepare("SELECT opening_balance_minor FROM finance_accounts WHERE id=?")
      .bind(account.id).first<number>("opening_balance_minor"), 1234567);
    await db.prepare("UPDATE finance_accounts SET opening_balance_minor=? WHERE id=?")
      .bind(1234568, account.id).run();
    await backup(connection, backupPath);
    connection.close();
    connection = undefined;
    connection = new DatabaseSync(livePath);
    assert.equal(connection.prepare("SELECT opening_balance_minor FROM finance_accounts WHERE id=?")
      .get(account.id)?.opening_balance_minor, 1234568);
    connection.close();
    connection = undefined;
    connection = new DatabaseSync(backupPath, { readOnly: true });
    assert.equal(connection.prepare("SELECT opening_balance_minor FROM finance_accounts WHERE id=?")
      .get(account.id)?.opening_balance_minor, 1234568);
    assert.equal(connection.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    assert.deepEqual(connection.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    connection?.close();
    if (fixtureOpen) fixture.close();
    if (dirname(resolve(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith("veo-sqlite-recovery-")) {
      throw new Error("Unexpected temporary directory");
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
