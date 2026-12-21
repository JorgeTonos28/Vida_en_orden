import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { testDatabase } from "./helpers/d1.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { stateFor } from "../lib/domain/home-service.ts";
import { v2StateFor } from "../lib/domain/v2-service.ts";

const source = readFileSync(new URL("../app/api/backup/route.ts", import.meta.url), "utf8");

test("la exportación no inicializa datos y valida privacidad sin escrituras de sesión", () => {
  assert.doesNotMatch(source, /\bensureSeed\b/);
  assert.match(source, /privacyAccess\([\s\S]*?readOnly:\s*true/);
  assert.doesNotMatch(source, /\.run\s*\(|\.batch\s*\(/);
});

test("la composición de estado de respaldo usa consultas sin DML en D1 sintética v31", async () => {
  const fixture = testDatabase(31);
  try {
    const writes: string[] = [];
    const database = {
      prepare(sql: string) {
        if (/^\s*(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER)\b/i.test(sql)) writes.push(sql);
        return fixture.database.prepare(sql);
      },
      batch(statements: unknown[]) {
        writes.push(`batch:${statements.length}`);
        return fixture.database.batch(statements as never[]);
      },
    } as unknown as D1Database;
    const [home, finance] = await Promise.all([
      runWithDomainDatabase(database, () => stateFor("synthetic-owner"), undefined, "home"),
      runWithDomainDatabase(database, () => v2StateFor("synthetic-owner", { includeAllAuditsForBackup: true, includeAllFinanceSpacesForBackup: true }), undefined, "home"),
    ]);
    assert.ok(Array.isArray(home.tasks));
    assert.ok(Array.isArray(finance.finance.accounts));
    assert.deepEqual(writes, []);
  } finally { fixture.close(); }
});
