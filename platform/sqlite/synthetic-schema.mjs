import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { MCP_SCHEMA_MANIFEST, MCP_SCHEMA_PREFIX_DIGESTS } from "../../lib/mcp/schema/manifest.generated.ts";
import { createSqliteD1 } from "./d1.ts";

/** Always creates a fresh in-memory database. No path or external credentials are accepted. */
export function createSyntheticDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  try {
    const directory = new URL("../../drizzle/", import.meta.url);
    const migrations = readdirSync(directory).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort();
    if (!migrations.length || migrations.some((name, index) => Number(name.slice(0, 4)) !== index)) {
      throw new Error("Synthetic migrations must be contiguous");
    }
    for (const name of migrations) sqlite.exec(readFileSync(new URL(name, directory), "utf8"));
    const version = Math.max(...MCP_SCHEMA_MANIFEST.sourceMigrations.map(name => Number(name.slice(0, 4))));
    const digest = MCP_SCHEMA_PREFIX_DIGESTS[String(version)];
    if (!digest) throw new Error("Synthetic schema digest unavailable");
    sqlite.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic-owner')")
      .run(version, digest);
    return { sqlite, database: createSqliteD1(sqlite) };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
