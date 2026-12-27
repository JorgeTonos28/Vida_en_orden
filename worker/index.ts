import handler from "vinext/server/fetch-handler";
import { recoveryReadOnly, writesSuspended, type WriteEnvironment } from "../lib/maintenance/write-suspension";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const paused = writesSuspended(env as unknown as WriteEnvironment);
    const path = new URL(request.url).pathname;
    // MCP reads use POST. The schema installer and narrowly scoped owner WebAuthn
    // renewal handler have separate authorization and database guards.
    if (paused && !["GET", "HEAD", "OPTIONS"].includes(request.method)
      && !(request.method === "POST" && (path === "/mcp" || path === "/api/admin/mcp-schema"
        || (!recoveryReadOnly() && path === "/api/mcp/authorization")
        || (recoveryReadOnly() && path === "/api/privacy")))) {
      return Promise.resolve(Response.json({ error: "writes_suspended", message: "Escrituras suspendidas por mantenimiento." },
        { status: 503, headers: { "cache-control": "private, no-store", "retry-after": "60" } }));
    }
    if (paused && path === "/api/notifications") return Promise.resolve(Response.json(
      { error: "writes_suspended", message: "Las notificaciones se actualizarán al reabrir las escrituras." },
      { status: 503, headers: { "cache-control": "private, no-store" } }));
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
