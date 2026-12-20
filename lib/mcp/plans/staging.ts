import { BUSINESS_TABLES } from "./tables.ts";
import type { DomainDatabase } from "../../domain/context.ts";

const names = new Set<string>(BUSINESS_TABLES.map((table) => table.name));
const native = Symbol("native-statement");
type Wrapped = D1PreparedStatement & { [native]: D1PreparedStatement };
const keywords = new Set("WHERE SET ORDER GROUP LIMIT LEFT RIGHT INNER OUTER CROSS JOIN ON UNION RETURNING AS AND OR HAVING OFFSET".split(" "));
type Token = { value: string; start: number; end: number; depth: number };

function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|[A-Za-z_][A-Za-z_0-9]*|[().,]/g;
  let depth = 0;
  for (const match of sql.matchAll(pattern)) {
    if (match[0] === ")") depth--;
    tokens.push({ value: match[0], start: match.index!, end: match.index! + match[0].length, depth });
    if (match[0] === "(") depth++;
  }
  return tokens;
}

/** Rewrites only trusted domain-service SQL to a server-created partition. */
export function stageSql(sql: string, stageId: string): string | null {
  if (!/^[a-f0-9-]{36}$/.test(stageId)) throw new Error("Invalid stage identifier");
  if (/\bmcp_\w+/i.test(sql) || /;|--|\/\*/.test(sql)) throw new Error("Unsupported domain SQL");
  const tokens = tokenize(sql);
  const method = tokens[0]?.value.toUpperCase();
  if(tokens.some(token=>token.value==="audit_log")){
    // This partition holds a seed marker and new events, not history. Reject
    // unknown history-dependent reads instead of silently truncating decisions.
    const knownRead=sql==="SELECT id FROM audit_log WHERE owner_id=? AND entity_type='system' AND entity_id='concepts-v1' AND action='seeded' LIMIT 1"||sql==="SELECT * FROM audit_log WHERE owner_id=? ORDER BY occurred_at DESC LIMIT 100";
    if(method!=="INSERT"&&!knownRead)throw new Error("Unsupported audit history read or mutation; staging audit is append-only context");
  }
  if (method === "CREATE") {
    if (/^CREATE (?:TABLE IF NOT EXISTS finance_concepts|UNIQUE INDEX IF NOT EXISTS finance_concepts_owner_normalized_idx)\b/i.test(sql)) return null;
    throw new Error("Request-time schema change is forbidden");
  }
  if (method === "PRAGMA") {
    const table = /^PRAGMA table_info\((\w+)\)$/i.exec(sql)?.[1];
    if (!table || !names.has(table)) throw new Error("Unsupported schema query");
    return `PRAGMA table_info(mcp_stage_${table})`;
  }
  if (method === "INSERT") {
    // Scoped upserts need their conflict key partitioned as well. These two
    // statements are the only domain upserts currently emitted by the service;
    // mapping the tenant key onto the staging uniqueness key prevents one
    // proposal from overwriting another proposal's staged rows.
    const scopedUpsert = /^INSERT INTO (finance_space_accounts|finance_space_preferences)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)\s*ON CONFLICT\s*\(([^)]+)\)\s*DO UPDATE SET ([\s\S]+)$/i.exec(sql);
    if (scopedUpsert) {
      const [, table, columns, values, conflictColumns, assignments] = scopedUpsert;
      const allowed = table.toLowerCase() === "finance_space_accounts"
        ? new Set(["owner_id,account_id"])
        : new Set(["owner_id"]);
      if (!allowed.has(conflictColumns.replace(/\s+/g, "").toLowerCase())) throw new Error("Unsupported scoped upsert target");
      const partitionedConflict = ["proposal_id", ...conflictColumns.split(",").map((column) => column.trim())].join(",");
      return `INSERT INTO mcp_stage_${table} (proposal_id,${columns}) VALUES ('${stageId}',${values}) ON CONFLICT(${partitionedConflict}) DO UPDATE SET ${assignments}`;
    }
    const match = /^(INSERT(?: OR IGNORE)? INTO) (\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([\s\S]+)\)$/i.exec(sql);
    if (match && names.has(match[2])) return `${match[1]} mcp_stage_${match[2]} (proposal_id,${match[3]}) VALUES ('${stageId}',${match[4]})`;
    const conditional = /^(INSERT INTO) (\w+)\s*\(([^)]+)\)\s*(SELECT\s+[\s\S]+)$/i.exec(sql);
    if (!conditional) throw new Error("Unsupported domain insert");
    if (["finance_transaction_distributions", "audit_log"].includes(conditional[2])) {
      if (conditional[2] === "audit_log") {
        const listDelete = /^SELECT\s+\?\s*,\s*\?\s*,\s*'shopping_list'\s*,\s*\?\s*,\s*'deleted_empty'\s*,\s*\?\s*,\s*\?\s+WHERE\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+shopping_lists\s+WHERE\s+id=\?\s+AND\s+owner_id=\?\s+AND\s+is_template=0\s*\)\s+AND\s+\(SELECT\s+COUNT\(\*\)\s+FROM\s+shopping_lists\s+WHERE\s+owner_id=\?\s+AND\s+id\s+IN\s*\((\?(?:\s*,\s*\?)*)\)\s+AND\s+is_template=0\s*\)=\?\s+AND\s+NOT\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+shopping_list_items\s+WHERE\s+list_id\s+IN\s*\((\?(?:\s*,\s*\?)*)\)\s*\)\s+AND\s+NOT\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+shopping_sessions\s+WHERE\s+list_id\s+IN\s*\((\?(?:\s*,\s*\?)*)\)\s*\)$/i.exec(conditional[4]);
        if (listDelete) {
          return `${conditional[1]} mcp_stage_audit_log (proposal_id,${conditional[3]}) SELECT '${stageId}', ?,?, 'shopping_list',?,'deleted_empty',?,? WHERE EXISTS (SELECT 1 FROM mcp_stage_shopping_lists WHERE proposal_id='${stageId}' AND id=? AND owner_id=? AND is_template=0) AND (SELECT COUNT(*) FROM mcp_stage_shopping_lists WHERE proposal_id='${stageId}' AND owner_id=? AND id IN (${listDelete[1]}) AND is_template=0)=? AND NOT EXISTS (SELECT 1 FROM mcp_stage_shopping_list_items WHERE proposal_id='${stageId}' AND list_id IN (${listDelete[2]})) AND NOT EXISTS (SELECT 1 FROM mcp_stage_shopping_sessions WHERE proposal_id='${stageId}' AND list_id IN (${listDelete[3]}))`;
        }
      }
      const select = /^SELECT\s+(\?(?:\s*,\s*\?)*)\s+WHERE\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+finance_transactions\s+WHERE\s+id=\?\s+AND\s+owner_id=\?\s+AND\s+distribution_revision=\?\s*\)$/i.exec(conditional[4]);
      if (!select) throw new Error("Unsupported conditional domain insert");
      return `${conditional[1]} mcp_stage_${conditional[2]} (proposal_id,${conditional[3]}) SELECT '${stageId}', ${select[1]} WHERE EXISTS (SELECT 1 FROM mcp_stage_finance_transactions WHERE id=? AND owner_id=? AND distribution_revision=?)`;
    }
    if (conditional[2] === "shopping_price_observations") {
      const select = /^SELECT\s+(\?(?:\s*,\s*\?)*)\s+WHERE\s+NOT\s+EXISTS\s*\(\s*SELECT\s+1\s+FROM\s+shopping_price_observations\s+WHERE\s+owner_id=\?\s+AND\s+presentation_id=\?\s+AND\s+establishment_code=\?\s+AND\s+branch_id\s+IS\s+\?\s+AND\s+substr\(observed_at,1,10\)=\?\s+AND\s+shelf_price_minor=\?\s+AND\s+currency=\?\s+AND\s+tax_minor\s+IS\s+\?\s+AND\s+discount_minor\s+IS\s+\?\s+AND\s+total_minor\s+IS\s+\?\s+AND\s+status='confirmed'\s*\)$/i.exec(conditional[4]);
      if (!select) throw new Error("Unsupported shopping observation deduplication");
      return `${conditional[1]} mcp_stage_shopping_price_observations (proposal_id,${conditional[3]}) SELECT '${stageId}', ${select[1]} WHERE NOT EXISTS (SELECT 1 FROM mcp_stage_shopping_price_observations WHERE proposal_id='${stageId}' AND owner_id=? AND presentation_id=? AND establishment_code=? AND branch_id IS ? AND substr(observed_at,1,10)=? AND shelf_price_minor=? AND currency=? AND tax_minor IS ? AND discount_minor IS ? AND total_minor IS ? AND status='confirmed')`;
    }
    throw new Error("Unsupported domain insert");
  }
  if (!["SELECT", "UPDATE", "DELETE"].includes(method)) throw new Error("Unsupported domain statement");
  const replacements: Array<{ start: number; end: number; value: string }> = [];
  let target: string | undefined;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const previous = tokens[index - 1]?.value.toUpperCase();
    if (!names.has(token.value) || !["FROM", "JOIN", "UPDATE"].includes(previous)) continue;
    const isTarget = (method === "UPDATE" && previous === "UPDATE") || (method === "DELETE" && previous === "FROM" && token.depth === 0);
    if (isTarget) {
      target = token.value;
      replacements.push({ start: token.start, end: token.end, value: `mcp_stage_${token.value} AS ${token.value}` });
    } else {
      const next = tokens[index + 1]?.value;
      const explicitAlias = next === "AS" || (next && /^[A-Za-z_]/.test(next) && !keywords.has(next.toUpperCase()));
      replacements.push({ start: token.start, end: token.end, value: `(SELECT * FROM mcp_stage_${token.value} WHERE proposal_id='${stageId}')${explicitAlias ? "" : ` AS ${token.value}`}` });
    }
  }
  if (method !== "SELECT") {
    if (!target) throw new Error("Missing domain target");
    const where = tokens.find((token) => token.depth === 0 && token.value.toUpperCase() === "WHERE");
    if (where) {
      replacements.push({ start: where.start, end: where.end, value: `WHERE ${target}.proposal_id='${stageId}' AND (` });
      replacements.push({ start: sql.length, end: sql.length, value: ")" });
    } else replacements.push({ start: sql.length, end: sql.length, value: ` WHERE ${target}.proposal_id='${stageId}'` });
  }
  if (!replacements.length) throw new Error("Domain query has no approved table");
  for (const replacement of replacements.sort((a, b) => b.start - a.start)) sql = sql.slice(0, replacement.start) + replacement.value + sql.slice(replacement.end);
  return sql;
}

