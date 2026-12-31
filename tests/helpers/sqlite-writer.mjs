import { parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { createSqliteD1 } from "../../platform/sqlite/d1.ts";

const sqlite = new DatabaseSync(workerData.path);
sqlite.exec("PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL");
if (workerData.mode === "crash") {
  sqlite.exec("BEGIN IMMEDIATE; INSERT INTO postings(request_key, account_id, amount) VALUES('synthetic-uncommitted','a',1)");
  parentPort.postMessage("transaction-open");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
} else {
  const db = createSqliteD1(sqlite);
  let committed = 0, rejected = 0;
  for (let index = 0; index < workerData.count; index++) {
    const key = workerData.shared ? "synthetic-shared" : workerData.prefix + "-" + index;
    try {
      await db.batch([
        db.prepare("UPDATE accounts SET balance=balance+1 WHERE id='a'"),
        db.prepare("INSERT INTO postings(request_key,account_id,amount) VALUES(?,?,1)").bind(key, "a"),
      ]);
      committed++;
    } catch (error) {
      if (!String(error).includes("UNIQUE constraint failed")) throw error;
      rejected++;
    }
  }
  sqlite.close();
  parentPort.postMessage({ committed, rejected });
}
