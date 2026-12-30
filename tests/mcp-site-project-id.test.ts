import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { runtimeInstallationId, runtimeSiteProjectId } from "../lib/mcp/site-project-id.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

test("la identidad privada de Sites se obtiene en runtime y falla cerrado si falta o es inválida", () => {
  const syntheticProjectId = ["appgprj", "abcdefghijklmnopqrstuvwxyz012345"].join("_");
  assert.equal(runtimeSiteProjectId({ MCP_SITE_PROJECT_ID: syntheticProjectId }), syntheticProjectId);
  for (const value of [undefined, "", "synthetic-site", "appgprj_short", ` ${syntheticProjectId} `]) {
    assert.throws(() => runtimeSiteProjectId({ MCP_SITE_PROJECT_ID: value }), /identity is unavailable or invalid/);
  }
});

test("una instalación propia usa su identidad y rechaza configuraciones ambiguas", () => {
  const id = "veo_" + "a".repeat(32);
  assert.equal(runtimeInstallationId({ VEO_INSTALLATION_ID: id }), id);
  assert.throws(() => runtimeInstallationId({ VEO_INSTALLATION_ID: "veo_invalid" }));
  assert.throws(() => runtimeInstallationId({ VEO_INSTALLATION_ID: id, MCP_SITE_PROJECT_ID: "other" }));
  assert.throws(() => runtimeInstallationId({}));
});

test("las rutas de autorización nunca importan la ficha privada compilable", async () => {
  const routes = [
    "app/mcp/route.ts",
    "app/api/mcp/authorization/route.ts",
    "app/api/mcp/qa-permit/route.ts",
    "app/api/mcp/proposals/[proposalId]/route.ts",
  ];
  for (const route of routes) {
    const source = await readFile(path.join(root, route), "utf8");
    assert.match(source, /runtimeInstallationId/);
    assert.doesNotMatch(source, /from\s+["']@\/.openai\/hosting\.json["']/);
  }
});
