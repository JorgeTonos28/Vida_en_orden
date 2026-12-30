import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { createSyntheticBackup, restoreSyntheticBackup, verifySyntheticBackup } from "../platform/sqlite/backup.ts";
import { createSqliteD1 } from "../platform/sqlite/d1.ts";
import { initializeSyntheticStore, openSyntheticStore, verifyIntegrity } from "../platform/sqlite/store.ts";

test("online backup restores committed WAL data, financial state and audit into a new installation", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-backup-test-"));
  const live = initializeSyntheticStore(join(root, "live"));
  let restored: ReturnType<typeof openSyntheticStore> | undefined;
  try {
    live.sqlite.exec("PRAGMA wal_autocheckpoint=0");
    const db = createSqliteD1(live.sqlite);
    const run = <T>(fn: () => T) => runWithDomainDatabase(db, fn, () => new Date("2026-12-01T12:00:00Z"));
    const owner = "synthetic-backup-owner";
    const space = await run(() => v2Action(owner, { action: "finance.space.create", name: "Synthetic space" })) as { id: string };
    await run(() => v2Action(owner, {
      action: "finance.account.create", name: "Synthetic account", type: "cash", openingBalanceMinor: 1234567,
      openingBalanceDate: "2026-12-01", spaceId: space.id,
    }));
    const before = await run(() => v2StateFor(owner));
    assert.ok(existsSync(join(live.directory, "vida.sqlite-wal")));
    const backupDir = join(root, "backup");
    const manifest = await createSyntheticBackup(live, backupDir);
    assert.equal(manifest.migrations, 35);
    assert.deepEqual(await verifySyntheticBackup(backupDir), manifest);
    restored = await restoreSyntheticBackup(backupDir, join(root, "restored"));
    assert.equal(restored.installationId, live.installationId);
    verifyIntegrity(restored.sqlite);
    const after = await runWithDomainDatabase(createSqliteD1(restored.sqlite), () => v2StateFor(owner), () => new Date("2026-12-01T12:00:00Z"));
    assert.deepEqual(after, before);
    await assert.rejects(restoreSyntheticBackup(backupDir, join(root, "restored")));
    appendFileSync(join(backupDir, "snapshot.sqlite"), "corruption");
    await assert.rejects(verifySyntheticBackup(backupDir), /checksum/);
    await assert.rejects(restoreSyntheticBackup(backupDir, join(root, "rejected")), /checksum/);
    assert.equal(existsSync(join(root, "rejected")), false);
  } finally {
    restored?.close();
    live.close();
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-backup-test-")) throw Error("Unexpected temporary path");
    rmSync(root, { recursive: true, force: true });
  }
});

test("backup manifest changes cannot bypass schema validation", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-backup-test-"));
  const live = initializeSyntheticStore(join(root, "live"));
  try {
    const dir = join(root, "backup");
    await createSyntheticBackup(live, dir);
    const path = join(dir, "manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...manifest, schema: "0".repeat(64) }));
    await assert.rejects(verifySyntheticBackup(dir), /schema/);
  } finally {
    live.close();
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-backup-test-")) throw Error("Unexpected temporary path");
    rmSync(root, { recursive: true, force: true });
  }
});
