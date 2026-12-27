import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getPlatformProxy, unstable_splitSqlQuery, type PlatformProxy } from "wrangler";
import { ProposalEngine } from "../lib/mcp/plans/engine.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { syntheticQaAuthorizer } from "./helpers/qa-authorization.ts";

test("D1/workerd conserva atomicidad y auditoría de lotes de 40 listas", async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-shopping-batch-"));
  let proxy: PlatformProxy<{ DB: D1Database }> | undefined;
  try {
    const config = join(root, "wrangler.json");
    writeFileSync(config, JSON.stringify({ name: "veo-synthetic-batch", compatibility_date: "2026-05-15",
      compatibility_flags: ["nodejs_compat"], d1_databases: [{ binding: "DB", database_name: "synthetic", database_id: "00000000-0000-4000-8000-000000000000" }] }));
    proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: config, envFiles: [], persist: false, remoteBindings: false });
    const db = proxy.env.DB;
    const files = readdirSync(new URL("../drizzle/", import.meta.url)).filter(file => /^\d{4}.*\.sql$/.test(file)).sort();
    for (const file of files) {
      const sql = unstable_splitSqlQuery(readFileSync(new URL("../drizzle/" + file, import.meta.url), "utf8"));
      await db.batch(sql.map(statement => db.prepare(statement)));
    }
    const manifest = await import("../lib/mcp/schema/manifest.generated.ts");
    await db.prepare("INSERT INTO mcp_schema_installation(id,manifest_version,manifest_digest,installed_at,installed_by) VALUES(1,?,?,1,'synthetic')").bind(manifest.MCP_SCHEMA_MANIFEST.version, manifest.MCP_SCHEMA_MANIFEST.digest).run();
    const actor = { userId: "synthetic-owner", email: "owner@example.test", fullName: null };
    const engine = new ProposalEngine(db, { actor, registry: actionRegistry, executionEnabled: true,
      authorizeExecution: syntheticQaAuthorizer(db, actor, actionRegistry),
      verifier: { channel: "isolated-test", async verify(proof, challenge) {
        if (proof !== challenge) throw Error("Test denied");
        return { credentialId: "synthetic-key" };
      } } });
    const ids = Array.from({ length: 40 }, (_, i) => `synthetic-list-${i}`);
    await db.batch(ids.map(id => db.prepare("INSERT INTO shopping_lists(id,owner_id,name,status,is_template,created_at,updated_at) VALUES(?,? ,?,'open',0,'2026-12-01','2026-12-01')").bind(id, actor.userId, id)));
    const plan = await engine.prepare([{ actionId: "batch", kind: "shopping.list.delete_empty_batch", input: { ids } }]);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE owner_id=?").bind(actor.userId).first<{ n: number }>())?.n, 40);
    const challenge = await engine.requestApproval(plan.proposalId);
    await engine.approve(plan.proposalId, challenge.challenge, challenge.challenge);
    const receipt = await engine.commit(plan.proposalId, plan.revision, plan.digest, "synthetic-batch");
    assert.deepEqual(await engine.commit(plan.proposalId, plan.revision, plan.digest, "synthetic-batch"), receipt);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE owner_id=?").bind(actor.userId).first<{ n: number }>())?.n, 0);
    assert.equal((await db.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id=? AND entity_type='shopping_list' AND action='deleted_empty'").bind(actor.userId).first<{ n: number }>())?.n, 40);
  } finally {
    await proxy?.dispose();
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
