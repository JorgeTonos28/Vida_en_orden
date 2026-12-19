import type { McpOwnerPolicy } from "../mcp/auth.ts";
import type { AppAccessContext, SiteIdentity } from "./site-access.ts";

type AccessDatabase = Pick<D1Database, "prepare" | "batch">;
const MAX_PENDING_INVITATIONS = 100;
const MAX_INVITATIONS_PER_HOUR = 10;
const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

export async function hashInvitationToken(token: string) {
  const value = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2, "0")).join("");
}

function isOwnerIdentity(identity: SiteIdentity, policy: McpOwnerPolicy) {
  const ownerId = policy.ownerUserId?.trim() || "", ownerEmail = policy.ownerEmail?.trim().toLowerCase() || "";
  return Boolean(ownerId && identity.userId === ownerId || ownerEmail && identity.email === ownerEmail);
}

export async function createAccessInvitation(database: AccessDatabase, emailInput: string, actor: AppAccessContext, now = Date.now()) {
  const email = emailInput.trim().toLowerCase();
  const account = await database.prepare("SELECT user_id FROM app_users WHERE email=?").bind(email).first();
  if (account) throw new Error("invite_conflict");
  await database.prepare("UPDATE app_user_invites SET status='expired' WHERE status='pending' AND expires_at<=?").bind(now).run();
  const pending = await database.prepare("SELECT id FROM app_user_invites WHERE email=? AND status='pending'").bind(email).first();
  if (pending) throw new Error("invite_conflict");
  const invitationId = crypto.randomUUID(), tenantId = crypto.randomUUID(), inviteToken = randomToken(), tokenHash = await hashInvitationToken(inviteToken), expiresAt = now + 7 * 86_400_000;
  try {
    const results = await database.batch([
      database.prepare("INSERT INTO app_user_invites(id,email,token_hash,tenant_id,created_by_user_id,status,created_at,expires_at,accepted_at,accepted_user_id,revoked_at) SELECT ?,?,?,?,?, 'pending', ?,?,NULL,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM app_users WHERE email=?) AND NOT EXISTS(SELECT 1 FROM app_user_invites WHERE email=? AND status='pending' AND expires_at>?) AND (SELECT COUNT(*) FROM app_user_invites WHERE status='pending' AND expires_at>?)<? AND (SELECT COUNT(*) FROM app_user_invites WHERE created_by_user_id=? AND created_at>?)<?")
        .bind(invitationId, email, tokenHash, tenantId, actor.userId, now, expiresAt, email, email, now, now, MAX_PENDING_INVITATIONS, actor.userId, now - 3_600_000, MAX_INVITATIONS_PER_HOUR),
      database.prepare("INSERT INTO app_access_audit(id,actor_user_id,target_user_id,invitation_id,action,occurred_at) SELECT ?,?,NULL,?,'invitation_created',? WHERE EXISTS(SELECT 1 FROM app_user_invites WHERE id=? AND status='pending')")
        .bind(crypto.randomUUID(), actor.userId, invitationId, now, invitationId),
    ]);
    if (Number(results[0]?.meta?.changes || 0) !== 1 || Number(results[1]?.meta?.changes || 0) !== 1) throw new Error("invite_conflict");
  } catch {
    const [recent, pending] = await Promise.all([
      database.prepare("SELECT COUNT(*) AS total FROM app_user_invites WHERE created_by_user_id=? AND created_at>?").bind(actor.userId, now - 3_600_000).first<{ total: number }>(),
      database.prepare("SELECT COUNT(*) AS total FROM app_user_invites WHERE status='pending' AND expires_at>?").bind(now).first<{ total: number }>(),
    ]);
    if (Number(recent?.total || 0) >= MAX_INVITATIONS_PER_HOUR || Number(pending?.total || 0) >= MAX_PENDING_INVITATIONS) throw new Error("invite_rate_limited");
    throw new Error("invite_conflict");
  }
  return { invitationId, email, expiresAt, inviteToken };
}

