import { guardEnvironment } from "@/lib/maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { approvalSession, approvalJson, approvalError } from "@/lib/mcp/plans/approval-http";
import { approvalConfiguration, runtimeProposalEngine, type ProposalEnvironment } from "@/lib/mcp/plans/runtime";
import { readBoundedJson, finishDeniedRequest } from "@/lib/mcp/plans/limits";
import { privacyAccess, privacyJson } from "@/lib/privacy/privacy-http";
import { privacyDependencies } from "@/lib/privacy/runtime";
import { PlanError } from "@/lib/mcp/plans/types";
import { proposalExecutionRelease } from "@/lib/mcp/plans/execution-config";
import { MCP_BUILD_RELEASE_ID } from "@/lib/mcp/plans/build-release";
import { QA_EXECUTION_RELEASE_ID } from "@/lib/mcp/plans/qa-execution-policy";
import { runtimeInstallationId } from "@/lib/mcp/site-project-id";

export const runtime = "nodejs";
type Environment = ProposalEnvironment & { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string; MCP_SITE_PROJECT_ID?: string };

async function handle(request: Request) {
  try {
    const e = guardEnvironment(env as unknown as Environment);
    if (!e.DB) throw Error("Database unavailable");
    const dependencies = privacyDependencies(e);
    const privacy = await privacyAccess(request, dependencies.database, { ownerPolicy: dependencies.ownerPolicy, origin: dependencies.origin });
    if (!privacy.appUnlocked || !privacy.financeUnlocked) {
      await finishDeniedRequest(request);
      return privacyJson({ error: "finance_locked", message: "Desbloquea Finanzas para continuar." }, 423);
    }
    const approval = approvalConfiguration(e);
    const { actor, token } = approvalSession(request, dependencies.ownerPolicy, approval.origin);
    if (request.method === "GET") return approvalJson({ csrfToken: token }, 200, token);
    const body = await readBoundedJson(request) as { input?: unknown; requestKey?: unknown };
    if (!body || typeof body !== "object" || typeof body.requestKey !== "string" || !/^[a-f0-9-]{36}$/.test(body.requestKey))
      throw new PlanError("invalid_input", "Solicitud de fondos inválida.", 400);
    const context = { projectId: runtimeInstallationId(e), origin: approval.origin,
      releaseId: proposalExecutionRelease(e, MCP_BUILD_RELEASE_ID, QA_EXECUTION_RELEASE_ID) };
    const proposal = await runtimeProposalEngine(e.DB, actor, e, context).prepare(
      [{ actionId: "fund_flow", kind: "finance.fund_flow.reconcile", input: body.input }], body.requestKey,
    );
    return approvalJson({ proposalId: proposal.proposalId, revision: proposal.revision, risk: proposal.payload.risk });
  } catch (error) {
    await finishDeniedRequest(request);
    return approvalError(error);
  }
}
export { handle as GET, handle as POST };
