import assert from "node:assert/strict";
import test from "node:test";
import { handleMcpRequest, MCP_TOOL_DEFINITIONS } from "../lib/mcp/server.ts";
import { PROPOSAL_TOOL_DEFINITIONS } from "../lib/mcp/plans/tools.ts";
import { MCP_CLIENT_CAPABILITIES_META, MCP_CLIENT_INFO_META, MCP_HEADER_METHOD, MCP_HEADER_NAME,
  MCP_HEADER_PROTOCOL_VERSION, MCP_PROTOCOL_VERSION, MCP_PROTOCOL_VERSION_META } from "../lib/mcp/protocol.ts";

function request(method: string, name?: string) {
  return new Request("https://veo.example.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", [MCP_HEADER_METHOD]: method,
      [MCP_HEADER_PROTOCOL_VERSION]: MCP_PROTOCOL_VERSION, ...(name ? { [MCP_HEADER_NAME]: name } : {}),
      "oai-authenticated-user-id": "owner", "oai-authenticated-user-email": "owner@example.test" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...(name ? { name, arguments: {} } : {}),
      _meta: { [MCP_PROTOCOL_VERSION_META]: MCP_PROTOCOL_VERSION,
        [MCP_CLIENT_INFO_META]: { name: "synthetic", version: "1" }, [MCP_CLIENT_CAPABILITIES_META]: {} } } }),
  });
}
const deps = { database: { prepare() { throw new Error("Unexpected database access"); } },
  ownerPolicy: { ownerUserId: "owner", ownerEmail: "owner@example.test" }, catalogProposalsDisabled: true };

test("experimental catalog preserves 50 contracts while denying proposal execution", async () => {
  const response = await handleMcpRequest(request("tools/list"), deps);
  const body = await response.json() as { result: { tools: unknown[] } };
  assert.equal(body.result.tools.length, 50);
  assert.deepEqual(body.result.tools, [...MCP_TOOL_DEFINITIONS, ...PROPOSAL_TOOL_DEFINITIONS]);
  for (const tool of PROPOSAL_TOOL_DEFINITIONS) {
    const denied = await handleMcpRequest(request("tools/call", tool.name), deps);
    assert.equal(denied.status, 403, tool.name);
  }
});
