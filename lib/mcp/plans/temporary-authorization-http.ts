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

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("challenge") }).strict(),
  z.object({ action: z.literal("grant"), challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), proof: z.record(z.string(), z.unknown()) }).strict(),
  z.object({ action: z.literal("revoke"), authorizationId: z.string().uuid() }).strict(),
]);

export type TemporaryAuthorizationHttpDependencies = {
  database: DomainDatabase; ownerPolicy: McpOwnerPolicy; context: QaBuildContext; origin: string;
  credentials: readonly PinnedCredential[]; registry: ActionRegistry; releaseId: string | null; enabled: boolean; now?: () => number;
};

export async function handleTemporaryAuthorizationRequest(request: Request, dependencies: TemporaryAuthorizationHttpDependencies) {
  try {
    if (!["GET", "POST"].includes(request.method)) return approvalJson({ error: "method_not_allowed" }, 405);
    const { actor, token } = approvalSession(request, dependencies.ownerPolicy, dependencies.origin);
    const credentials = dependencies.credentials.filter((credential) => credential.ownerId === actor.userId);
    const now = dependencies.now?.();
    const installation = await runtimeMetadata(dependencies.database);
    const active = installation ? await currentTemporaryAuthorization({ database: dependencies.database, actor, installationId: installation.installation_id, now }) : null;
    if (request.method === "GET") return approvalJson({
      owner: actor.email,
      csrfToken: token,
      armed: dependencies.enabled && !!dependencies.releaseId,
      credentialConfigured: credentials.length > 0,
      authorization: active ? { authorizationId: active.authorization_id, authorizedAt: active.authorized_at, expiresAt: active.expires_at, riskScope: ["R1", "R2"], revoked: false } : null,
      durationMs: TEMPORARY_AUTHORIZATION_MS,
      businessWritesEnabled: dependencies.enabled && !!active,
    }, 200, token);
    const parsed = bodySchema.safeParse(await approvalBody(request));
    if (!parsed.success) throw new PlanError("invalid_input", "Solicitud de autorización inválida.", 400);
    if (parsed.data.action === "revoke") {
      const result = await revokeTemporaryAuthorization({ database: dependencies.database, actor, authorizationId: parsed.data.authorizationId, now });
      return approvalJson({ ...result, businessWritesEnabled: false });
    }
    if (!dependencies.enabled || !dependencies.releaseId) throw new PlanError("writes_disabled", "La autorización temporal solo puede emitirse desde una versión productiva activada explícitamente.", 403);
    if (!credentials.length) throw new PlanError("credential_required", "Fija primero una credencial WebAuthn del propietario.", 503);
    if (parsed.data.action === "challenge") {
      const challenge = await createTemporaryAuthorizationChallenge({ database: dependencies.database, actor, context: dependencies.context, expectedReleaseId: dependencies.releaseId, approvalOrigin: dependencies.origin, credentials, registry: dependencies.registry, now });
      return approvalJson({ publicKey: challenge.publicKey, expiresAt: challenge.expiresAt, scope: ["R1", "R2"], durationMs: TEMPORARY_AUTHORIZATION_MS });
    }
    const authorization = await grantTemporaryAuthorization({ database: dependencies.database, actor, context: dependencies.context, expectedReleaseId: dependencies.releaseId, approvalOrigin: dependencies.origin, credentials, registry: dependencies.registry, challenge: parsed.data.challenge, proof: parsed.data.proof, now });
    return approvalJson({ authorization, businessWritesEnabled: dependencies.enabled });
  } catch (error) {
    await finishDeniedRequest(request);
    return approvalError(error);
  }
}
