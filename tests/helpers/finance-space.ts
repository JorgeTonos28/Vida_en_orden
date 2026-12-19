import type { DatabaseSync } from "node:sqlite";

/** Seed an explicitly assigned space in an isolated test database. */
export function seedFinanceSpace(sqlite: DatabaseSync, ownerId: string, accountIds: string[] = []) {
  const id = "synthetic-finance-space";
  const stamp = "2026-11-01T12:00:00.000Z";
  sqlite.prepare("INSERT INTO finance_spaces(id,owner_id,name,active,created_at,updated_at) VALUES(?,?,?,1,?,?)")
    .run(id, ownerId, "Synthetic space", stamp, stamp);
  const assign = sqlite.prepare("INSERT INTO finance_space_accounts(id,owner_id,space_id,account_id,created_at) VALUES(?,?,?,?,?)");
  for (const accountId of accountIds) assign.run(`synthetic-assignment-${accountId}`, ownerId, id, accountId, stamp);
  return id;
}
