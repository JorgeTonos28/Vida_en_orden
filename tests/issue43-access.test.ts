import assert from "node:assert/strict";
import test from "node:test";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { DomainReferenceError } from "../lib/domain/errors.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { action as homeAction, stateFor as homeStateFor } from "../lib/domain/home-service.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { authenticateMcpRequest, McpAuthenticationError } from "../lib/mcp/auth.ts";
import { emptyData } from "../lib/app-types.ts";
import { handleNotificationRequest } from "../lib/notifications/http.ts";
import { acceptAccessInvitation, createAccessInvitation, renewAccessInvitation, updateMemberAccessStatus } from "../lib/access/invitations.ts";
import { resolveSiteAccess } from "../lib/access/site-access.ts";
import { testDatabase } from "./helpers/d1.ts";

const origin = "https://vida.example.test";
const owner = { userId: "synthetic-owner", email: "owner@example.test", fullName: "Owner" };
const ownerPolicy = { ownerUserId: owner.userId, ownerEmail: owner.email };
const instant = Date.parse("2026-12-12T12:00:00.000Z");
const identityHeaders = (userId: string, email: string) => ({ "oai-authenticated-user-id": userId, "oai-authenticated-user-email": email });

async function makeMember(database: D1Database, userId: string, email: string, now: number) {
  const actor = { ...owner, role: "owner" as const, tenantId: owner.userId, homeScopeId: HOUSEHOLD_SCOPE };
  const invitation = await createAccessInvitation(database, email, actor, now);
  const accepted = await acceptAccessInvitation(database, { userId, email, fullName: `Synthetic ${userId}` }, invitation.inviteToken, ownerPolicy, now + 1);
  assert.equal(accepted.accepted, true);
  return { invitation, access: await resolveSiteAccess(new Request(`${origin}/api/state`, { headers: identityHeaders(userId, email) }), database, ownerPolicy) };
}

test("issue #43 invitations are recipient-bound, atomic, idempotent, and create only an empty tenant shell", async () => {
  const fixture = testDatabase();
  try {
    const actor = { ...owner, role: "owner" as const, tenantId: owner.userId, homeScopeId: HOUSEHOLD_SCOPE };
    const invitation = await createAccessInvitation(fixture.database, "Invitee.A@example.test", actor, instant);
    assert.equal(invitation.email, "invitee.a@example.test");
    await assert.rejects(() => acceptAccessInvitation(fixture.database, { userId: "wrong", email: "other@example.test", fullName: null }, invitation.inviteToken, ownerPolicy, instant + 1), /invite_invalid/);
    const identity = { userId: "guest-a", email: "invitee.a@example.test", fullName: "Guest A" };
    const concurrent = await Promise.all([
      acceptAccessInvitation(fixture.database, identity, invitation.inviteToken, ownerPolicy, instant + 1),
      acceptAccessInvitation(fixture.database, identity, invitation.inviteToken, ownerPolicy, instant + 1),
    ]);
    assert.deepEqual(concurrent.map(item => item.accepted), [true, true]);
    assert.equal(concurrent.filter(item => !item.idempotent).length, 1);
    assert.equal(Number(fixture.sqlite.prepare("SELECT COUNT(*) total FROM app_users WHERE user_id='guest-a'").get()?.total), 1);
    assert.equal(Number(fixture.sqlite.prepare("SELECT COUNT(*) total FROM home_workspaces WHERE user_id=(SELECT tenant_id FROM app_users WHERE user_id='guest-a')").get()?.total), 1);
    assert.equal(Number(fixture.sqlite.prepare("SELECT COUNT(*) total FROM finance_categories WHERE owner_id=(SELECT tenant_id FROM app_users WHERE user_id='guest-a')").get()?.total), 0);
    assert.equal(Number(fixture.sqlite.prepare("SELECT COUNT(*) total FROM home_tasks WHERE user_id=(SELECT tenant_id FROM app_users WHERE user_id='guest-a')").get()?.total), 0);
    assert.equal(Number(fixture.sqlite.prepare("SELECT COUNT(*) total FROM app_access_audit WHERE invitation_id=? AND action='invitation_accepted'").get(invitation.invitationId)?.total), 1);
    await assert.rejects(() => acceptAccessInvitation(fixture.database, { ...owner, fullName: null }, invitation.inviteToken, ownerPolicy, instant + 2), /invite_invalid/);

    const expired = await createAccessInvitation(fixture.database, "late@example.test", actor, instant + 10);
    await assert.rejects(() => acceptAccessInvitation(fixture.database, { userId: "late", email: "late@example.test", fullName: null }, expired.inviteToken, ownerPolicy, instant + 8 * 86_400_000), /invite_expired/);
    assert.equal(fixture.sqlite.prepare("SELECT status FROM app_user_invites WHERE id=?").get(expired.invitationId)?.status, "expired");
    const renewed = await renewAccessInvitation(fixture.database, expired.invitationId, actor, instant + 8 * 86_400_000);
    assert.equal(renewed.email, "late@example.test");
    assert.notEqual(renewed.invitationId, expired.invitationId);
    await assert.rejects(() => acceptAccessInvitation(fixture.database, { userId: "late", email: "late@example.test", fullName: null }, expired.inviteToken, ownerPolicy, instant + 8 * 86_400_001), /invite_invalid/);
    const renewedMembership = await acceptAccessInvitation(fixture.database, { userId: "late", email: "late@example.test", fullName: null }, renewed.inviteToken, ownerPolicy, instant + 8 * 86_400_001);
    assert.equal(renewedMembership.accepted, true);
    const revoked = await createAccessInvitation(fixture.database, "revoked@example.test", actor, instant + 20);
    await fixture.database.prepare("UPDATE app_user_invites SET status='revoked',revoked_at=? WHERE id=?").bind(instant + 21, revoked.invitationId).run();
    await assert.rejects(() => acceptAccessInvitation(fixture.database, { userId: "revoked", email: "revoked@example.test", fullName: null }, revoked.inviteToken, ownerPolicy, instant + 22), /invite_invalid/);
  } finally { fixture.close(); }
});