export function stagingDatabase(database: DomainDatabase, stageId: string, onWrite?: (table:string)=>void): DomainDatabase {
  const prepare = (sql: string): D1PreparedStatement => {
    const rewritten = stageSql(sql, stageId);
    if (rewritten === null) {
      const noop = { bind() { return this; }, async run() { return { success: true, results: [], meta: {} }; } };
      return noop as unknown as D1PreparedStatement;
    }
    const target = /^(?:INSERT(?: OR IGNORE)? INTO|UPDATE|DELETE FROM) (\w+)/i.exec(sql)?.[1];
    if (target && names.has(target)) onWrite?.(target);
    const statement = database.prepare(rewritten);
    const wrapped = {
      [native]: statement,
      bind(...values: unknown[]) { return wrap(statement.bind(...values)); },
      first: statement.first.bind(statement), all: statement.all.bind(statement), run: statement.run.bind(statement),
    };
    return wrapped as unknown as D1PreparedStatement;
  };
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => ({
    [native]: statement,
    bind(...values: unknown[]) { return wrap(statement.bind(...values)); },
    first: statement.first.bind(statement), all: statement.all.bind(statement), run: statement.run.bind(statement),
  }) as unknown as D1PreparedStatement;
  return {
    prepare,
    async batch(statements: D1PreparedStatement[]) {
      const unwrapped = statements.map((statement) => {
        const original = (statement as Wrapped)[native];
        if (!original) throw new Error("Non-staging batch statement");
        return original;
      });
      return database.batch(unwrapped);
    },
  } as unknown as DomainDatabase;
}
