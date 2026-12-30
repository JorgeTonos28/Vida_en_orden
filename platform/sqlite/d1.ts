import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";

type Row = Record<string, unknown>;
type Options = { beforeStatement?: (sql: string) => void };
type Result<T> = { results: T[]; success: true; meta: { changes: number; last_row_id: number; duration: number } };

function inputValue(value: unknown): SQLInputValue {
  if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)) {
    throw new RangeError("Unsafe SQLite integer binding");
  }
  if (value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value))) return value;
  if (typeof value === "boolean") return Number(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array) return value;
  throw new TypeError("Unsupported SQLite binding");
}

/** Local, single-primary D1 subset. It provides no replication or remote bookmarks. */
class SqliteStatement {
  private statement?: StatementSync;
  readonly owner: SqliteD1;
  readonly sql: string;
  private readonly values: SQLInputValue[];

  constructor(owner: SqliteD1, sql: string, values: SQLInputValue[] = []) {
    this.owner = owner;
    this.sql = sql;
    this.values = values;
  }

  bind(...values: unknown[]) {
    return new SqliteStatement(this.owner, this.sql, values.map(inputValue));
  }

  private prepared() {
    this.owner.before(this.sql);
    return this.statement ??= this.owner.sqlite.prepare(this.sql);
  }

  execute<T = Row>(): Result<T> {
    const started = performance.now();
    const statement = this.prepared();
    let results: T[] = [];
    let changes = 0;
    let lastRowId = 0;
    if (statement.columns().length) {
      results = statement.all(...this.values).map(row => ({ ...row })) as T[];
      if (/^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(this.sql)) {
        const info = this.owner.sqlite.prepare("SELECT changes() AS changes, last_insert_rowid() AS id").get();
        changes = Number(info?.changes ?? 0);
        lastRowId = Number(info?.id ?? 0);
      }
    } else {
      const info = statement.run(...this.values);
      changes = Number(info.changes);
      lastRowId = Number(info.lastInsertRowid);
    }
    return { results, success: true, meta: { changes, last_row_id: lastRowId, duration: performance.now() - started } };
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const row = this.prepared().get(...this.values);
    if (!row) return null;
    if (column !== undefined) {
      if (!(column in row)) throw new Error("Column not found");
      return row[column] as T;
    }
    return { ...row } as T;
  }

  async all<T = Row>() { return this.execute<T>(); }
  async run<T = Row>() { return this.execute<T>(); }

  async raw(options?: { columnNames?: boolean }): Promise<unknown[][]> {
    const statement = this.prepared();
    const names = statement.columns().map(column => column.name);
    statement.setReturnArrays(true);
    try {
      const rows = statement.all(...this.values) as unknown as unknown[][];
      return options?.columnNames ? [names, ...rows] : rows;
    } finally {
      statement.setReturnArrays(false);
    }
  }
}

class SqliteD1 {
  private inBatch = false;
  readonly sqlite: DatabaseSync;
  private readonly options: Options;
  constructor(sqlite: DatabaseSync, options: Options) {
    this.sqlite = sqlite;
    this.options = options;
    sqlite.exec("PRAGMA foreign_keys = ON");
  }

  before(sql: string) {
    // Transaction ownership belongs to batch(), never to an individual statement.
    if (/^\s*(?:BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(sql)) {
      throw new Error("Transaction control is reserved for batch");
    }
    this.options.beforeStatement?.(sql);
  }

  prepare(sql: string) { return new SqliteStatement(this, sql); }

  async batch(statements: SqliteStatement[]) {
    if (this.inBatch) throw new Error("Nested SQLite batch");
    if (!statements.every(statement => statement instanceof SqliteStatement && statement.owner === this)) {
      throw new Error("Batch contains a statement from another database");
    }
    this.sqlite.exec("BEGIN IMMEDIATE");
    this.inBatch = true;
    try {
      const results = statements.map(statement => statement.execute());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      try { this.sqlite.exec("ROLLBACK"); } catch { /* Preserve the original error. */ }
      throw error;
    } finally {
      this.inBatch = false;
    }
  }

  withSession() {
    return { prepare: this.prepare.bind(this), batch: this.batch.bind(this), getBookmark: () => null };
  }
}

/** The caller owns the SQLite connection and its lifetime. No file is opened implicitly. */
export function createSqliteD1(sqlite: DatabaseSync, options: Options = {}): D1Database {
  return new SqliteD1(sqlite, options) as unknown as D1Database;
}
