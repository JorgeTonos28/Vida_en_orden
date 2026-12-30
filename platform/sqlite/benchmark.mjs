import { performance } from "node:perf_hooks";
import { HOUSEHOLD_SCOPE } from "../../lib/data-scopes.ts";
import { runWithDomainDatabase } from "../../lib/domain/context.ts";
import { stateFor } from "../../lib/domain/home-service.ts";
import { createMcpReadService } from "../../lib/mcp/read-service.ts";
import { createSyntheticDatabase } from "./synthetic-schema.mjs";

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
async function measure(operation) {
  const times = [], delays = [];
  for (let index = 0; index < 5; index++) {
    await new Promise(resolve => setImmediate(resolve));
    const start = performance.now();
    const nextTurn = new Promise(resolve => setImmediate(() => resolve(performance.now() - start)));
    await operation();
    times.push(performance.now() - start);
    delays.push(await nextTurn);
  }
  return { medianMs: +median(times).toFixed(2), nextTurnMedianMs: +median(delays).toFixed(2) };
}

for (const count of [100, 1000, 5000]) {
  const { sqlite, database } = createSyntheticDatabase();
  try {
    const stamp = "2026-12-01T12:00:00.000Z";
    const insert = sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at,order_index) VALUES(?,?,?,?,?)");
    sqlite.exec("BEGIN");
    for (let index = 0; index < count; index++) insert.run("synthetic-" + index, HOUSEHOLD_SCOPE, "Synthetic task " + index, stamp, index);
    sqlite.exec("COMMIT");
    const reads = createMcpReadService(database, { userId: "synthetic-owner", email: "owner@example.invalid", fullName: null });
    const state = await measure(() => runWithDomainDatabase(database, () => stateFor()));
    const search = await measure(() => reads.searchTasks({ query: "Synthetic task", limit: 50 }));
    console.log(JSON.stringify({ syntheticTasks: count, state, search }));
  } finally {
    sqlite.close();
  }
}
