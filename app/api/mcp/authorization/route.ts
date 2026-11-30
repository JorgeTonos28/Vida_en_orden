import { env } from "cloudflare:workers";
import hosting from "@/.openai/hosting.json";
import { handleMcpAuthorizationRoute } from "@/lib/mcp/plans/authorization-route";
import type { ProposalEnvironment } from "@/lib/mcp/plans/runtime";

export const runtime = "edge";

async function handle(request: Request) {
  const e = env as unknown as ProposalEnvironment & { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string };
  return handleMcpAuthorizationRoute(request, {
    database: e.DB,
    ownerPolicy: { ownerUserId: e.MCP_OWNER_USER_ID, ownerEmail: e.MCP_OWNER_EMAIL },
    environment: e,
    projectId: hosting.project_id,
    origin: new URL(request.url).origin,
  });
}
export { handle as GET, handle as POST };