test("invite creation is bounded per hour and by pending invitation count", async () => {
  const fixture = testDatabase();
  try {
    const actor = { ...owner, role: "owner" as const, tenantId: owner.userId, homeScopeId: HOUSEHOLD_SCOPE };
    for (let index = 0; index < 10; index++) {
      await createAccessInvitation(fixture.database, `invite-${index}@example.test`, actor, instant + index);
    }
    await assert.rejects(
      () => createAccessInvitation(fixture.database, "invite-11@example.test", actor, instant + 20),
      /invite_rate_limited/,
    );
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM app_user_invites WHERE status='pending'").get()?.total, 10);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM app_access_audit WHERE action='invitation_created'").get()?.total, 10);
  } finally { fixture.close(); }
});

test("owner, two guests, finance, tasks, and cross-tenant references stay isolated", async () => {
  const fixture = testDatabase();
  const { database, sqlite } = fixture;
  try {
    sqlite.prepare("INSERT INTO home_tasks(id,user_id,title,updated_at) VALUES(?,?,?,?)").run("owner-task", HOUSEHOLD_SCOPE, "Owner record", "2026-12-12T00:00:00.000Z");
    const a = await makeMember(database, "guest-a", "a@example.test", instant);
    const b = await makeMember(database, "guest-b", "b@example.test", instant + 100);
    assert.notEqual(a.access.tenantId, b.access.tenantId);
    assert.equal(a.access.homeScopeId, a.access.tenantId);
    assert.equal(b.access.homeScopeId, b.access.tenantId);
    assert.equal(a.access.role, "member");
    const ownerAccess = await resolveSiteAccess(new Request(`${origin}/api/state`, { headers: identityHeaders(owner.userId, owner.email) }), database, ownerPolicy);
    assert.equal(ownerAccess.homeScopeId, HOUSEHOLD_SCOPE);

    for (const access of [a.access, b.access]) {
      const initial = await runWithDomainDatabase(database, () => Promise.all([homeStateFor(), v2StateFor(access.tenantId)]), undefined, access.homeScopeId);
      assert.deepEqual(initial[0].tasks, []);
      assert.deepEqual(initial[0].notes, []);
      assert.deepEqual(initial[1].finance.categories, []);
      assert.deepEqual(initial[1].finance.accounts, []);
      assert.deepEqual(initial[1].events, []);
      assert.deepEqual((initial[1].shopping as unknown as Record<string, unknown>).products, []);
    }

    await runWithDomainDatabase(database, () => homeAction(a.access.tenantId, "Guest A", { action: "createTask", title: "Mismo nombre" }), undefined, a.access.homeScopeId);
    await runWithDomainDatabase(database, () => homeAction(b.access.tenantId, "Guest B", { action: "createTask", title: "Mismo nombre" }), undefined, b.access.homeScopeId);
    for (const access of [a.access, b.access]) {
      await runWithDomainDatabase(database, () => v2Action(access.tenantId, { action: "finance.category.create", name: "Comida", kind: "expense" }, { seedPersonalDefaults: false }), undefined, access.homeScopeId);
    }
    const bankWorkspace = async (access: typeof a.access) => runWithDomainDatabase(database, async () => {
      const bank = await v2Action(access.tenantId, { action: "finance.bank.create", displayName: "Banco personal" }, { seedPersonalDefaults: false });
      assert.ok(bank, "bank creation returns its tenant-owned record id");
      const space = await v2Action(access.tenantId, { action: "finance.space.create", name: "Personal" }, { seedPersonalDefaults: false });
      assert.ok(space, "space creation returns its tenant-owned record id");
      const account = await v2Action(access.tenantId, { action: "finance.account.create", name: "Cuenta principal", type: "bank", bankId: bank.id, openingBalanceMinor: 1000, openingBalanceDate: "2026-12-12", spaceId: space.id }, { seedPersonalDefaults: false });
      assert.ok(account, "account creation returns its tenant-owned record id");
      await v2Action(access.tenantId, { action: "finance.account.details.update", id: account.id, bankId: bank.id, holderName: access.tenantId, accountNumber: `${access.userId}-account`, accountType: "savings", currency: "DOP" }, { seedPersonalDefaults: false });
      await v2Action(access.tenantId, { action: "finance.space.set_default", spaceId: space.id }, { seedPersonalDefaults: false });
      return { bankId: bank.id as string, accountId: account.id as string, spaceId: space.id as string };
    }, undefined, access.homeScopeId);
    const [aFinance, bFinance] = await Promise.all([bankWorkspace(a.access), bankWorkspace(b.access)]);
    assert.notEqual(aFinance.bankId, bFinance.bankId, "identical bank names remain personal to each tenant");
    assert.notEqual(aFinance.spaceId, bFinance.spaceId, "identical finance-space names remain personal to each tenant");
    const [aFinanceState, bFinanceState] = await Promise.all([
      runWithDomainDatabase(database, () => v2StateFor(a.access.tenantId), undefined, a.access.homeScopeId),
      runWithDomainDatabase(database, () => v2StateFor(b.access.tenantId), undefined, b.access.homeScopeId),
    ]);
    assert.deepEqual(aFinanceState.finance.banks.map(bank => bank.id), [aFinance.bankId]);
    assert.deepEqual(bFinanceState.finance.banks.map(bank => bank.id), [bFinance.bankId]);
    assert.deepEqual(aFinanceState.finance.accounts.map(account => account.id), [aFinance.accountId]);
    assert.deepEqual(bFinanceState.finance.accounts.map(account => account.id), [bFinance.accountId]);
    assert.equal(aFinanceState.finance.accounts[0].accountNumber, "guest-a-account");
    assert.equal(bFinanceState.finance.accounts[0].accountNumber, "guest-b-account");
    assert.equal(aFinanceState.finance.spaces[0].name, "Personal");
    assert.equal(bFinanceState.finance.spaces[0].name, "Personal");
    await assert.rejects(() => runWithDomainDatabase(database, () => v2Action(a.access.tenantId, { action: "finance.bank.update", id: bFinance.bankId, displayName: "Foreign bank" }, { seedPersonalDefaults: false }), undefined, a.access.homeScopeId), error => error instanceof DomainReferenceError);
    await assert.rejects(() => runWithDomainDatabase(database, () => v2Action(a.access.tenantId, { action: "finance.account.details.update", id: bFinance.accountId, holderName: "Foreign" }, { seedPersonalDefaults: false }), undefined, a.access.homeScopeId), error => error instanceof DomainReferenceError);
    await assert.rejects(() => runWithDomainDatabase(database, () => v2Action(a.access.tenantId, { action: "finance.space.assign_account", accountId: bFinance.accountId, spaceId: aFinance.spaceId }, { seedPersonalDefaults: false }), undefined, a.access.homeScopeId), error => error instanceof DomainReferenceError);
    const [aState, bState, ownerState] = await Promise.all([
      runWithDomainDatabase(database, () => Promise.all([homeStateFor(), v2StateFor(a.access.tenantId)]), undefined, a.access.homeScopeId),
      runWithDomainDatabase(database, () => Promise.all([homeStateFor(), v2StateFor(b.access.tenantId)]), undefined, b.access.homeScopeId),
      runWithDomainDatabase(database, () => homeStateFor(), undefined, HOUSEHOLD_SCOPE),
    ]);
    assert.deepEqual(aState[0].tasks.map(item => item.title), ["Mismo nombre"]);
    assert.deepEqual(bState[0].tasks.map(item => item.title), ["Mismo nombre"]);
    assert.deepEqual(ownerState.tasks.map(item => item.title), ["Owner record"]);
    assert.deepEqual(aState[1].finance.categories.map(item => item.name), ["Comida"]);
    assert.deepEqual(bState[1].finance.categories.map(item => item.name), ["Comida"]);

    sqlite.prepare("INSERT INTO home_areas(id,scope_id,name,created_at,updated_at) VALUES(?,?,?,?,?)").run("area-from-b", b.access.homeScopeId, "B only", "2026-12-12", "2026-12-12");
    await assert.rejects(
      () => runWithDomainDatabase(database, () => homeAction(a.access.tenantId, "Guest A", { action: "createTask", title: "Cross link", areaId: "area-from-b" }), undefined, a.access.homeScopeId),
      error => error instanceof DomainReferenceError,
    );
    await assert.rejects(() => resolveSiteAccess(new Request(`${origin}/api/state`, { headers: identityHeaders("guest-a", "b@example.test") }), database, ownerPolicy), error => error instanceof Error && error.message === "No tienes acceso a este espacio.");
    await database.prepare("UPDATE app_users SET status='suspended' WHERE user_id='guest-b'").run();
    await assert.rejects(() => resolveSiteAccess(new Request(`${origin}/api/state`, { headers: identityHeaders("guest-b", "b@example.test") }), database, ownerPolicy), error => error instanceof Error && error.message === "No tienes acceso a este espacio.");
    assert.throws(() => authenticateMcpRequest(new Request(`${origin}/mcp`, { headers: identityHeaders("guest-a", "a@example.test") }), ownerPolicy), (error: unknown) => error instanceof McpAuthenticationError && error.code === "owner_only");
  } finally { fixture.close(); }
});

