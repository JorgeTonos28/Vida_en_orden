import { z } from "zod";
import type { DomainDatabase } from "../../domain/context.ts";
import type { McpIdentity } from "../auth.ts";
import { webAuthnVerifier, type PinnedCredential } from "./approval.ts";
import { digest, randomChallenge } from "./canonical.ts";
import { executionCatalogDigest, type QaBuildContext, type ExecutionAuthorization } from "./qa-execution-policy.ts";
import { runtimeMetadata } from "./metadata.ts";
import type { ActionRegistry } from "./types.ts";
import { PlanError, type Proposal } from "./types.ts";

export const TEMPORARY_AUTHORIZATION_MS = 5 * 24 * 60 * 60_000;
export const TEMPORARY_AUTHORIZATION_CHALLENGE_MS = 2 * 60_000;
const evidenceSchema = z.object({ channel: z.literal("webauthn"), origin: z.string(), publicKey: z.string(), proof: z.unknown() }).strict();

function denied() { return new PlanError("writes_disabled", "No hay una autorización temporal válida para esta operación y este propietario.", 403); }
function validOrigin(origin: string) { const url = new URL(origin); return url.protocol === "https:" && url.origin === origin; }

export async function createTemporaryAuthorizationChallenge(input: {
  database: DomainDatabase; actor: McpIdentity; context?: QaBuildContext; expectedReleaseId: string | null;
  approvalOrigin: string; credentials: readonly PinnedCredential[]; registry: ActionRegistry; now?: number;
}) {
  const now = input.now ?? Date.now();
  try {
    if (!Number.isSafeInteger(now) || !input.context || !input.expectedReleaseId || !/^[a-f0-9]{40}$/.test(input.expectedReleaseId) ||
      input.context.releaseId !== input.expectedReleaseId || input.context.origin !== input.approvalOrigin || !validOrigin(input.approvalOrigin)) throw denied();
    if (!input.credentials.some((credential) => credential.ownerId === input.actor.userId)) throw new PlanError("credential_required", "Fija la credencial WebAuthn del propietario en la configuración privada del Site.", 503);
    const installation = await runtimeMetadata(input.database);
    if (!installation || installation.metadata_version !== 1) throw new PlanError("initialization_required", "Inicializa primero los metadatos MCP.", 503);
    const challenge = randomChallenge();
    const expiresAt = now + TEMPORARY_AUTHORIZATION_CHALLENGE_MS;
    await input.database.prepare("INSERT INTO mcp_owner_authorization_challenges(challenge,owner_id,installation_id,origin,release_id,catalog_digest,created_at,expires_at,used) VALUES(?,?,?,?,?,?,?,?,0)")
      .bind(challenge, input.actor.userId, installation.installation_id, input.approvalOrigin, input.expectedReleaseId, await executionCatalogDigest(input.registry), now, expiresAt).run();
    return { challenge, expiresAt, installationId: installation.installation_id, publicKey: { challenge, rpId: new URL(input.approvalOrigin).hostname, allowCredentials: input.credentials.filter((credential) => credential.ownerId === input.actor.userId).map(({ id }) => ({ id, type: "public-key" as const })), userVerification: "required" as const, timeout: TEMPORARY_AUTHORIZATION_CHALLENGE_MS } };
  } catch (error) { if (error instanceof PlanError) throw error; throw denied(); }
}

