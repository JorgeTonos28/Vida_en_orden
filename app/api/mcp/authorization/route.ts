import { env } from "cloudflare:workers";
import hosting from "@/.openai/hosting.json";
import { approvalConfiguration, type ProposalEnvironment } from "@/lib/mcp/plans/runtime";
import { actionRegistry } from "@/lib/mcp/plans/catalog";
import { handleTemporaryAuthorizationRequest } from "@/lib/mcp/plans/temporary-authorization-http";
import { approvalError } from "@/lib/mcp/plans/approval-http";
import { finishDeniedRequest } from "@/lib/mcp/plans/limits";
import { MCP_BUSINESS_WRITES_ENABLED, MCP_PRODUCTION_EXECUTION_ENABLED, MCP_PRODUCTION_EXECUTION_RELEASE_ID } from "@/lib/mcp/future-contracts";
export const runtime = "edge";

async function handle(request: Request) {
  try {
    const e = env as unknown as ProposalEnvironment & { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string };
    if (!e.DB) throw Error("Database unavailable");
    const config = approvalConfiguration(e);
    const origin = new URL(request.url).origin;
    return handleTemporaryAuthorizationRequest(request, {
      database: e.DB,
      ownerPolicy: { ownerUserId: e.MCP_OWNER_USER_ID, ownerEmail: e.MCP_OWNER_EMAIL },
      context: { projectId: hosting.project_id, origin, releaseId: MCP_PRODUCTION_EXECUTION_RELEASE_ID },
      origin: config.origin,
      credentials: config.credentials,
      registry: actionRegistry,
      releaseId: MCP_PRODUCTION_EXECUTION_RELEASE_ID,
      enabled: MCP_BUSINESS_WRITES_ENABLED && MCP_PRODUCTION_EXECUTION_ENABLED,
    });
  } catch (error) {
    await finishDeniedRequest(request);
    return approvalError(error);
  }
}
export { handle as GET, handle as POST };
