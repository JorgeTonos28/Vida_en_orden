import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import vinext from "vinext";
import { defineConfig } from "vite";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";
import { sites } from "./scripts/vite/sites-vite-plugin";
import { connectorPreview } from "./scripts/vite/connector-preview-plugin.mjs";

const VIDA_EN_ORDEN_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = JSON.parse(readFileSync(resolve(process.cwd(), ".openai/hosting.json"), "utf8"));

const RELEASE_SHA = /^[a-f0-9]{40}$/;
const requestedReleaseId = process.env.MCP_BUILD_RELEASE_ID?.trim() || null;
if (requestedReleaseId && !RELEASE_SHA.test(requestedReleaseId)) {
  throw new Error("MCP_BUILD_RELEASE_ID must be a full lowercase Git commit SHA.");
}
let sourceCommitId: string | null = null;
try {
  const value = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  if (RELEASE_SHA.test(value)) sourceCommitId = value;
} catch {
  // A prepared Sites archive may not include Git metadata; its caller must stamp the verified source SHA.
}
if (requestedReleaseId && sourceCommitId && requestedReleaseId !== sourceCommitId) {
  throw new Error("MCP_BUILD_RELEASE_ID must match the source commit used for this build.");
}
const mcpBuildReleaseId = requestedReleaseId ?? sourceCommitId;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "vida-en-orden-d1",
          database_id: VIDA_EN_ORDEN_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "vida-en-orden-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command }) => {
  configureToolEnvironment(process.cwd());

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    define: {
      __MCP_BUILD_RELEASE_ID__: JSON.stringify(mcpBuildReleaseId),
      __VEO_RECOVERY_READ_ONLY__: JSON.stringify(process.env.VEO_BUILD_RECOVERY_READ_ONLY === "true"),
    },
    server: {
      ...(managedLinux
        ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] }
        : {}),
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      connectorPreview(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: {
          ...localBindingConfig,
          ...(command === "serve"
            ? {
                services: [
                  {
                    binding: "CONNECTORS",
                    service: "sites-connector-preview",
                    entrypoint: "ConnectorPreview",
                  },
                ],
              }
            : {}),
        },
        ...(command === "serve"
          ? {
              auxiliaryWorkers: [
                {
                  config: {
                    name: "sites-connector-preview",
                    main: "./scripts/connector-preview/worker.mjs",
                    compatibility_date: "2026-05-15",
                  },
                },
              ],
            }
          : {}),
      }),
    ],
  };
});
