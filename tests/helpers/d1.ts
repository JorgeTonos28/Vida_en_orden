import { DatabaseSync } from "node:sqlite";
import { createSqliteD1 } from "../../platform/sqlite/d1.ts";
import { readFileSync, readdirSync } from "node:fs";
import { MCP_SCHEMA_MANIFEST, MCP_SCHEMA_PREFIX_DIGESTS } from "../../lib/mcp/schema/manifest.generated.ts";

export function testDatabase(through = Number.POSITIVE_INFINITY, transform?: (file:string,sql:string)=>string) {
  const sqlite = new DatabaseSync(":memory:");
  const migrations = readdirSync(new URL("../../drizzle/", import.meta.url)).filter((file) => /^\d{4}_.+\.sql$/.test(file) && Number(file.slice(0,4))<=through).sort();
  for (const file of migrations) {const sql=readFileSync(new URL(`../../drizzle/${file}`, import.meta.url), "utf8");sqlite.exec(transform?transform(file,sql):sql);}
  if (migrations.includes("0019_bizarre_sister_grimm.sql")) {
    const installedVersion = Math.max(...MCP_SCHEMA_MANIFEST.sourceMigrations.filter(file => migrations.includes(file)).map(file => Number(file.slice(0, 4))));
    const digest = MCP_SCHEMA_PREFIX_DIGESTS[String(installedVersion) as keyof typeof MCP_SCHEMA_PREFIX_DIGESTS];
    if (!digest) throw new Error(`Missing synthetic manifest prefix ${installedVersion}.`);
    sqlite.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic-owner')").run(installedVersion, digest);
  }
  let fail: ((sql: string) => boolean) | undefined;
  const database = createSqliteD1(sqlite, {
    beforeStatement(sql) { if (fail?.(sql)) throw new Error("Injected batch failure"); },
  });
  return { database, sqlite, close: () => sqlite.close(), migrations, failWhen: (predicate?: (sql: string) => boolean) => { fail = predicate; } };
}
