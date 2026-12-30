import { authorizationMaintenanceDatabase } from "@/lib/maintenance/authorization-database";
import { guardEnvironment, recoveryReadOnly, writesSuspended, type WriteEnvironment } from "@/lib/maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { handleMcpAuthorizationRoute } from "@/lib/mcp/plans/authorization-route";
import type { ProposalEnvironment } from "@/lib/mcp/plans/runtime";
import { runtimeInstallationId } from "@/lib/mcp/site-project-id";

export const runtime = "nodejs";

async function handle(request: Request) {
  const raw = env as unknown as ProposalEnvironment & WriteEnvironment & { MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string; MCP_SITE_PROJECT_ID?: string };
  const paused = writesSuspended(raw);
  const maintenanceOnly = paused && !recoveryReadOnly();
  if (request.method === "POST" && paused && !maintenanceOnly) {
    return Response.json({ error: "writes_suspended" }, { status: 503, headers: { "cache-control": "private, no-store" } });
  }
  const e = guardEnvironment(raw);
  return handleMcpAuthorizationRoute(request, {
    database: maintenanceOnly && request.method === "POST" && raw.DB ? authorizationMaintenanceDatabase(raw.DB) : e.DB,
    maintenanceOnly,
    ownerPolicy: { ownerUserId: e.MCP_OWNER_USER_ID, ownerEmail: e.MCP_OWNER_EMAIL },
    environment: e,
    projectId: runtimeInstallationId(e),
    origin: new URL(request.url).origin,
  });
}
export { handle as GET, handle as POST };
