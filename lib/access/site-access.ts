import { HOUSEHOLD_SCOPE } from "../data-scopes.ts";
import type { McpOwnerPolicy } from "../mcp/auth.ts";

export type SiteIdentity = { userId: string; email: string; fullName: string | null };
export type AppAccessContext = SiteIdentity & {
  tenantId: string;
  homeScopeId: string;
  role: "owner" | "member";
};

export class SiteAccessError extends Error {
  readonly status: 401 | 403 | 503;
  readonly code: "missing_identity" | "access_denied" | "access_unavailable";
  constructor(status: 401 | 403 | 503, code: "missing_identity" | "access_denied" | "access_unavailable") {
    super(code === "missing_identity" ? "Inicia sesión con una cuenta autorizada." : code === "access_denied" ? "No tienes acceso a este espacio." : "El acceso privado no está disponible en este momento.");
    this.name = "SiteAccessError";
    this.status = status;
    this.code = code;
  }
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function siteIdentityFromRequest(request: Request): SiteIdentity {
  const userId = request.headers.get("oai-authenticated-user-id")?.trim() || "";
  const email = request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase() || "";
  if (!userId || userId.length > 300 || !emailPattern.test(email) || email.length > 320) throw new SiteAccessError(401, "missing_identity");
  let fullName: string | null = null;
  const encoded = request.headers.get("oai-authenticated-user-full-name");
  if (encoded && request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8") {
    try { fullName = decodeURIComponent(encoded).slice(0, 160) || null; } catch { fullName = null; }
  }
  return { userId, email, fullName };
}

export async function resolveSiteAccess(request: Request, database: Pick<D1Database, "prepare">, ownerPolicy: McpOwnerPolicy): Promise<AppAccessContext> {
  const identity = siteIdentityFromRequest(request);
  const ownerUserId = ownerPolicy.ownerUserId?.trim() || "";
  const ownerEmail = ownerPolicy.ownerEmail?.trim().toLowerCase() || "";
  if (!ownerUserId && !ownerEmail) throw new SiteAccessError(503, "access_unavailable");
  if ((!ownerUserId || identity.userId === ownerUserId) && (!ownerEmail || identity.email === ownerEmail)) {
    return { ...identity, tenantId: identity.userId, homeScopeId: HOUSEHOLD_SCOPE, role: "owner" };
  }

  let membership: { tenant_id: string; status: string } | null;
  try {
    membership = await database.prepare("SELECT tenant_id,status FROM app_users WHERE user_id=? AND email=? LIMIT 1")
      .bind(identity.userId, identity.email).first<{ tenant_id: string; status: string }>();
  } catch {
    throw new SiteAccessError(503, "access_unavailable");
  }
  if (!membership || membership.status !== "active" || !membership.tenant_id || membership.tenant_id === HOUSEHOLD_SCOPE) {
    throw new SiteAccessError(403, "access_denied");
  }
  return { ...identity, tenantId: membership.tenant_id, homeScopeId: membership.tenant_id, role: "member" };
}

export function siteAccessJson(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: {
    "cache-control": "private, no-store, max-age=0", pragma: "no-cache", vary: "Cookie, oai-authenticated-user-id, oai-authenticated-user-email",
    "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  } });
}

export function siteAccessErrorResponse(error: unknown): Response | null {
  if (!(error instanceof SiteAccessError)) return null;
  return siteAccessJson({ error: error.code, message: error.message }, error.status);
}