export async function grantTemporaryAuthorization(input: {
  database: DomainDatabase; actor: McpIdentity; context?: QaBuildContext; expectedReleaseId: string | null;
  approvalOrigin: string; credentials: readonly PinnedCredential[]; registry: ActionRegistry;
  challenge: string; proof: unknown; now?: number;
}) {
  const now = input.now ?? Date.now();
  try {
    if (!Number.isSafeInteger(now) || !input.context || !input.expectedReleaseId || input.context.releaseId !== input.expectedReleaseId || input.context.origin !== input.approvalOrigin || !validOrigin(input.approvalOrigin)) throw denied();
    const installation = await runtimeMetadata(input.database);
    if (!installation || installation.metadata_version !== 1) throw denied();
    const catalogDigest = await executionCatalogDigest(input.registry);
    const challenge = await input.database.prepare("SELECT * FROM mcp_owner_authorization_challenges WHERE challenge=? AND owner_id=? AND installation_id=? AND origin=? AND release_id=? AND catalog_digest=? AND used=0 AND created_at<=? AND expires_at>? AND expires_at=created_at+?")
      .bind(input.challenge, input.actor.userId, installation.installation_id, input.approvalOrigin, input.expectedReleaseId, catalogDigest, now, now, TEMPORARY_AUTHORIZATION_CHALLENGE_MS)
      .first<{ challenge: string; owner_id: string; installation_id: string; origin: string; release_id: string; catalog_digest: string; expires_at: number }>();
    if (!challenge) throw denied();
    const verified = await webAuthnVerifier({ origin: input.approvalOrigin, credentials: input.credentials }).verify(input.proof, input.challenge, input.actor);
    const evidence = JSON.stringify({ channel: "webauthn", origin: input.approvalOrigin, publicKey: input.credentials.find((credential) => credential.ownerId === input.actor.userId && credential.id === verified.credentialId)?.publicKey, proof: input.proof });
    const parsedEvidence = evidenceSchema.safeParse(JSON.parse(evidence));
    if (!parsedEvidence.success || !parsedEvidence.data.publicKey) throw denied();
    const authorizedAt = input.now ?? Date.now();
    if (!Number.isSafeInteger(authorizedAt) || challenge.expires_at <= authorizedAt) throw denied();
    const authorizationId = crypto.randomUUID();
    const expiresAt = authorizedAt + TEMPORARY_AUTHORIZATION_MS;
    const guard = crypto.randomUUID();
    await input.database.batch([
      input.database.prepare("INSERT INTO mcp_execution_guards(execution_id,valid) SELECT ?,CASE WHEN EXISTS(SELECT 1 FROM mcp_owner_authorization_challenges WHERE challenge=? AND owner_id=? AND installation_id=? AND origin=? AND release_id=? AND catalog_digest=? AND used=0 AND created_at<=? AND expires_at>? AND expires_at=created_at+?) THEN 1 ELSE 0 END")
        .bind(guard, input.challenge, input.actor.userId, installation.installation_id, input.approvalOrigin, input.expectedReleaseId, catalogDigest, authorizedAt, authorizedAt, TEMPORARY_AUTHORIZATION_CHALLENGE_MS),
      input.database.prepare("UPDATE mcp_owner_authorizations SET revoked_at=? WHERE owner_id=? AND installation_id=? AND revoked_at IS NULL").bind(authorizedAt, input.actor.userId, installation.installation_id),
      input.database.prepare("INSERT INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at,metrics) SELECT lower(hex(randomblob(16))),owner_id,authorization_id,1,'temporary_authorization_revoked',?,? FROM mcp_owner_authorizations WHERE owner_id=? AND installation_id=? AND revoked_at=? AND authorization_id<>? AND authorized_at<?")
        .bind(authorizedAt, JSON.stringify({reason:"renewed"}), input.actor.userId, installation.installation_id, authorizedAt, authorizationId, authorizedAt),
      input.database.prepare("INSERT INTO mcp_owner_authorizations(authorization_id,owner_id,installation_id,origin,release_id,catalog_digest,risk_scope,credential_id,challenge,evidence,authorized_at,expires_at,revoked_at) VALUES(?,?,?,?,?,?,'R1,R2',?,?,?,?,?,NULL)")
        .bind(authorizationId, input.actor.userId, installation.installation_id, input.approvalOrigin, input.expectedReleaseId, catalogDigest, verified.credentialId, input.challenge, evidence, authorizedAt, expiresAt),
      input.database.prepare("UPDATE mcp_owner_authorization_challenges SET used=1 WHERE challenge=? AND owner_id=? AND used=0 AND created_at<=? AND expires_at>? AND expires_at=created_at+?").bind(input.challenge, input.actor.userId, authorizedAt, authorizedAt, TEMPORARY_AUTHORIZATION_CHALLENGE_MS),
      input.database.prepare("INSERT INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at,metrics) VALUES(?,?,?,1,'temporary_authorization_issued',?,?)")
        .bind(crypto.randomUUID(), input.actor.userId, authorizationId, authorizedAt, JSON.stringify({ expiresAt, scope: ["R1", "R2"] })),
      input.database.prepare("DELETE FROM mcp_execution_guards WHERE execution_id=?").bind(guard),
    ]);
    return { authorizationId, authorizedAt, expiresAt, riskScope: ["R1", "R2"] as const };
  } catch (error) { if (error instanceof PlanError) throw error; throw denied(); }
}

