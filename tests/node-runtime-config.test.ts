import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { syntheticDirectory, syntheticRuntimeConfig } from "../platform/node/config.ts";
import { syntheticStorageCommand } from "../platform/node/storage-cli.ts";

test("runtime configuration fails closed and storage commands require explicit synthetic mode", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-config-test-"));
  try {
    const key = join(root, "synthetic.key"), cert = join(root, "synthetic.crt");
    writeFileSync(key, "test fixture"); writeFileSync(cert, "test fixture");
    const env = {
      VEO_RUNTIME_MODE: "synthetic", VEO_DATA_DIR: join(root, "installation"), VEO_PORT: "0",
      VEO_TLS_KEY_FILE: key, VEO_TLS_CERT_FILE: cert,
      VEO_SYNTHETIC_BOOTSTRAP_TOKEN: randomBytes(32).toString("hex"), VEO_SYNTHETIC_MCP_TOKEN: randomBytes(32).toString("hex"),
    };
    assert.equal(syntheticRuntimeConfig(env).port, 0);
    assert.throws(() => syntheticDirectory({ ...env, VEO_RUNTIME_MODE: "production" }));
    assert.throws(() => syntheticDirectory({ ...env, MCP_SITE_PROJECT_ID: "not-allowed" }));
    assert.throws(() => syntheticDirectory({ ...env, MCP_BUSINESS_WRITES_ENABLED: "true" }));
    assert.throws(() => syntheticRuntimeConfig({ ...env, VEO_BIND_HOST: "0.0.0.0" }));
    assert.throws(() => syntheticRuntimeConfig({ ...env, VEO_PORT: "65536" }));
    assert.throws(() => syntheticRuntimeConfig({ ...env, VEO_SYNTHETIC_MCP_TOKEN: env.VEO_SYNTHETIC_BOOTSTRAP_TOKEN }));
    assert.throws(() => syntheticRuntimeConfig({ ...env, VEO_DATA_DIR: "relative" }));
    await assert.rejects(syntheticStorageCommand("init", { ...env, VEO_RUNTIME_MODE: "production" }));
    assert.equal((await syntheticStorageCommand("init", env)).migrations, 35);
    await assert.rejects(syntheticStorageCommand("init", env));
    assert.equal((await syntheticStorageCommand("verify", env)).migrations, 35);
    assert.equal((await syntheticStorageCommand("migrate", env) as { applied: number }).applied, 0);
    const backup = { ...env, VEO_BACKUP_DIR: join(root, "backup") };
    await syntheticStorageCommand("backup", backup);
    const restored = { ...backup, VEO_DATA_DIR: join(root, "restored") };
    assert.equal((await syntheticStorageCommand("restore", restored)).migrations, 35);
    await assert.rejects(syntheticStorageCommand("restore", restored));
  } finally {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-config-test-")) throw Error("Unexpected temporary path");
    rmSync(root, { recursive: true, force: true });
  }
});
