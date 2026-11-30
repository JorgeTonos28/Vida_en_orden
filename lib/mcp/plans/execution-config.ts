export const PRODUCTION_R3_APPROVAL_WINDOW_MS = 60_000;

export type ExecutionMode = "production" | "synthetic-qa";
export type ExecutionGateEnvironment = {
  MCP_BUSINESS_WRITES_ENABLED?: string;
  MCP_PRODUCTION_EXECUTION_ENABLED?: string;
  MCP_PRODUCTION_EXECUTION_RELEASE_ID?: string;
  MCP_QA_EXECUTION_PERMIT?: string;
};
export type EffectiveExecutionConfiguration = {
  mode: ExecutionMode;
  enabled: boolean;
  productionConfigured: boolean;
  businessWritesEnabled: boolean;
  productionExecutionEnabled: boolean;
  releaseId: string | null;
  buildReleaseId: string | null;
  releaseMatches: boolean;
  productionReady: boolean;
};
const releaseSha = /^[a-f0-9]{40}$/;

/** Any explicitly supplied production gate means this is a production-configured runtime.
 * Partial settings therefore fail closed and can never select synthetic QA.
 */
export function hasProductionExecutionConfiguration(environment: ExecutionGateEnvironment): boolean {
  return [
    "MCP_BUSINESS_WRITES_ENABLED",
    "MCP_PRODUCTION_EXECUTION_ENABLED",
    "MCP_PRODUCTION_EXECUTION_RELEASE_ID",
  ].some((key) => Object.prototype.hasOwnProperty.call(environment, key) && environment[key as keyof ExecutionGateEnvironment] !== undefined);
}

export function proposalExecutionRelease(environment: ExecutionGateEnvironment, buildReleaseId: string | null, qaReleaseId: string | null): string | null {
  return hasProductionExecutionConfiguration(environment) ? buildReleaseId : qaReleaseId;
}

export function resolveEffectiveExecutionConfiguration(input: {
  environment: ExecutionGateEnvironment;
  contextReleaseId: string | null;
  buildReleaseId: string | null;
  qaReleaseId: string | null;
  credentialCount: number;
}): EffectiveExecutionConfiguration {
  const { environment, contextReleaseId, buildReleaseId, qaReleaseId } = input;
  const productionConfigured = hasProductionExecutionConfiguration(environment);
  const businessWritesEnabled = environment.MCP_BUSINESS_WRITES_ENABLED === "true";
  const productionExecutionEnabled = environment.MCP_PRODUCTION_EXECUTION_ENABLED === "true";
  const rawReleaseId = environment.MCP_PRODUCTION_EXECUTION_RELEASE_ID;
  const releaseId = typeof rawReleaseId === "string" && releaseSha.test(rawReleaseId) ? rawReleaseId : null;
  const releaseMatches = !!releaseId && !!buildReleaseId && releaseId === buildReleaseId && contextReleaseId === buildReleaseId;
  const productionReady =
    productionConfigured &&
    businessWritesEnabled &&
    productionExecutionEnabled &&
    releaseMatches &&
    input.credentialCount > 0;
  const qaReady =
    !productionConfigured &&
    !!qaReleaseId &&
    contextReleaseId === qaReleaseId &&
    typeof environment.MCP_QA_EXECUTION_PERMIT === "string" &&
    environment.MCP_QA_EXECUTION_PERMIT.length > 0 &&
    input.credentialCount > 0;
  return {
    mode: productionConfigured ? "production" : "synthetic-qa",
    enabled: productionConfigured ? productionReady : qaReady,
    productionConfigured,
    businessWritesEnabled,
    productionExecutionEnabled,
    releaseId,
    buildReleaseId,
    releaseMatches,
    productionReady,
  };
}