export async function revokeTemporaryAuthorization(input: { database: DomainDatabase; actor: McpIdentity; authorizationId: string; now?: number }) {
  const now = input.now ?? Date.now();
  const results=await input.database.batch([
    input.database.prepare("UPDATE mcp_owner_authorizations SET revoked_at=? WHERE authorization_id=? AND owner_id=? AND revoked_at IS NULL AND expires_at>?").bind(now, input.authorizationId, input.actor.userId, now),
    input.database.prepare("INSERT INTO mcp_plan_audit(id,owner_id,proposal_id,revision,event,created_at) SELECT ?,?,?,1,'temporary_authorization_revoked',? WHERE EXISTS(SELECT 1 FROM mcp_owner_authorizations WHERE authorization_id=? AND owner_id=? AND revoked_at=?)")
      .bind(crypto.randomUUID(), input.actor.userId, input.authorizationId, now, input.authorizationId, input.actor.userId, now),
  ]);
  const revoked=await input.database.prepare("SELECT 1 FROM mcp_owner_authorizations WHERE authorization_id=? AND owner_id=? AND revoked_at=?").bind(input.authorizationId,input.actor.userId,now).first();
  if (!results[0]?.meta?.changes&&!revoked) throw new PlanError("not_found", "No hay una autorización activa del propietario con ese identificador.", 404);
  return { authorizationId: input.authorizationId, revokedAt: now };
}

export async function currentTemporaryAuthorization(input: {
  database: DomainDatabase; actor: McpIdentity; context?: QaBuildContext; expectedReleaseId: string | null;
  approvalOrigin: string; credentials: readonly PinnedCredential[]; registry: ActionRegistry; now?: number;
}) {
  const now=input.now??Date.now();
  try {
    if (!Number.isSafeInteger(now) || !input.context || !input.expectedReleaseId || !/^[a-f0-9]{40}$/.test(input.expectedReleaseId) ||
      input.context.releaseId !== input.expectedReleaseId || input.context.origin !== input.approvalOrigin || !validOrigin(input.approvalOrigin)) return null;
    const installation=await runtimeMetadata(input.database);
    if(!installation||installation.metadata_version!==1)return null;
    const catalogDigest=await executionCatalogDigest(input.registry);
    const credentials=input.credentials.filter(credential=>credential.ownerId===input.actor.userId);
    if(!credentials.length)return null;
    const authorization=await input.database.prepare("SELECT authorization_id,owner_id,installation_id,origin,release_id,catalog_digest,risk_scope,credential_id,challenge,evidence,authorized_at,expires_at,revoked_at FROM mcp_owner_authorizations WHERE owner_id=? AND installation_id=? AND origin=? AND release_id=? AND catalog_digest=? AND risk_scope='R1,R2' AND revoked_at IS NULL AND authorized_at<=? AND expires_at>? AND expires_at=authorized_at+? ORDER BY authorized_at DESC LIMIT 1")
      .bind(input.actor.userId,installation.installation_id,input.approvalOrigin,input.expectedReleaseId,catalogDigest,now,now,TEMPORARY_AUTHORIZATION_MS)
      .first<{authorization_id:string;owner_id:string;installation_id:string;origin:string;release_id:string;catalog_digest:string;risk_scope:string;credential_id:string;challenge:string;evidence:string;authorized_at:number;expires_at:number;revoked_at:number|null}>();
    if(!authorization||authorization.owner_id!==input.actor.userId||authorization.installation_id!==installation.installation_id||authorization.origin!==input.approvalOrigin||authorization.release_id!==input.expectedReleaseId||authorization.catalog_digest!==catalogDigest||authorization.risk_scope!=="R1,R2"||authorization.revoked_at!==null||!Number.isSafeInteger(authorization.authorized_at)||!Number.isSafeInteger(authorization.expires_at)||authorization.authorized_at>now||authorization.expires_at<=now||authorization.expires_at!==authorization.authorized_at+TEMPORARY_AUTHORIZATION_MS)return null;
    const evidence=evidenceSchema.parse(JSON.parse(authorization.evidence));
    const pinned=credentials.find(credential=>credential.id===authorization.credential_id&&credential.publicKey===evidence.publicKey);
    if(evidence.origin!==input.approvalOrigin||!pinned||evidence.proof===undefined)return null;
    const challenge=await input.database.prepare("SELECT owner_id,installation_id,origin,release_id,catalog_digest,created_at,expires_at,used FROM mcp_owner_authorization_challenges WHERE challenge=? AND owner_id=? AND installation_id=?")
      .bind(authorization.challenge,authorization.owner_id,authorization.installation_id)
      .first<{owner_id:string;installation_id:string;origin:string;release_id:string;catalog_digest:string;created_at:number;expires_at:number;used:number}>();
    if(!challenge||challenge.owner_id!==authorization.owner_id||challenge.installation_id!==authorization.installation_id||challenge.origin!==authorization.origin||challenge.release_id!==authorization.release_id||challenge.catalog_digest!==authorization.catalog_digest||Number(challenge.used)!==1||!Number.isSafeInteger(challenge.created_at)||!Number.isSafeInteger(challenge.expires_at)||challenge.created_at>authorization.authorized_at||challenge.expires_at<=authorization.authorized_at||challenge.expires_at!==challenge.created_at+TEMPORARY_AUTHORIZATION_CHALLENGE_MS)return null;
    const verified=await webAuthnVerifier({origin:input.approvalOrigin,credentials}).verify(evidence.proof,authorization.challenge,input.actor);
    if(verified.credentialId!==authorization.credential_id)return null;
    return {authorization_id:authorization.authorization_id,authorized_at:authorization.authorized_at,expires_at:authorization.expires_at,risk_scope:authorization.risk_scope};
  } catch { return null; }
}

