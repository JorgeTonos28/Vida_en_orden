import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const next = fileURLToPath(new URL("../../node_modules/next/dist/bin/next", import.meta.url));
const result = spawnSync(process.execPath, [next, "build", "--webpack"], {
  cwd: fileURLToPath(new URL("../../", import.meta.url)),
  env: { ...process.env, ...(process.argv.includes("--runtime") ? { VEO_NODE_BUILD: "1" } : { VEO_NODE_POC: "1" }), NEXT_TELEMETRY_DISABLED: "1" },
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
