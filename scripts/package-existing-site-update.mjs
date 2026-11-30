import { execFileSync } from "node:child_process";
import { access, cp, copyFile, mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readSiteD1MigrationMode } from "./vite/site-migration-packaging.ts";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

export async function packageExistingSiteUpdate({ project = projectRoot, archive, sitesPackageHelper }) {
  const root = path.resolve(project);
  const destination = path.resolve(archive ?? "");
  const helper = path.resolve(sitesPackageHelper ?? "");
  if (!archive || !path.isAbsolute(archive) || path.relative(root, destination).split(path.sep)[0] !== "..") {
    throw new Error("Provide a new absolute archive path outside the project.");
  }
  if (!sitesPackageHelper || !path.isAbsolute(sitesPackageHelper)) {
    throw new Error("Provide the absolute path to the Sites package-site.mjs helper.");
  }
  try {
    await access(destination);
    throw new Error("The archive destination already exists; preserve it and choose a new path.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const mode = await readSiteD1MigrationMode(root);
  if (mode !== "existing-site-code-only") {
    throw new Error("This packager is only for existing-site-code-only updates.");
  }
  const sourceHostingPath = path.join(root, ".openai", "hosting.json");
  const builtHostingPath = path.join(root, "dist", ".openai", "hosting.json");
  const workerPath = path.join(root, "dist", "server", "index.js");
  const sourceHosting = JSON.parse(await readFile(sourceHostingPath, "utf8"));
  const builtHosting = JSON.parse(await readFile(builtHostingPath, "utf8"));
  if (sourceHosting.project_id !== builtHosting.project_id || sourceHosting.d1 !== builtHosting.d1) {
    throw new Error("The built hosting manifest does not match the Site source project and D1 binding.");
  }
  if (sourceHosting.static != null || builtHosting.static != null) {
    throw new Error("Existing Site code-only packaging expects a Worker artifact.");
  }
  await stat(workerPath);
  const builtMigrations = path.join(root, "dist", ".openai", "drizzle");
  try {
    await access(builtMigrations);
    throw new Error("The existing-Site build still contains dist/.openai/drizzle; rebuild before packaging.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  const stage = await mkdtemp(path.join(tmpdir(), "vida-en-orden-sites-code-only-"));
  let packaged = false;
  try {
    await mkdir(path.join(stage, ".openai"), { recursive: true });
    await copyFile(sourceHostingPath, path.join(stage, ".openai", "hosting.json"));
    await cp(path.join(root, "dist"), path.join(stage, "dist"), { recursive: true });
    // Deliberately omit the root drizzle/ tree. Sites' generic packager copies
    // that directory unconditionally, so it receives this sanitized project
    // containing only the already-built code artifact and Site manifest.
    execFileSync(process.execPath, [helper, stage, destination], { stdio: "inherit" });
    const entries = execFileSync("tar", ["-tzf", destination], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
    if (!entries.includes("dist/server/index.js") || !entries.includes("dist/.openai/hosting.json")) {
      throw new Error("The packaged archive is missing its Worker entrypoint or Sites manifest.");
    }
    if (entries.some(entry => entry.includes("/drizzle/") || entry.endsWith(".sql"))) {
      throw new Error("The existing-Site archive contains D1 migration files.");
    }
    packaged = true;
    return destination;
  } finally {
    if (!packaged) await rm(destination, { force: true });
    await rm(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const archiveIndex = args.indexOf("--archive");
    const helperIndex = args.indexOf("--sites-package-helper");
    if (archiveIndex < 0 || helperIndex < 0 || !args[archiveIndex + 1] || !args[helperIndex + 1] || args.length !== 4) {
      throw new Error("Usage: node scripts/package-existing-site-update.mjs --archive <absolute-path> --sites-package-helper <absolute-path>");
    }
    const archive = await packageExistingSiteUpdate({ archive: args[archiveIndex + 1], sitesPackageHelper: args[helperIndex + 1] });
    process.stdout.write(`${JSON.stringify({ archive })}\n`);
  } catch (error) {
    process.stderr.write(`${error?.message ?? "Unable to package existing-Site code update."}\n`);
    process.exitCode = 1;
  }
}
