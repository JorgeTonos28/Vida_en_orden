import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { HOUSEHOLD_SCOPE } from "../../lib/data-scopes.ts";
import { runWithDomainDatabase } from "../../lib/domain/context.ts";
import { stateFor } from "../../lib/domain/home-service.ts";
import { createMcpReadService } from "../../lib/mcp/read-service.ts";
import { createSqliteD1 } from "./d1.ts";
import { initializeSyntheticStore } from "./store.ts";

const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
const round = value => +value.toFixed(2);
async function measure(operation) {
  const duration = [], turns = [];
  for (let index = 0; index < 7; index++) {
    await new Promise(accept => setImmediate(accept));
    const start = performance.now();
    const nextTurn = new Promise(accept => setImmediate(() => accept(performance.now() - start)));
    await operation();
    duration.push(performance.now() - start);
    turns.push(await nextTurn);
  }
  return { medianMs: round(percentile(duration, 0.5)), p95Ms: round(percentile(duration, 0.95)),
    nextTurnP95Ms: round(percentile(turns, 0.95)) };
}

const root = mkdtempSync(join(tmpdir(), "veo-disk-benchmark-"));
let store;
try {
  store = initializeSyntheticStore(join(root, "installation"));
  const db = createSqliteD1(store.sqlite);
  const reads = createMcpReadService(db, { userId: "synthetic-owner", email: "owner@example.test", fullName: null });
  const insert = store.sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at,order_index) VALUES(?,?,?,?,?)");
  let previous = 0;
  for (const count of [100, 1000, 5000]) {
    store.sqlite.exec("BEGIN IMMEDIATE");
    try {
      for (let index = previous; index < count; index++) {
        insert.run("synthetic-" + index, HOUSEHOLD_SCOPE, "Synthetic task " + index, "2026-12-01T12:00:00Z", index);
      }
      store.sqlite.exec("COMMIT");
    } catch (error) { store.sqlite.exec("ROLLBACK"); throw error; }
    previous = count;
    const state = await measure(() => runWithDomainDatabase(db, () => stateFor()));
    const search = await measure(() => reads.searchTasks({ query: "Synthetic task", limit: 50 }));
    console.log(JSON.stringify({ syntheticTasks: count, state, search }));
  }
} finally {
  store?.close();
  if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-disk-benchmark-")) throw Error("Unexpected temporary path");
  rmSync(root, { recursive: true, force: true });
}
