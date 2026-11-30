import type { McpReadDatabase } from "../read-service.ts";
import type { McpIdentity } from "../auth.ts";
import { webAuthnVerifier, type PinnedCredential } from "./approval.ts";
import { digest } from "./canonical.ts";
import { executionCatalogDigest, type QaBuildContext, type ExecutionAuthorization } from "./qa-execution-policy.ts";
import { runtimeMetadata } from "./metadata.ts";
import type { ActionRegistry, Proposal } from "./types.ts";
import { PlanError } from "./types.ts";

import { PRODUCTION_R3_APPROVAL_WINDOW_MS } from "./execution-config.ts";
export const MAX_PRODUCTION_EXECUTION_WINDOW_MS = PRODUCTION_R3_APPROVAL_WINDOW_MS;

/**
 * Production execution is authorized by the owner's already-reviewed, exact
 * proposal signature. Unlike the synthetic-QA profile, it has no reusable
 * administrative permit or environment token. The caller supplies only the
 * committed proposal; the current approved evidence is re-read from D1 and
 * WebAuthn is verified again before the atomic execution batch.
 */
export async function authorizeProductionExecution(input: {
  database: McpReadDatabase;
  actor: McpIdentity;
  context?: QaBuildContext;
  expectedReleaseId: string | null;
  approvalOrigin: string;
  credentials: readonly PinnedCredential[];
  registry: ActionRegistry;
  proposal: Proposal;
  now?: number;
}): Promise<ExecutionAuthorization> {
  const denied = () => new PlanError("writes_disabled", "La ejecución productiva no tiene una aprobación WebAuthn vigente para esta propuesta.", 403);
  try {
    const { database, actor, context, proposal, expectedReleaseId } = input;
    const now = input.now ?? Date.now();
    if (!Number.isSafeInteger(now) || !context || !expectedReleaseId || !/^[a-f0-9]{40}$/.test(expectedReleaseId) ||
        proposal.payload.risk !== "R3" ||
        context.releaseId !== expectedReleaseId || !context.projectId || context.origin !== input.approvalOrigin ||
        proposal.state !== "APPROVED" || proposal.payload.proposalId !== proposal.proposalId ||
        proposal.payload.revision !== proposal.revision || proposal.payload.ownerId !== actor.userId ||
        proposal.digest !== await digest({ domain: "vida-en-orden/proposal/v1", payload: proposal.payload }) ||
        !/^[a-f0-9]{64}$/.test(proposal.digest) || proposal.payload.expiresAt <= now) throw denied();
    const parsedOrigin = new URL(context.origin);
    if (parsedOrigin.protocol !== "https:" || parsedOrigin.origin !== context.origin) throw denied();
    const installation = await runtimeMetadata(database);
    if (!installation || installation.metadata_version !== 1 || installation.installation_id !== proposal.payload.installationId) throw denied();
    const approval = await database.prepare(
      "SELECT a.challenge,a.credential_id,a.expires_at,a.approved_at,e.evidence FROM mcp_proposals p JOIN mcp_proposal_heads h ON h.proposal_id=p.proposal_id AND h.revision=p.revision JOIN mcp_approvals a ON a.proposal_id=p.proposal_id AND a.revision=p.revision AND a.owner_id=p.owner_id AND a.digest=p.digest JOIN mcp_approval_evidence e ON e.proposal_id=a.proposal_id AND e.revision=a.revision AND e.owner_id=a.owner_id AND e.digest=a.digest AND e.challenge=a.challenge AND e.credential_id=a.credential_id JOIN mcp_approval_challenges c ON c.challenge=a.challenge AND c.proposal_id=a.proposal_id AND c.revision=a.revision AND c.owner_id=a.owner_id AND c.digest=a.digest AND c.used=1 WHERE p.proposal_id=? AND p.revision=? AND p.owner_id=? AND p.state='APPROVED' AND p.digest=? AND p.expires_at>? AND a.expires_at=p.expires_at"
    ).bind(proposal.proposalId, proposal.revision, actor.userId, proposal.digest, now).first<{challenge:string;credential_id:string;expires_at:number;approved_at:number;evidence:string}>();
    if (!approval || approval.expires_at !== proposal.payload.expiresAt || !Number.isSafeInteger(approval.approved_at) ||
        approval.approved_at > now || now >= approval.approved_at + MAX_PRODUCTION_EXECUTION_WINDOW_MS ||
        new TextEncoder().encode(approval.evidence).byteLength > 16 * 1024) throw denied();
    const evidence = JSON.parse(approval.evidence) as {channel?:string;origin?:string;proof?:unknown};
    if (evidence.channel !== "webauthn" || evidence.origin !== context.origin || evidence.proof === undefined) throw denied();
    const verified = await webAuthnVerifier({ origin: input.approvalOrigin, credentials: input.credentials }).verify(evidence.proof, approval.challenge, actor);
    if (verified.credentialId !== approval.credential_id || !verified.evidence) throw denied();
    const catalogDigest = await executionCatalogDigest(input.registry);
    if (proposal.payload.executionReleaseId !== expectedReleaseId || proposal.payload.executionCatalogDigest !== catalogDigest) throw denied();
    const expiresAt = Math.min(approval.expires_at, approval.approved_at + MAX_PRODUCTION_EXECUTION_WINDOW_MS);
    if (expiresAt <= now) throw denied();
    return {
      expiresAt,
      releaseId: expectedReleaseId,
      permitDigest: await digest({
        domain: "vida-en-orden/production-execution-authorization/v1",
        projectId: context.projectId,
        origin: context.origin,
        releaseId: expectedReleaseId,
        installationId: installation.installation_id,
        ownerId: actor.userId,
        proposalId: proposal.proposalId,
        revision: proposal.revision,
        digest: proposal.digest,
        approvalChallenge: approval.challenge,
        credentialId: approval.credential_id,
        catalogDigest,
      }),
      policy: "production",
    };
  } catch {
    throw denied();
  }
}
