import { lstatSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";

type Environment = Record<string, string | undefined>;

function absolutePath(value: string | undefined, name: string) {
  if (!value || !isAbsolute(value) || resolve(value) !== value) throw new Error(name + " must be an absolute normalized path");
  return value;
}

export function syntheticDirectory(env: Environment) {
  if (env.VEO_RUNTIME_MODE !== "synthetic") throw new Error("Explicit synthetic runtime mode is required");
  for (const name of ["MCP_SITE_PROJECT_ID", "MCP_OWNER_USER_ID", "MCP_OWNER_EMAIL", "MCP_PRODUCTION_EXECUTION_RELEASE_ID"]) {
    if (env[name]) throw new Error("Production configuration is not accepted in synthetic mode");
  }
  if (env.MCP_BUSINESS_WRITES_ENABLED === "true" || env.MCP_PRODUCTION_EXECUTION_ENABLED === "true") {
    throw new Error("Production execution is not accepted in synthetic mode");
  }
  return absolutePath(env.VEO_DATA_DIR, "VEO_DATA_DIR");
}

export function syntheticRuntimeConfig(env: Environment) {
  const directory = syntheticDirectory(env);
  const identityMode = env.VEO_SYNTHETIC_IDENTITY ?? "bootstrap";
  if (!["bootstrap", "oauth"].includes(identityMode)) throw new Error("Invalid synthetic identity mode");
  if (env.VEO_BIND_HOST && env.VEO_BIND_HOST !== "127.0.0.1") throw new Error("Synthetic runtime must bind to loopback");
  const portText = env.VEO_PORT ?? "3443";
  if (!/^\d{1,5}$/.test(portText) || Number(portText) > 65535) throw new Error("Invalid runtime port");
  const keyFile = absolutePath(env.VEO_TLS_KEY_FILE, "VEO_TLS_KEY_FILE");
  const certFile = absolutePath(env.VEO_TLS_CERT_FILE, "VEO_TLS_CERT_FILE");
  for (const path of [keyFile, certFile]) {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("TLS files must be regular local files");
  }
  const bootstrapToken = env.VEO_SYNTHETIC_BOOTSTRAP_TOKEN, mcpToken = env.VEO_SYNTHETIC_MCP_TOKEN;
  if (!bootstrapToken || !mcpToken || !/^[a-f0-9]{64}$/.test(bootstrapToken) || !/^[a-f0-9]{64}$/.test(mcpToken) || bootstrapToken === mcpToken) {
    throw new Error("Distinct synthetic runtime tokens are required");
  }
  return { directory, port: Number(portText), keyFile, certFile, bootstrapToken, mcpToken, identityMode };
}

export type SyntheticRuntimeConfig = ReturnType<typeof syntheticRuntimeConfig>;
