import { guardEnvironment } from "@/lib/maintenance/write-suspension";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { privacyAccess, privacyErrorResponse, requirePrivacyCsrf } from "@/lib/privacy/privacy-http";
import { resolveSiteAccess, siteAccessErrorResponse, siteAccessJson, siteIdentityFromRequest } from "@/lib/access/site-access";
import { acceptAccessInvitation, createAccessInvitation, renewAccessInvitation, updateMemberAccessStatus } from "@/lib/access/invitations";
import { readBoundedJson } from "@/lib/mcp/plans/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RuntimeEnv = { DB?: D1Database; MCP_OWNER_USER_ID?: string; MCP_OWNER_EMAIL?: string; MCP_APPROVAL_ORIGIN?: string };
const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invite.create"), email: z.string().trim().email().max(320) }).strict(),
  z.object({ action: z.literal("invite.revoke"), invitationId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("invite.renew"), invitationId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("user.suspend"), userId: z.string().min(1).max(300) }).strict(),
  z.object({ action: z.literal("user.reactivate"), userId: z.string().min(1).max(300) }).strict(),
  z.object({ action: z.literal("user.revoke"), userId: z.string().min(1).max(300) }).strict(),
  z.object({ action: z.literal("invite.accept"), token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
]);
const envFor = () => guardEnvironment(env as unknown as RuntimeEnv);
function ownerPolicy(runtime: RuntimeEnv) { return { ownerUserId: runtime.MCP_OWNER_USER_ID, ownerEmail: runtime.MCP_OWNER_EMAIL }; }
function requireOrigin(request: Request, expectedOrigin: string) {
  let origin: URL;
  try { origin = new URL(expectedOrigin); } catch { throw new Error("access_origin_unavailable"); }
  if (origin.protocol !== "https:" || origin.origin !== expectedOrigin || new URL(request.url).origin !== expectedOrigin || request.headers.get("origin") !== expectedOrigin || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new Error("access_origin_rejected");
  }
}
function adminRequired(role: string) { if (role !== "owner") throw Object.assign(new Error("access_denied"), { status: 403 }); }
function errorResponse(error: unknown) {
  const accessError = siteAccessErrorResponse(error);
  if (accessError) return accessError;
  if (error instanceof Error && error.message === "access_origin_rejected") return siteAccessJson({ error: "origin_rejected" }, 403);
  if (error instanceof Error && error.message === "access_origin_unavailable") return siteAccessJson({ error: "access_unavailable" }, 503);
  if (error instanceof Error && (error as Error & { status?: number }).status === 403) return siteAccessJson({ error: "access_denied", message: "No tienes acceso a esta administración." }, 403);
  if (error instanceof Error && error.message.startsWith("invite_")) {
    const status = error.message === "invite_expired" ? 410 : error.message === "invite_conflict" ? 409 : error.message === "invite_rate_limited" ? 429 : 400;
    return siteAccessJson({ error: error.message, message: error.message === "invite_expired" ? "La invitación venció. Pide al propietario que genere una nueva." : error.message === "invite_conflict" ? "La cuenta ya tiene un espacio asignado o existe una invitación pendiente." : error.message === "invite_rate_limited" ? "Se alcanzó el límite de invitaciones. Intenta más tarde o revisa las invitaciones pendientes." : "La invitación no es válida para esta cuenta." }, status);
  }
  if (error instanceof Error && error.message === "privacy_locked") return siteAccessJson({ error: "app_locked", message: "Desbloquea la aplicación para administrar accesos." }, 423);
  return privacyErrorResponse(error);
}

