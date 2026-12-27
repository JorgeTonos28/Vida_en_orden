/** A deployment-wide pause. All runtime D1 access goes through siteDatabase except
 * the owner-authenticated fixed schema installer, which is usable only while paused. */
declare const __VEO_RECOVERY_READ_ONLY__: unknown;

export type WriteEnvironment = { DB?: D1Database; VEO_WRITE_MODE?: string };
export function recoveryReadOnly(): boolean {
  return typeof __VEO_RECOVERY_READ_ONLY__ !== "undefined" && __VEO_RECOVERY_READ_ONLY__ === true;
}
export function writesSuspended(environment: Pick<WriteEnvironment, "VEO_WRITE_MODE">): boolean {
  return recoveryReadOnly() || (environment.VEO_WRITE_MODE !== undefined && environment.VEO_WRITE_MODE !== "open");
}
export class WriteSuspendedError extends Error {
  constructor() { super("Las escrituras están suspendidas temporalmente por mantenimiento."); this.name = "WriteSuspendedError"; }
}

const pausedDatabases = new WeakSet<object>();
const guardedDatabases = new WeakMap<object, D1Database>();
export function isSuspendedDatabase(database: object): boolean { return pausedDatabases.has(database); }

// Accept only the read statements actually used by the application. In particular,
// WITH, PRAGMA assignments, multiple statements, and unrecognized syntax fail closed.
export function isReadStatement(sql: string): boolean {
  const value = sql.trim();
  if (value.includes(";")) return false;
  return /^SELECT\b/i.test(value)
    || /^PRAGMA\s+table_info\(\s*(?:"[a-z_][a-z0-9_]*"|[a-z_][a-z0-9_]*)\s*\)$/i.test(value)
    || /^PRAGMA\s+(?:foreign_key_check|integrity_check|quick_check)$/i.test(value);
}

function guardDatabase(raw: D1Database): D1Database {
  const cached = guardedDatabases.get(raw);
  if (cached) return cached;
  const statements = new WeakMap<object, D1PreparedStatement>();
  const wrapStatement = (statement: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = new Proxy(statement, {
      get(target, key) {
        if (key === "bind") return (...values: unknown[]) => wrapStatement(target.bind(...values));
        if (key === "first" || key === "all" || key === "raw" || key === "run") {
          const method = target[key];
          return method.bind(target);
        }
        throw new WriteSuspendedError();
      },
    });
    statements.set(wrapped, statement);
    return wrapped;
  };
  const wrap = (target: D1Database | D1DatabaseSession): D1Database => {
    const guarded = new Proxy(target, {
      get(database, key) {
        if (key === "prepare") return (sql: string) => {
          if (!isReadStatement(sql)) throw new WriteSuspendedError();
          return wrapStatement(database.prepare(sql));
        };
        if (key === "batch") return async (items: D1PreparedStatement[]) => {
          const unwrapped = items.map(item => {
            const statement = statements.get(item);
            if (!statement) throw new WriteSuspendedError();
            return statement;
          });
          return database.batch(unwrapped);
        };
        if (key === "withSession" && "withSession" in database) {
          return (...args: Parameters<D1Database["withSession"]>) => wrap(database.withSession(...args));
        }
        if (key === "getBookmark" && "getBookmark" in database) return database.getBookmark.bind(database);
        throw new WriteSuspendedError();
      },
    }) as unknown as D1Database;
    pausedDatabases.add(guarded);
    return guarded;
  };
  const guarded = wrap(raw);
  guardedDatabases.set(raw, guarded);
  return guarded;
}

export function siteDatabase(environment: WriteEnvironment): D1Database | undefined {
  const database = environment.DB;
  return database && writesSuspended(environment) && !isSuspendedDatabase(database) ? guardDatabase(database) : database;
}

/** Preserve the environment's other bindings while preventing direct D1 writes. */
export function guardEnvironment<T extends WriteEnvironment>(environment: T): T {
  if (!writesSuspended(environment)) return environment;
  return new Proxy(environment, { get(target, key, receiver) {
    return key === "DB" ? siteDatabase(target) : Reflect.get(target, key, receiver);
  } });
}