export async function renewAccessInvitation(database: AccessDatabase, invitationId: string, actor: AppAccessContext, now = Date.now()) {
  const previous = await database.prepare("SELECT id,email,status,expires_at FROM app_user_invites WHERE id=? LIMIT 1")
    .bind(invitationId).first<{ id: string; email: string; status: string; expires_at: number }>();
  if (!previous || previous.status !== "expired" && !(previous.status === "pending" && Number(previous.expires_at) <= now)) throw new Error("invite_conflict");
  const account = await database.prepare("SELECT user_id FROM app_users WHERE email=?").bind(previous.email).first();
  if (account) throw new Error("invite_conflict");
  const otherPending = await database.prepare("SELECT id FROM app_user_invites WHERE email=? AND status='pending' AND id<>? AND expires_at>? LIMIT 1")
    .bind(previous.email, invitationId, now).first();
  if (otherPending) throw new Error("invite_conflict");
  const newId = crypto.randomUUID(), tenantId = crypto.randomUUID(), inviteToken = randomToken(), tokenHash = await hashInvitationToken(inviteToken), expiresAt = now + 7 * 86_400_000;
  try {
    const results = await database.batch([
      database.prepare("UPDATE app_user_invites SET status='expired' WHERE email=? AND status='pending' AND expires_at<=?").bind(previous.email, now),
      database.prepare("INSERT INTO app_user_invites(id,email,token_hash,tenant_id,created_by_user_id,status,created_at,expires_at,accepted_at,accepted_user_id,revoked_at) SELECT ?,?,?,?,?, 'pending', ?,?,NULL,NULL,NULL WHERE NOT EXISTS(SELECT 1 FROM app_user_invites WHERE email=? AND status='pending' AND expires_at>?) AND (SELECT COUNT(*) FROM app_user_invites WHERE status='pending' AND expires_at>?)<? AND (SELECT COUNT(*) FROM app_user_invites WHERE created_by_user_id=? AND created_at>?)<?")
        .bind(newId, previous.email, tokenHash, tenantId, actor.userId, now, expiresAt, previous.email, now, now, MAX_PENDING_INVITATIONS, actor.userId, now - 3_600_000, MAX_INVITATIONS_PER_HOUR),
      database.prepare("INSERT INTO app_access_audit(id,actor_user_id,target_user_id,invitation_id,action,occurred_at) SELECT ?,?,NULL,?,'invitation_renewed',? WHERE EXISTS(SELECT 1 FROM app_user_invites WHERE id=? AND status='pending')")
        .bind(crypto.randomUUID(), actor.userId, newId, now, newId),
    ]);
    if (Number(results[1]?.meta?.changes || 0) !== 1 || Number(results[2]?.meta?.changes || 0) !== 1) throw new Error("invite_conflict");
  } catch {
    const [recent, pending] = await Promise.all([
      database.prepare("SELECT COUNT(*) AS total FROM app_user_invites WHERE created_by_user_id=? AND created_at>?").bind(actor.userId, now - 3_600_000).first<{ total: number }>(),
      database.prepare("SELECT COUNT(*) AS total FROM app_user_invites WHERE status='pending' AND expires_at>?").bind(now).first<{ total: number }>(),
    ]);
    if (Number(recent?.total || 0) >= MAX_INVITATIONS_PER_HOUR || Number(pending?.total || 0) >= MAX_PENDING_INVITATIONS) throw new Error("invite_rate_limited");
    throw new Error("invite_conflict");
  }
  return { invitationId: newId, email: previous.email, expiresAt, inviteToken };
}

