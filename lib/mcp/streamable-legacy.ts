import { authenticateMcpRequest, McpAuthenticationError } from "./auth.ts";
import { handleMcpRequest } from "./server.ts";
import { hasRequestId, isJsonRpcRequest, jsonRpcErrorBody, jsonRpcResponse, MCP_CLIENT_CAPABILITIES_META,
  MCP_CLIENT_INFO_META, MCP_HEADER_METHOD, MCP_HEADER_NAME, MCP_HEADER_PROTOCOL_VERSION, MCP_PROTOCOL_VERSION,
  MCP_PROTOCOL_VERSION_META } from "./protocol.ts";
import { readBoundedJson } from "./plans/limits.ts";

const versions = new Set(["2025-11-25", "2025-06-18", "2025-03-26"]);
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/**
 * Stateless Streamable HTTP bridge for the synthetic Node runtime.
 * Modern requests retain their original validation and wire format.
 */
export async function handleLegacyMcpRequest(request: Request, dependencies: Parameters<typeof handleMcpRequest>[1]): Promise<Response | null> {
  const version = request.headers.get(MCP_HEADER_PROTOCOL_VERSION);
  if (version && !versions.has(version)) return null;
  try { authenticateMcpRequest(request, dependencies.ownerPolicy); }
  catch (error) {
    return json(jsonRpcErrorBody(null, -32001, "Identidad MCP no autorizada."),
      error instanceof McpAuthenticationError ? error.status : 503);
  }
  if (request.method !== "POST" || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return null;
  }
  let body: unknown;
  try { body = await readBoundedJson(request, 64 * 1024); }
  catch { return json(jsonRpcErrorBody(null, -32700, "JSON inválido o excedido."), 400); }
  if (!isJsonRpcRequest(body)) return json(jsonRpcErrorBody(null, -32600, "Solicitud inválida."), 400);
  if (!version && body.method !== "initialize") return json(jsonRpcErrorBody(body.id, -32600, "Falta la versión MCP."), 400);
  if (body.method === "initialize") {
    const params = body.params;
    if (!hasRequestId(body) || !params || typeof params.protocolVersion !== "string" || !record(params.capabilities) ||
        !record(params.clientInfo) || typeof params.clientInfo.name !== "string" || typeof params.clientInfo.version !== "string") {
      return json(jsonRpcErrorBody(body.id, -32602, "Inicialización inválida."), 400);
    }
    const selected = versions.has(params.protocolVersion) ? params.protocolVersion : "2025-11-25";
    return json(jsonRpcResponse(body.id, { protocolVersion: selected, capabilities: { tools: {} },
      serverInfo: { name: "vida-en-orden", version: "0.1.0" } }));
  }
  if (!hasRequestId(body)) {
    return new Response(null, { status: 202, headers: { "cache-control": "no-store" } });
  }
  if (body.method === "ping") return json(jsonRpcResponse(body.id, {}));
  if (body.method !== "tools/list" && body.method !== "tools/call") {
    return json(jsonRpcErrorBody(body.id, -32601, "Método no encontrado."));
  }
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.set(MCP_HEADER_PROTOCOL_VERSION, MCP_PROTOCOL_VERSION);
  headers.set(MCP_HEADER_METHOD, body.method);
  if (body.method === "tools/call" && typeof body.params?.name === "string") headers.set(MCP_HEADER_NAME, body.params.name);
  const params = { ...body.params, _meta: { [MCP_PROTOCOL_VERSION_META]: MCP_PROTOCOL_VERSION,
    [MCP_CLIENT_INFO_META]: { name: "streamable-http-client", version: "legacy" }, [MCP_CLIENT_CAPABILITIES_META]: {} } };
  const translated = new Request(request.url, { method: "POST", headers, body: JSON.stringify({ ...body, params }) });
  const response = await handleMcpRequest(translated, dependencies);
  const result = await response.json() as { result?: Record<string, unknown> };
  if (result.result) {
    delete result.result.resultType;
    delete result.result.ttlMs;
    delete result.result.cacheScope;
    if (version === "2025-03-26") delete result.result.structuredContent;
  }
  return json(result, response.status);
}
