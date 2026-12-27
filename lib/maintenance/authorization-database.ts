import type { DomainDatabase } from "../domain/context.ts";
import { AUTHORIZATION_SQL } from "../mcp/plans/temporary-authorization-sql.ts";
import { isReadStatement, WriteSuspendedError } from "./write-suspension.ts";

// This capability is passed only to the owner-authenticated renewal handler.
// Exact SQL matching keeps arbitrary business writes and DDL suspended.
const renewalStatements = new Set<string>(Object.values(AUTHORIZATION_SQL));

export function authorizationMaintenanceDatabase(raw: D1Database): DomainDatabase {
  const statements = new WeakMap<object, D1PreparedStatement>();
  function wrap(statement: D1PreparedStatement): D1PreparedStatement {
    const wrapped = new Proxy(statement, {
      get(target, key) {
        if (key === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
        if (key === "first" || key === "all" || key === "raw" || key === "run") return target[key].bind(target);
        throw new WriteSuspendedError();
      },
    });
    statements.set(wrapped, statement);
    return wrapped;
  }
  return {
    prepare(sql: string) {
      if (!isReadStatement(sql) && !renewalStatements.has(sql)) throw new WriteSuspendedError();
      return wrap(raw.prepare(sql));
    },
    async batch(items: D1PreparedStatement[]) {
      return raw.batch(items.map(item => {
        const statement = statements.get(item);
        if (!statement) throw new WriteSuspendedError();
        return statement;
      }));
    },
  } as DomainDatabase;
}
