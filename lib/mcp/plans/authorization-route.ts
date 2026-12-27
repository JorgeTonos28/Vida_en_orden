import type { DomainDatabase } from "../../domain/context.ts";
import { approvalConfiguration, type ProposalEnvironment } from "./runtime.ts";
import { actionRegistry } from "./catalog.ts";
import { handleTemporaryAuthorizationRequest } from "./temporary-authorization-http.ts";
import { approvalError } from "./approval-http.ts";
import { finishDeniedRequest } from "./limits.ts";
import { MCP_BUILD_RELEASE_ID } from "./build-release.ts";
import { QA_EXECUTION_RELEASE_ID, type QaBuildContext } from "./qa-execution-policy.ts";
import { proposalExecutionRelease, resolveEffectiveExecutionConfiguration } from "./execution-config.ts";
import type { McpOwnerPolicy } from "../auth.ts";

export type McpAuthorizationRouteDependencies = {
  database?: DomainDatabase;
  maintenanceOnly?: boolean;
  ownerPolicy: McpOwnerPolicy;
  environment: ProposalEnvironment;
  projectId: string;
  origin: string;
  buildReleaseId?: string | null;
  qaReleaseId?: string | null;
  now?: () => number;
};

export async function handleMcpAuthorizationRoute(request: Request, dependencies: McpAuthorizationRouteDependencies) {
  try {
    if (!dependencies.database) throw Error("Database unavailable");
    const approval = approvalConfiguration(dependencies.environment);
    const buildReleaseId = dependencies.buildReleaseId === undefined ? MCP_BUILD_RELEASE_ID : dependencies.buildReleaseId;
    const qaReleaseId = dependencies.qaReleaseId === undefined ? QA_EXECUTION_RELEASE_ID : dependencies.qaReleaseId;
    const contextReleaseId = proposalExecutionRelease(dependencies.environment, buildReleaseId, qaReleaseId);
    const context: QaBuildContext = { projectId: dependencies.projectId, origin: new URL(request.url).origin, releaseId: contextReleaseId };
    const execution = resolveEffectiveExecutionConfiguration({
      environment: dependencies.environment,
      contextReleaseId,
      buildReleaseId,
      qaReleaseId,
      credentialCount: approval.credentials.length,
    });
    return handleTemporaryAuthorizationRequest(request, {
      database: dependencies.database,
      ownerPolicy: dependencies.ownerPolicy,
      context,
      origin: approval.origin,
      credentials: approval.credentials,
      registry: actionRegistry,
      releaseId: execution.mode === "production" ? execution.releaseId : null,
      enabled: execution.mode === "production" && execution.productionReady,
      executionConfiguration:execution,
      maintenanceOnly: dependencies.maintenanceOnly,
      now: dependencies.now,
    });
  } catch (error) {
    await finishDeniedRequest(request);
    return approvalError(error);
  }
}