test("notification history and read mutations are tenant-scoped", async () => {
  const fixture = testDatabase();
  const { database, sqlite } = fixture;
  try {
    const a = await makeMember(database, "guest-a", "a@example.test", instant);
    await makeMember(database, "guest-b", "b@example.test", instant + 100);
    sqlite.prepare("INSERT INTO notifications(id,owner_id,event_key,module,notice_type,entity_type,entity_id,occurrence_key,rule_key,title,body,scheduled_at,generated_at,read_at,cancelled_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)")
      .run("notice-a", a.access.tenantId, "unique-event-a", "tasks", "due", "task", "a-private-task", "", "rule-a", "Private A", "Only A", instant - 1000, instant - 500);
    const dependencies = {
      database, ownerPolicy, origin, now: () => instant,
      resolveAccess: (request: Request) => resolveSiteAccess(request, database, ownerPolicy),
      authorize: async () => ({ appUnlocked: true, financeUnlocked: true }),
      loadData: async () => structuredClone(emptyData),
    };
    const guestB = identityHeaders("guest-b", "b@example.test");
    const get = await handleNotificationRequest(new Request(`${origin}/api/notifications?state=all`, { headers: guestB }), dependencies);
    assert.equal(get.status, 200);
    const result = await get.json() as { total: number; unreadCount: number; notifications: Array<Record<string, unknown>>; csrfToken: string };
    assert.equal(result.total, result.notifications.length);
    assert.ok(result.notifications.every(item => item.id !== "notice-a" && item.title !== "Private A" && item.body !== "Only A"));
    const cookie = get.headers.getSetCookie().map(value => value.split(";", 1)[0]).join("; ");
    const read = await handleNotificationRequest(new Request(`${origin}/api/notifications`, { method: "POST", headers: { ...guestB, origin, "content-type": "application/json", cookie, "x-veo-notification-csrf": result.csrfToken }, body: JSON.stringify({ action: "read", notificationId: "notice-a" }) }), dependencies);
    assert.equal(read.status, 404);
    assert.equal(sqlite.prepare("SELECT read_at FROM notifications WHERE id='notice-a'").get()?.read_at, null);
  } finally { fixture.close(); }
});