export async function authorizeTemporaryOwnerExecution(input: {
  database: DomainDatabase; actor: McpIdentity; context?: QaBuildContext; expectedReleaseId: string | null;
  approvalOrigin: string; credentials: readonly PinnedCredential[]; registry: ActionRegistry; risk: "R1" | "R2" | "R3"; proposal: Proposal; now?: number;
}): Promise<ExecutionAuthorization> {
  const now = input.now ?? Date.now();
  try {
    if (input.risk === "R3" || !Number.isSafeInteger(now) || !input.context || !input.expectedReleaseId || input.context.releaseId !== input.expectedReleaseId || input.context.origin !== input.approvalOrigin || !validOrigin(input.approvalOrigin)) throw denied();
    const installation = await runtimeMetadata(input.database);
    if (!installation || installation.metadata_version !== 1) throw denied();
    const catalogDigest = await executionCatalogDigest(input.registry);
    if (input.proposal.payload.ownerId !== input.actor.userId || input.proposal.payload.installationId !== installation.installation_id || input.proposal.payload.executionReleaseId !== input.expectedReleaseId || input.proposal.payload.executionCatalogDigest !== catalogDigest || input.proposal.digest !== await digest({domain:"vida-en-orden/proposal/v1",payload:input.proposal.payload})) throw denied();
    const authorization = await input.database.prepare("SELECT authorization_id,owner_id,installation_id,origin,release_id,catalog_digest,risk_scope,credential_id,challenge,evidence,authorized_at,expires_at,revoked_at FROM mcp_owner_authorizations WHERE owner_id=? AND installation_id=? AND revoked_at IS NULL AND authorized_at<=? AND expires_at>? ORDER BY authorized_at DESC LIMIT 1")
      .bind(input.actor.userId, installation.installation_id, now, now)
      .first<{ authorization_id: string; owner_id: string; installation_id: string; origin: string; release_id: string; catalog_digest: string; risk_scope: string; credential_id: string; challenge: string; evidence: string; authorized_at: number; expires_at: number; revoked_at: number | null }>();
    if (!authorization || authorization.owner_id !== input.actor.userId || authorization.installation_id !== installation.installation_id || authorization.origin !== input.approvalOrigin || authorization.release_id !== input.expectedReleaseId || authorization.catalog_digest !== catalogDigest || authorization.risk_scope !== "R1,R2" || authorization.revoked_at !== null || authorization.expires_at !== authorization.authorized_at + TEMPORARY_AUTHORIZATION_MS || authorization.authorized_at > now || authorization.expires_at <= now) throw denied();
    const evidence = evidenceSchema.parse(JSON.parse(authorization.evidence));
    if (evidence.origin !== input.approvalOrigin || (await webAuthnVerifier({ origin: input.approvalOrigin, credentials: input.credentials }).verify(evidence.proof, authorization.challenge, input.actor)).credentialId !== authorization.credential_id) throw denied();
    return {
      expiresAt: authorization.expires_at,
      authorizedAt: authorization.authorized_at,
      releaseId: authorization.release_id,
      origin: authorization.origin,
      catalogDigest: authorization.catalog_digest,
      challenge: authorization.challenge,
      credentialId: authorization.credential_id,
      evidence: authorization.evidence,
      permitDigest: await digest({ domain: "vida-en-orden/temporary-owner-authorization/v1", authorizationId: authorization.authorization_id, ownerId: authorization.owner_id, installationId: authorization.installation_id, origin: authorization.origin, releaseId: authorization.release_id, catalogDigest, riskScope: authorization.risk_scope, authorizedAt: authorization.authorized_at, expiresAt: authorization.expires_at, challenge: authorization.challenge, credentialId: authorization.credential_id }),
      authorizationId: authorization.authorization_id,
      policy: "temporary-owner",
    };
  } catch { throw denied(); }
}
