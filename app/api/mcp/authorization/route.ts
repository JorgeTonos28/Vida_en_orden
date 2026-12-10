import { env } from "cloudflare:workers";
import { handleMcpAuthorizationRoute } from "@/lib/mcp/plans/authorization-route";
import type { ProposalEnvironment } from "@/lib/mcp/plans/runtime";
import { runtimeSiteProjectId } from "@/lib/mcp/site-project-id";

export const runtime = "edge";

async function handle(request: Request) {
  const e = env as unknown as ProposalEnvironment & { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string; MCP_SITE_PROJECT_ID?: string };
  return handleMcpAuthorizationRoute(request, {
    database: e.DB,
    ownerPolicy: { ownerUserId: e.MCP_OWNER_USER_ID, ownerEmail: e.MCP_OWNER_EMAIL },
    environment: e,
    projectId: runtimeSiteProjectId(e),
    origin: new URL(request.url).origin,
  });
}
export { handle as GET, handle as POST };