test("suspension revokes sessions but preserves device lock settings for safe reactivation", async () => {
  const fixture = testDatabase();
  try {
    const guest = await makeMember(fixture.database, "guest-a", "a@example.test", instant);
    const tenant = guest.access.tenantId;
    fixture.sqlite.prepare("INSERT INTO privacy_devices(device_hash,owner_id,app_locked,finance_locked,created_at,last_seen_at) VALUES(?,?,0,0,?,?)")
      .run("guest-device", tenant, instant, instant);
    fixture.sqlite.prepare("INSERT INTO privacy_challenges(challenge,owner_id,device_hash,purpose,origin,created_at,expires_at,used) VALUES(?,?,?,'settings',?,?,?,0)")
      .run("guest-challenge", tenant, "guest-device", origin, instant, instant + 120_000);
    fixture.sqlite.prepare("INSERT INTO privacy_sessions(session_hash,challenge,owner_id,device_hash,level,parent_session_hash,created_at,expires_at,last_activity_at,revoked_at) VALUES(?,?,?,?, 'app',NULL,?,?,?,NULL)")
      .run("guest-session", "guest-session-challenge", tenant, "guest-device", instant, instant + 28_800_000, instant);

    await updateMemberAccessStatus(fixture.database, owner.userId, "guest-a", "suspended", instant + 10);
    assert.equal(fixture.sqlite.prepare("SELECT status FROM app_users WHERE user_id='guest-a'").get()?.status, "suspended");
    assert.equal(fixture.sqlite.prepare("SELECT revoked_at FROM privacy_sessions WHERE session_hash='guest-session'").get()?.revoked_at, instant + 10);
    assert.equal(fixture.sqlite.prepare("SELECT used FROM privacy_challenges WHERE challenge='guest-challenge'").get()?.used, 1);
    assert.deepEqual({ ...fixture.sqlite.prepare("SELECT app_locked,finance_locked FROM privacy_devices WHERE device_hash='guest-device'").get() as Record<string, unknown> }, { app_locked: 0, finance_locked: 0 });

    await updateMemberAccessStatus(fixture.database, owner.userId, "guest-a", "active", instant + 20);
    assert.equal(fixture.sqlite.prepare("SELECT status FROM app_users WHERE user_id='guest-a'").get()?.status, "active");
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM home_workspaces WHERE user_id=?").get(tenant)?.total, 1);
    assert.equal(fixture.sqlite.prepare("SELECT COUNT(*) AS total FROM app_access_audit WHERE target_user_id='guest-a' AND action IN ('user_suspended','user_reactivated')").get()?.total, 2);
  } finally { fixture.close(); }
});
