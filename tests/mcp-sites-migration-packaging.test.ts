import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { packageExistingSiteUpdate } from "../scripts/package-existing-site-update.mjs";
import { packageSiteD1Migrations, readSiteD1MigrationMode } from "../scripts/vite/site-migration-packaging.ts";
import { sites } from "../scripts/vite/sites-vite-plugin.ts";

const repositoryRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const sourceDrizzle = resolve(repositoryRoot, "drizzle");

async function treeDigest(root: string): Promise<string> {
  async function collect(path: string): Promise<Array<{ path: string; hash: string }>> {
    const entries = await readdir(path, { withFileTypes: true });
    const files = await Promise.all(entries.map(async entry => {
      const fullPath = join(path, entry.name);
      if (entry.isDirectory()) return collect(fullPath);
      const content = await readFile(fullPath);
      return [{ path: relative(root, fullPath), hash: createHash("sha256").update(content).digest("hex") }];
    }));
    return files.flat();
  }
  return createHash("sha256").update(JSON.stringify((await collect(root)).flat().sort((a, b) => a.path.localeCompare(b.path)))).digest("hex");
}

async function withTempDirectory<T>(callback: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "vida-en-orden-sites-migrations-"));
  try { return await callback(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test("una instalación nueva conserva byte a byte la cadena nativa completa", async () => {
  await withTempDirectory(async directory => {
    const output = join(directory, "dist", ".openai", "drizzle");
    assert.equal(await readSiteD1MigrationMode(directory), "native", "without a project policy, fresh installs stay native");
    const sourceHash = await treeDigest(sourceDrizzle);
    await packageSiteD1Migrations(sourceDrizzle, output, "native");
    assert.equal(await treeDigest(output), sourceHash);

    const journal = JSON.parse(await readFile(join(output, "meta", "_journal.json"), "utf8")) as { entries: Array<{ tag: string }> };
    assert.equal(journal.entries.length, 34);
    assert.ok(journal.entries.some(entry => entry.tag === "0008_mcp_proposal_engine"));
    assert.ok(journal.entries.some(entry => entry.tag === "0015_married_butterfly"));
    assert.ok(journal.entries.some(entry => entry.tag.startsWith("0016_")));
    assert.ok(journal.entries.some(entry => entry.tag === "0017_issue41_recharge_accounting"));
    assert.ok(journal.entries.some(entry => entry.tag === "0020_warm_praxagora"));
    assert.ok(journal.entries.some(entry => entry.tag === "0021_brave_iron_patriot"));
    assert.ok(journal.entries.some(entry => entry.tag === "0026_issue59_internal_notifications"));
    assert.ok(journal.entries.some(entry => entry.tag === "0027_issue43_invited_memberships"));
    assert.ok(journal.entries.some(entry => entry.tag === "0028_daffy_carmella_unuscione"));
    assert.ok(journal.entries.some(entry => entry.tag === "0029_superb_pride"));
    assert.ok(journal.entries.some(entry => entry.tag === "0031_budget_allocation_detail"));
    assert.ok(journal.entries.some(entry => entry.tag === "0032_issue55_user_task_preferences"));
    assert.ok(journal.entries.some(entry => entry.tag === "0033_steady_nighthawk"));
  });
});

test("un Site existente genera un artefacto de solo código sin volver a empaquetar DDL", async () => {
  await withTempDirectory(async directory => {
    const source = join(directory, "drizzle");
    const config = join(await makeOpenAi(directory), "site-build.json");
    const output = join(directory, "dist", ".openai", "drizzle");
    await cp(sourceDrizzle, source, { recursive: true });
    await writeFile(config, JSON.stringify({ d1Migrations: "existing-site-code-only" }));
    await mkdirWithStaleMigration(output);
    const sourceHash = await treeDigest(source);
    const mode = await readSiteD1MigrationMode(directory);
    assert.equal(mode, "existing-site-code-only");
    await packageSiteD1Migrations(source, output, mode);
    await assert.rejects(access(output), { code: "ENOENT" });
    assert.equal(await treeDigest(source), sourceHash, "canonical migrations remain untouched in the source tree");

    const collisionSql = (await readFile(join(source, "0008_mcp_proposal_engine.sql"), "utf8"))
      .match(/CREATE TABLE mcp_installation[^;]*;/)?.[0];
    assert.ok(collisionSql);
    const syntheticD1 = new DatabaseSync(":memory:");
    try {
      syntheticD1.exec("CREATE TABLE mcp_installation(id INTEGER PRIMARY KEY CHECK(id=1), installation_id TEXT NOT NULL, business_revision INTEGER NOT NULL DEFAULT 0)");
      syntheticD1.exec("INSERT INTO mcp_installation(id,installation_id) VALUES(1,'synthetic-installation')");
      syntheticD1.exec("CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)");
      syntheticD1.exec("INSERT INTO d1_migrations(id,name,applied_at) VALUES(8,'native-history-preserved','2026-11-29T00:00:00Z')");
      syntheticD1.exec("CREATE TABLE business_rows(id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
      syntheticD1.exec("INSERT INTO business_rows(value) VALUES('synthetic business row')");

      const schemaBefore = syntheticD1.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
      const ledgerBefore = syntheticD1.prepare("SELECT id,name,applied_at FROM d1_migrations ORDER BY id").all();
      const businessBefore = syntheticD1.prepare("SELECT id,value FROM business_rows ORDER BY id").all();
      assert.throws(() => syntheticD1.exec(collisionSql!), /already exists/);

      // The existing-Site package is empty, so no Sites migration can be replayed.
      assert.deepEqual(syntheticD1.prepare("SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all(), schemaBefore);
      assert.deepEqual(syntheticD1.prepare("SELECT id,name,applied_at FROM d1_migrations ORDER BY id").all(), ledgerBefore);
      assert.deepEqual(syntheticD1.prepare("SELECT id,value FROM business_rows ORDER BY id").all(), businessBefore);
      assert.equal(syntheticD1.prepare("SELECT COUNT(*) AS count FROM mcp_installation").get()?.count, 1);
    } finally { syntheticD1.close(); }
  });
});

test("el TAR final de un Site existente no permite que el empaquetador nativo vuelva a añadir drizzle", async () => {
  await withTempDirectory(async directory => {
    const project = join(directory, "project");
    const openAi = await makeOpenAi(project);
    const builtOpenAi = join(project, "dist", ".openai");
    await mkdir(builtOpenAi, { recursive: true });
    await writeFile(join(openAi, "hosting.json"), JSON.stringify({ project_id: "synthetic-sites-project", d1: "DB", r2: null, capabilities: ["mcp"] }));
    await writeFile(join(openAi, "site-build.json"), JSON.stringify({ d1Migrations: "existing-site-code-only" }));
    await writeFile(join(builtOpenAi, "hosting.json"), JSON.stringify({ project_id: "synthetic-sites-project", d1: "DB", r2: null, capabilities: ["mcp"] }));
    await mkdir(join(project, "dist", "server"), { recursive: true });
    await writeFile(join(project, "dist", "server", "index.js"), "synthetic worker release");
    await cp(sourceDrizzle, join(project, "drizzle"), { recursive: true });
    const sourceHash = await treeDigest(join(project, "drizzle"));

    const helper = join(directory, "sites-package-helper.mjs");
    await writeFile(helper, [
      'import { cpSync, existsSync, mkdirSync } from "node:fs";',
      'import { execFileSync } from "node:child_process";',
      'import { join } from "node:path";',
      'const [projectRoot, archive] = process.argv.slice(2);',
      'const migrations = join(projectRoot, "drizzle");',
      'if (existsSync(migrations)) { mkdirSync(join(projectRoot, "dist/.openai"), { recursive: true }); cpSync(migrations, join(projectRoot, "dist/.openai/drizzle"), { recursive: true }); }',
      'execFileSync("tar", ["-C", projectRoot, "-czf", archive, "dist"]);',
    ].join("\n"));
    const archive = join(directory, "existing-site-update.tar.gz");
    await packageExistingSiteUpdate({ project, archive, sitesPackageHelper: helper });

    const entries = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    assert.ok(entries.includes("dist/server/index.js"));
    assert.ok(entries.includes("dist/.openai/hosting.json"));
    assert.equal(entries.some(entry => entry.includes("/drizzle/") || entry.endsWith(".sql")), false);
    const manifest = JSON.parse(execFileSync("tar", ["-xOf", archive, "dist/.openai/hosting.json"], { encoding: "utf8" })) as { d1?: string };
    assert.equal(manifest.d1, "DB");
    assert.equal(await treeDigest(join(project, "drizzle")), sourceHash, "canonical migrations remain untouched");
  });
});

test("rechaza una política de migraciones desconocida en lugar de empaquetar una cadena ambigua", async () => {
  await withTempDirectory(async directory => {
    await writeFile(join(await makeOpenAi(directory), "site-build.json"), JSON.stringify({ d1Migrations: "guess" }));
    await assert.rejects(readSiteD1MigrationMode(directory), /d1Migrations must be/);
  });
});

test("el hook de build de Sites honra la política existente y limpia una carpeta drizzle obsoleta", async () => {
  await withTempDirectory(async directory => {
    await cp(sourceDrizzle, join(directory, "drizzle"), { recursive: true });
    const openAiDirectory = await makeOpenAi(directory);
    await writeFile(join(openAiDirectory, "hosting.json"), JSON.stringify({ project_id: "synthetic-sites-project", d1: "DB", r2: null, capabilities: ["mcp"] }));
    await writeFile(join(openAiDirectory, "site-build.json"), JSON.stringify({ d1Migrations: "existing-site-code-only" }));
    const staleBundle = join(directory, "dist", ".openai", "drizzle");
    await mkdir(staleBundle, { recursive: true });
    await writeFile(join(staleBundle, "0008_mcp_proposal_engine.sql"), "CREATE TABLE mcp_installation (id INTEGER PRIMARY KEY);");

    const plugin = sites();
    (plugin.configResolved as (config: unknown) => void)({ root: directory, command: "build" });
    await (plugin.closeBundle as () => Promise<void>).call(plugin);

    assert.equal(await readFile(join(directory, "dist", ".openai", "hosting.json"), "utf8"), JSON.stringify({ project_id: "synthetic-sites-project", d1: "DB", r2: null, capabilities: ["mcp"] }));
    await assert.rejects(access(join(directory, "dist", ".openai", "drizzle")), { code: "ENOENT" });
  });
});

async function mkdirWithStaleMigration(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "stale.sql"), "CREATE TABLE stale(value TEXT);");
}

async function makeOpenAi(root: string): Promise<string> {
  const directory = join(root, ".openai");
  await mkdir(directory, { recursive: true });
  return directory;
}
