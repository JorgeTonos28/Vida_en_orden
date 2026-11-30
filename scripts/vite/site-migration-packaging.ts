import { access, cp, mkdir, readFile, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

export type SiteD1MigrationMode = "native" | "existing-site-code-only";

type SiteBuildConfiguration = {
  d1Migrations?: SiteD1MigrationMode;
};

export async function readSiteD1MigrationMode(root: string): Promise<SiteD1MigrationMode> {
  const configPath = resolve(root, ".openai", "site-build.json");
  let text: string;
  try {
    text = await readFile(configPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "native";
    throw error;
  }

  let configuration: SiteBuildConfiguration;
  try {
    configuration = JSON.parse(text) as SiteBuildConfiguration;
  } catch {
    throw new Error(".openai/site-build.json must contain valid JSON.");
  }

  const mode = configuration.d1Migrations ?? "native";
  if (mode !== "native" && mode !== "existing-site-code-only") {
    throw new Error("d1Migrations must be 'native' or 'existing-site-code-only'.");
  }
  return mode;
}

/**
 * New Sites carry the complete canonical migration chain. An existing Site
 * whose D1 is already installed gets a code-only artifact, so Sites cannot
 * replay either app or MCP DDL from a rewritten migration journal. Its native
 * D1 history stays under Sites control; MCP structure changes remain explicit
 * owner actions through /admin/mcp-schema.
 */
export async function packageSiteD1Migrations(
  source: string,
  destination: string,
  mode: SiteD1MigrationMode,
): Promise<void> {
  await rm(destination, { recursive: true, force: true });

  if (mode === "existing-site-code-only") return;
  if (mode !== "native") throw new Error("Unsupported D1 migration mode.");

  try {
    await access(source);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  await mkdir(dirname(destination), { recursive: true });
  await cp(source, destination, { recursive: true });
}
