import { z } from "zod";
import type { DomainDatabase } from "../../domain/context.ts";
import type { McpOwnerPolicy } from "../auth.ts";
import type { ActionRegistry } from "./types.ts";
import type { PinnedCredential } from "./approval.ts";
import { approvalBody, approvalError, approvalJson, approvalSession } from "./approval-http.ts";
import { finishDeniedRequest } from "./limits.ts";
import { currentTemporaryAuthorization, createTemporaryAuthorizationChallenge, grantTemporaryAuthorization, revokeTemporaryAuthorization, TEMPORARY_AUTHORIZATION_MS } from "./temporary-authorization.ts";
import { runtimeMetadata } from "./metadata.ts";
import type { QaBuildContext } from "./qa-execution-policy.ts";
import { PlanError } from "./types.ts";
import type { EffectiveExecutionConfiguration } from "./execution-config.ts";

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("challenge") }).strict(),
  z.object({ action: z.literal("grant"), challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), proof: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ action: z.literal("revoke"), authorizationId: z.string().uuid() }).strict(),
]);

export type TemporaryAuthorizationHttpDependencies = {
  database: DomainDatabase; ownerPolicy: McpOwnerPolicy; context: QaBuildContext; origin: string;
  credentials: readonly PinnedCredential[]; registry: ActionRegistry; releaseId: string | null; enabled: boolean; executionConfiguration?:EffectiveExecutionConfiguration; maintenanceOnly?: boolean; now?: () => number;
};

export async function handleTemporaryAuthorizationRequest(request: Request, dependencies: TemporaryAuthorizationHttpDependencies) {
  try {
    if (!["GET", "POST"].includes(request.method)) return approvalJson({ error: "method_not_allowed" }, 405);
    const { actor, token } = approvalSession(request, dependencies.ownerPolicy, dependencies.origin);
    const credentials = dependencies.credentials.filter((credential) => credential.ownerId === actor.userId);
    const now = dependencies.now?.();
    const installation = await runtimeMetadata(dependencies.database);
    const currentReleaseId=dependencies.context.releaseId;
    const active = installation ? await currentTemporaryAuthorization({ database: dependencies.database, actor, context:dependencies.context, expectedReleaseId:currentReleaseId, approvalOrigin:dependencies.origin, credentials:dependencies.credentials, registry:dependencies.registry, now }) : null;
    const config=dependencies.executionConfiguration;
    const productionExecutionReady=config?.productionReady??dependencies.enabled;
    const businessWritesGateEnabled=config?.businessWritesEnabled??dependencies.enabled;
    const productionExecutionGateEnabled=config?.productionExecutionEnabled??dependencies.enabled;
    const releaseMatches=config?.releaseMatches??(dependencies.enabled&&dependencies.releaseId===currentReleaseId);
    const temporaryAuthorizationActive=!!active;
    if (request.method === "GET") return approvalJson({
      owner: actor.email,
      csrfToken: token,
      productionConfigured:config?.productionConfigured??dependencies.enabled,
      businessWritesGateEnabled,
      productionExecutionGateEnabled,
      releaseMatches,
      armed:productionExecutionReady,
      productionExecutionReady,
      authorizationCanBeRenewed:productionExecutionReady&&!!dependencies.releaseId&&dependencies.releaseId===currentReleaseId&&credentials.length>0,
      renewalRequired:productionExecutionReady&&!!currentReleaseId&&!temporaryAuthorizationActive,
      credentialConfigured: credentials.length > 0,
      authorization: active ? { authorizationId: active.authorization_id, authorizedAt: active.authorized_at, expiresAt: active.expires_at, riskScope: ["R1", "R2"], revoked: false } : null,
      temporaryAuthorizationActive,
      maintenancePaused: !!dependencies.maintenanceOnly,
      durationMs: TEMPORARY_AUTHORIZATION_MS,
      businessWritesEnabled: !dependencies.maintenanceOnly&&productionExecutionReady&&temporaryAuthorizationActive,
    }, 200, token);
    const parsed = bodySchema.safeParse(await approvalBody(request));
    if (!parsed.success) throw new PlanError("invalid_input", "Solicitud de autorización inválida.", 400);
    if (dependencies.maintenanceOnly && parsed.data.action === "revoke")
      throw new PlanError("writes_disabled", "La revocación no está disponible durante el mantenimiento.", 503);
    if (parsed.data.action === "revoke") {
      const result = await revokeTemporaryAuthorization({ database: dependencies.database, actor, authorizationId: parsed.data.authorizationId, now });
      const remaining=await currentTemporaryAuthorization({database:dependencies.database,actor,context:dependencies.context,expectedReleaseId:currentReleaseId,approvalOrigin:dependencies.origin,credentials:dependencies.credentials,registry:dependencies.registry,now});
      const stillActive=!!remaining;
      const renewalRequired=productionExecutionReady&&!!currentReleaseId&&!stillActive;
      return approvalJson({ ...result, temporaryAuthorizationActive:stillActive, renewalRequired, productionExecutionReady, businessWritesEnabled:productionExecutionReady&&stillActive });
    }
    if (!productionExecutionReady || !releaseMatches || !dependencies.releaseId || dependencies.releaseId!==currentReleaseId) throw new PlanError("writes_disabled", "La autorización temporal solo puede emitirse cuando las compuertas y el release productivo coinciden.", 403);
    if (!credentials.length) throw new PlanError("credential_required", "Fija primero una credencial WebAuthn del propietario.", 503);
    if (parsed.data.action === "challenge") {
      const challenge = await createTemporaryAuthorizationChallenge({ database: dependencies.database, actor, context: dependencies.context, expectedReleaseId: dependencies.releaseId, approvalOrigin: dependencies.origin, credentials, registry: dependencies.registry, now });
      return approvalJson({ publicKey: challenge.publicKey, expiresAt: challenge.expiresAt, scope: ["R1", "R2"], durationMs: TEMPORARY_AUTHORIZATION_MS });
    }
    const authorization = await grantTemporaryAuthorization({ database: dependencies.database, actor, context: dependencies.context, expectedReleaseId: dependencies.releaseId, approvalOrigin: dependencies.origin, credentials, registry: dependencies.registry, challenge: parsed.data.challenge, proof: parsed.data.proof, now });
    return approvalJson({ authorization, temporaryAuthorizationActive:true, renewalRequired:false, productionExecutionReady:true, maintenancePaused:!!dependencies.maintenanceOnly, businessWritesEnabled:!dependencies.maintenanceOnly });
  } catch (error) {
    await finishDeniedRequest(request);
    return approvalError(error);
  }
}
