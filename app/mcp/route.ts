import { guardEnvironment, writesSuspended, type WriteEnvironment } from "@/lib/maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { handleMcpRequest } from "@/lib/mcp/server";
import { handleLegacyMcpRequest } from "@/lib/mcp/streamable-legacy";
import { approvalConfiguration, resolveProposalExecutionConfiguration, runtimeProposalEngine, type ProposalEnvironment } from "@/lib/mcp/plans/runtime";
import { proposalExecutionRelease } from "@/lib/mcp/plans/execution-config";
import { MCP_BUILD_RELEASE_ID } from "@/lib/mcp/plans/build-release";
import { QA_EXECUTION_RELEASE_ID } from "@/lib/mcp/plans/qa-execution-policy";
import { runtimeInstallationId } from "@/lib/mcp/site-project-id";

export const runtime = "nodejs";

type McpRuntimeEnvironment = ProposalEnvironment & {
  DB?: D1Database;
  MCP_OWNER_USER_ID?: string;
  MCP_OWNER_EMAIL?: string;
  MCP_CATALOG_PROPOSALS_DISABLED?: string;
  MCP_STREAMABLE_LEGACY_ENABLED?: string;
  MCP_SITE_PROJECT_ID?: string;
};

export async function POST(request: Request) {
  const runtimeEnv = guardEnvironment(env as unknown as McpRuntimeEnvironment);
  const dependencies: Parameters<typeof handleMcpRequest>[1] = {
    database: runtimeEnv.DB,
    extendedReadsEnabled: runtimeEnv.MCP_EXTENDED_READS_ENABLED === "true",
    catalogProposalsDisabled: runtimeEnv.MCP_CATALOG_PROPOSALS_DISABLED === "true",
    ...(runtimeEnv.MCP_PROPOSALS_ENABLED === "true" && runtimeEnv.DB && !writesSuspended(runtimeEnv as WriteEnvironment) ? {
      createProposalEngine: (actor) => {
        const approval = approvalConfiguration(runtimeEnv);
        const context = {
          projectId: runtimeInstallationId(runtimeEnv),
          origin: new URL(request.url).origin,
          releaseId: proposalExecutionRelease(runtimeEnv, MCP_BUILD_RELEASE_ID, QA_EXECUTION_RELEASE_ID),
        };
        const execution = resolveProposalExecutionConfiguration(runtimeEnv, context, approval.credentials.length);
        return runtimeProposalEngine(runtimeEnv.DB!, actor, runtimeEnv, context, execution);
      },
      approvalOrigin: runtimeEnv.MCP_APPROVAL_ORIGIN,
    } : {}),
    ownerPolicy: {
      ownerUserId: runtimeEnv.MCP_OWNER_USER_ID,
      ownerEmail: runtimeEnv.MCP_OWNER_EMAIL,
    },
  };
  if (runtimeEnv.MCP_STREAMABLE_LEGACY_ENABLED === "true") {
    const legacy = await handleLegacyMcpRequest(request, dependencies);
    if (legacy) return legacy;
  }
  return handleMcpRequest(request, dependencies);
}

export function GET() {
  return Response.json({ error: "MCP requiere POST JSON-RPC." }, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
}