export async function acceptAccessInvitation(database: AccessDatabase, identity: SiteIdentity, token: string, ownerPolicy: McpOwnerPolicy, now = Date.now()) {
  if (isOwnerIdentity(identity, ownerPolicy)) throw new Error("invite_invalid");
  const hash = await hashInvitationToken(token);
  const invite = await database.prepare("SELECT id,email,tenant_id,status,expires_at,accepted_user_id FROM app_user_invites WHERE token_hash=? LIMIT 1")
    .bind(hash).first<{ id: string; email: string; tenant_id: string; status: string; expires_at: number; accepted_user_id: string | null }>();
  if (!invite || String(invite.email).toLowerCase() !== identity.email) throw new Error("invite_invalid");
  const lookupActiveMembership = () => database.prepare("SELECT user_id FROM app_users WHERE user_id=? AND email=? AND invitation_id=? AND tenant_id=? AND status='active'")
    .bind(identity.userId, identity.email, invite.id, invite.tenant_id).first();
  if (invite.status === "accepted" && invite.accepted_user_id === identity.userId && await lookupActiveMembership()) return { accepted: true, idempotent: true };
  if (invite.status !== "pending") throw new Error("invite_invalid");
  if (Number(invite.expires_at) <= now) {
    await database.prepare("UPDATE app_user_invites SET status='expired' WHERE id=? AND status='pending' AND expires_at<=?").bind(invite.id, now).run();
    throw new Error("invite_expired");
  }
  const existingAccount = await database.prepare("SELECT user_id,email,invitation_id,tenant_id,status FROM app_users WHERE user_id=? OR email=? LIMIT 1")
    .bind(identity.userId, identity.email).first<{ user_id: string; email: string; invitation_id: string; tenant_id: string; status: string }>();
  if (existingAccount) {
    if (existingAccount.user_id === identity.userId && existingAccount.email === identity.email && existingAccount.invitation_id === invite.id && existingAccount.tenant_id === invite.tenant_id && existingAccount.status === "active") return { accepted: true, idempotent: true };
    throw new Error("invite_invalid");
  }
  const displayName = identity.fullName || "", stamp = new Date(now).toISOString();
  try {
    const results = await database.batch([
      database.prepare("UPDATE app_user_invites SET status='accepted',accepted_at=?,accepted_user_id=? WHERE id=? AND token_hash=? AND email=? AND status='pending' AND expires_at>?")
        .bind(now, identity.userId, invite.id, hash, identity.email, now),
      database.prepare("INSERT INTO app_users(user_id,email,tenant_id,invitation_id,full_name,status,invited_at,activated_at,created_at,updated_at) SELECT ?,?,?,?,?, 'active', ?,?,?,? WHERE EXISTS(SELECT 1 FROM app_user_invites WHERE id=? AND token_hash=? AND email=? AND status='accepted' AND accepted_user_id=? AND tenant_id=? AND expires_at>?)")
        .bind(identity.userId, identity.email, invite.tenant_id, invite.id, displayName, now, now, now, now, invite.id, hash, identity.email, identity.userId, invite.tenant_id, now),
      database.prepare("INSERT OR IGNORE INTO home_workspaces(user_id,budget_limit,sort_mode,created_at,updated_at) SELECT ?,NULL,'manual',?,? WHERE EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND tenant_id=? AND invitation_id=? AND status='active')")
        .bind(invite.tenant_id, stamp, stamp, identity.userId, invite.tenant_id, invite.id),
      database.prepare("INSERT INTO app_access_audit(id,actor_user_id,target_user_id,invitation_id,action,occurred_at) SELECT ?,?,?,?,'invitation_accepted',? WHERE EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND tenant_id=? AND invitation_id=? AND status='active')")
        .bind(crypto.randomUUID(), identity.userId, identity.userId, invite.id, now, identity.userId, invite.tenant_id, invite.id),
    ]);
    if ([0, 1, 2, 3].some(index => Number(results[index]?.meta?.changes || 0) !== 1)) throw new Error("invite_invalid");
    return { accepted: true, idempotent: false };
  } catch (error) {
    if (await lookupActiveMembership()) return { accepted: true, idempotent: true };
    throw error;
  }
}

export async function updateMemberAccessStatus(database: AccessDatabase, actorUserId: string, targetUserId: string, status: "suspended" | "revoked" | "active", now = Date.now()) {
  const target = await database.prepare("SELECT tenant_id,status FROM app_users WHERE user_id=? LIMIT 1")
    .bind(targetUserId).first<{ tenant_id: string; status: string }>();
  if (!target) throw new Error("invite_conflict");
  if (status === "active") {
    const result = await database.prepare("UPDATE app_users SET status='active',updated_at=? WHERE user_id=? AND status IN ('suspended','revoked')")
      .bind(now, targetUserId).run();
    if (Number(result.meta?.changes || 0) !== 1) throw new Error("invite_conflict");
    await database.prepare("INSERT INTO app_access_audit(id,actor_user_id,target_user_id,action,occurred_at) VALUES(?,?,?,'user_reactivated',?)")
      .bind(crypto.randomUUID(), actorUserId, targetUserId, now).run();
    return;
  }
  const auditAction = status === "suspended" ? "user_suspended" : "user_revoked";
  const results = await database.batch([
    database.prepare("UPDATE app_users SET status=?,updated_at=? WHERE user_id=? AND status='active'").bind(status, now, targetUserId),
    // Revoke sessions and pending challenges, but preserve each device's lock
    // state. Forced locks could strand a reactivated user with no passkey.
    database.prepare("UPDATE privacy_sessions SET revoked_at=? WHERE owner_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND status=?)").bind(now, target.tenant_id, targetUserId, status),
    database.prepare("UPDATE privacy_challenges SET used=1 WHERE owner_id=? AND used=0 AND EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND status=?)").bind(target.tenant_id, targetUserId, status),
    database.prepare("UPDATE mcp_owner_authorizations SET revoked_at=? WHERE owner_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND status=?)").bind(now, target.tenant_id, targetUserId, status),
    database.prepare("DELETE FROM mcp_owner_authorization_challenges WHERE owner_id=? AND EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND status=?)").bind(target.tenant_id, targetUserId, status),
    database.prepare("INSERT INTO app_access_audit(id,actor_user_id,target_user_id,action,occurred_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM app_users WHERE user_id=? AND status=?)")
      .bind(crypto.randomUUID(), actorUserId, targetUserId, auditAction, now, targetUserId, status),
  ]);
  if (Number(results[0]?.meta?.changes || 0) !== 1) throw new Error("invite_conflict");
}
