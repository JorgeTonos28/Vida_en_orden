import { MCP_SCHEMA_MANIFEST } from "./mcp/schema/manifest.generated.ts";

export const SHOPPING_TABLES = [
  "shopping_aisles", "shopping_branches", "shopping_brands", "shopping_categories", "shopping_establishments",
  "shopping_finance_links", "shopping_import_batches", "shopping_list_items", "shopping_lists", "shopping_locations",
  "shopping_presentations", "shopping_price_observations", "shopping_products", "shopping_receipt_lines", "shopping_receipts",
  "shopping_session_items", "shopping_sessions", "shopping_tax_rules", "shopping_term_links", "shopping_terms", "shopping_variants",
] as const;

const REQUIRED_SHOPPING_TABLES = [
  ...SHOPPING_TABLES,
  ...SHOPPING_TABLES.map(table => `mcp_stage_${table}`),
];

type ShoppingSchemaDatabase = {
  prepare(query: string): {
    bind(...values: unknown[]): {
      all<T = unknown>(): Promise<{ results: T[] }>;
    };
  };
};

/**
 * Code for an existing Site is deployed before the owner installs the fixed
 * v19 manifest. Keep the rest of the app usable in that short transition and
 * expose Shopping only when its business and proposal staging tables exist
 * and the v19 installation marker was committed after verification. The
 * manifest installer creates the tables atomically and writes that marker
 * only after a successful inspection.
 */
export async function isShoppingSchemaReady(database: ShoppingSchemaDatabase) {
  try {
    const result = await database.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name IN (${REQUIRED_SHOPPING_TABLES.map(() => "?").join(",")}) AND EXISTS (SELECT 1 FROM mcp_schema_installation WHERE id=1 AND manifest_version=? AND manifest_digest=?)`,
    ).bind(...REQUIRED_SHOPPING_TABLES, MCP_SCHEMA_MANIFEST.version, MCP_SCHEMA_MANIFEST.digest).all<{ name: string }>();
    return result.results.length === REQUIRED_SHOPPING_TABLES.length;
  } catch {
    return false;
  }
}