export async function GET(request: Request) {
  const runtime = envFor();
  try {
    if (!runtime.DB) throw new Error("access_schema_unavailable");
    const policy = ownerPolicy(runtime), member = await resolveSiteAccess(request, runtime.DB, policy);
    adminRequired(member.role);
    const privacy = await privacyAccess(request, runtime.DB, { ownerPolicy: policy, origin: runtime.MCP_APPROVAL_ORIGIN || "", scopeId: member.tenantId });
    if (!privacy.appUnlocked) return siteAccessJson({ error: "app_locked", message: "Desbloquea la aplicación para administrar accesos." }, 423);
    const [users, invites] = await Promise.all([
      runtime.DB.prepare("SELECT user_id,email,full_name,status,invited_at,activated_at,updated_at FROM app_users ORDER BY invited_at DESC LIMIT 100").all<Record<string, unknown>>(),
      runtime.DB.prepare("SELECT id,email,status,created_at,expires_at,accepted_at FROM app_user_invites ORDER BY created_at DESC LIMIT 100").all<Record<string, unknown>>(),
    ]);
    const now = Date.now();
    return siteAccessJson({
      isOwner: true,
      siteInviteRequired: true,
      users: users.results.map(row => ({ userId: String(row.user_id), email: String(row.email), fullName: String(row.full_name || ""), status: String(row.status), invitedAt: Number(row.invited_at), activatedAt: Number(row.activated_at), updatedAt: Number(row.updated_at) })),
      invitations: invites.results.map(row => ({ invitationId: String(row.id), email: String(row.email), status: row.status === "pending" && Number(row.expires_at) <= now ? "expired" : String(row.status), createdAt: Number(row.created_at), expiresAt: Number(row.expires_at), acceptedAt: row.accepted_at == null ? null : Number(row.accepted_at) })),
    });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  const runtime = envFor();
  try {
    if (!runtime.DB) throw new Error("access_schema_unavailable");
    requireOrigin(request, runtime.MCP_APPROVAL_ORIGIN || "");
    const length = Number(request.headers.get("content-length") || 0);
    if (length > 8192) return siteAccessJson({ error: "invalid_input" }, 413);
    const body = requestSchema.safeParse(await readBoundedJson(request, 8192));
    if (!body.success) return siteAccessJson({ error: "invalid_input", message: "La solicitud no es válida." }, 400);
    if (body.data.action === "invite.accept") {
      const accepted = await acceptAccessInvitation(runtime.DB, siteIdentityFromRequest(request), body.data.token, ownerPolicy(runtime));
      return siteAccessJson(accepted);
    }

    requirePrivacyCsrf(request);
    const policy = ownerPolicy(runtime), member = await resolveSiteAccess(request, runtime.DB, policy);
    adminRequired(member.role);
    const privacy = await privacyAccess(request, runtime.DB, { ownerPolicy: policy, origin: runtime.MCP_APPROVAL_ORIGIN || "", scopeId: member.tenantId });
    if (!privacy.appUnlocked) throw new Error("privacy_locked");
    const now = Date.now();
    if (body.data.action === "invite.create") {
      const email = body.data.email.toLowerCase();
      if (email === member.email) throw new Error("invite_conflict");
      const created = await createAccessInvitation(runtime.DB, email, member, now);
      return siteAccessJson({ created: true, ...created });
    }
    if (body.data.action === "invite.renew") {
      const renewed = await renewAccessInvitation(runtime.DB, body.data.invitationId, member, now);
      return siteAccessJson({ created: true, renewed: true, ...renewed });
    }
    if (body.data.action === "invite.revoke") {
      const results = await runtime.DB.batch([
        runtime.DB.prepare("UPDATE app_user_invites SET status='revoked',revoked_at=? WHERE id=? AND status='pending'").bind(now, body.data.invitationId),
        runtime.DB.prepare("INSERT INTO app_access_audit(id,actor_user_id,invitation_id,action,occurred_at) SELECT ?,?,?, 'invitation_revoked',? WHERE EXISTS(SELECT 1 FROM app_user_invites WHERE id=? AND status='revoked' AND revoked_at=?)")
          .bind(crypto.randomUUID(), member.userId, body.data.invitationId, now, body.data.invitationId, now),
      ]);
      if (Number(results[0]?.meta?.changes || 0) !== 1) throw new Error("invite_conflict");
      return siteAccessJson({ revoked: true });
    }

    const status = body.data.action === "user.reactivate" ? "active" : body.data.action === "user.suspend" ? "suspended" : "revoked";
    await updateMemberAccessStatus(runtime.DB, member.userId, body.data.userId, status, now);
    if (status === "active") return siteAccessJson({ reactivated: true });
    return siteAccessJson({ [body.data.action === "user.suspend" ? "suspended" : "revoked"]: true });
  } catch (error) { return errorResponse(error); }
}
