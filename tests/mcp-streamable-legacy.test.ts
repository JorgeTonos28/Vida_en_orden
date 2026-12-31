import assert from "node:assert/strict";
import test from "node:test";
import { handleLegacyMcpRequest } from "../lib/mcp/streamable-legacy.ts";
import { MCP_PROTOCOL_VERSION } from "../lib/mcp/protocol.ts";

const dependencies = { database: { prepare() { throw new Error("Unexpected database access"); } },
  ownerPolicy: { ownerUserId: "owner", ownerEmail: "owner@example.test" }, catalogProposalsDisabled: true };
function request(method: string, params: Record<string, unknown> = {}, version?: string, authenticated = true, id: number | null = 1) {
  return new Request("https://veo.example.test/mcp", { method: "POST", headers: {
    "content-type": "application/json", ...(version ? { "MCP-Protocol-Version": version } : {}),
    ...(authenticated ? { "oai-authenticated-user-id": "owner", "oai-authenticated-user-email": "owner@example.test" } : {}),
  }, body: JSON.stringify({ jsonrpc: "2.0", ...(id === null ? {} : { id }), method, params }) });
}
const handle = (method: string, params?: Record<string, unknown>, version?: string, authenticated?: boolean, id?: number | null) =>
  handleLegacyMcpRequest(request(method, params, version, authenticated, id), dependencies);

test("Streamable HTTP negotiates versions and preserves read-only tool contracts", async () => {
  const init = await handle("initialize", { protocolVersion: "2025-11-25", capabilities: {},
    clientInfo: { name: "synthetic-client", version: "1" } });
  assert.equal(init?.status, 200);
  const initialized = await init!.json() as { result: { protocolVersion: string; capabilities: unknown } };
  assert.equal(initialized.result.protocolVersion, "2025-11-25");
  assert.deepEqual(initialized.result.capabilities, { tools: {} });
  assert.equal((await handle("notifications/initialized", {}, "2025-11-25", true, null))?.status, 202);
  const list = await handle("tools/list", {}, "2025-11-25");
  const body = await list!.json() as { result: { tools: { name: string }[]; resultType?: string; ttlMs?: number } };
  assert.equal(body.result.tools.length, 50);
  assert.equal(body.result.resultType, undefined);
  assert.equal(body.result.ttlMs, undefined);
  const read = await handle("tools/call", { name: "get_my_profile", arguments: {} }, "2025-11-25");
  const profile = await read!.json() as { result: { content: unknown[]; structuredContent: unknown; resultType?: string } };
  assert.ok(profile.result.content.length);
  assert.ok(profile.result.structuredContent);
  assert.equal(profile.result.resultType, undefined);
  assert.equal((await handle("tools/call", { name: "commit_approved_change_plan" }, "2025-11-25"))?.status, 403);
  const old = await handle("tools/call", { name: "get_my_profile" }, "2025-03-26");
  assert.equal((await old!.json() as { result: { structuredContent?: unknown } }).result.structuredContent, undefined);
  assert.equal((await handle("ping", {}, "2025-06-18"))?.status, 200);
});

test("legacy transport fails closed and leaves the modern protocol untouched", async () => {
  assert.equal((await handle("initialize", { protocolVersion: "2025-11-25" }, undefined, false))?.status, 401);
  assert.equal((await handle("initialize", {}))?.status, 400);
  assert.equal((await handle("tools/list"))?.status, 400);
  assert.equal(await handle("tools/list", {}, MCP_PROTOCOL_VERSION), null);
});
