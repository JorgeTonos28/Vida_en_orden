import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createCaonaClient, createWebIdentity } from "../platform/identity/web-identity.mjs";
import { createLocalAccessPolicy } from "../platform/identity/identity-gateway.mjs";

const owner = "0".repeat(25) + "1", member = "0".repeat(25) + "2";
const coreToken = "synthetic-core-token";
const links = [
  { caonaId: owner, userId: "owner-local", email: "owner@example.test", tenantId: "home", role: "owner" },
  { caonaId: member, userId: "member-local", email: "member@example.test", tenantId: "other", role: "member" },
];
const config = { authorizeUrl: "https://core.example.test/oauth/authorize", tokenUrl: "https://core.example.test/oauth/token",
  profileUrl: "https://core.example.test/api/v1/me", redirectUrl: "https://veo.example.test/identity/callback",
  clientId: "synthetic-client", clientSecret: "synthetic-secret" };

function fixture() {
  let subject = owner, time = 1000, challenge, tokenCalls = 0, revocations = 0, badProfile = false;
  const revoked = [];
  const caona = createCaonaClient(config, async (url, options) => {
    assert.equal(options.redirect, "error");
    if (String(url) === "https://core.example.test/oauth/revoke") {
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("token"), coreToken);
      assert.equal(body.get("client_secret"), config.clientSecret);
      revocations++;
      return new Response(null, { status: 200 });
    }
    if (String(url) === config.tokenUrl) {
      tokenCalls++;
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("client_secret"), config.clientSecret);
      assert.equal(body.get("redirect_uri"), config.redirectUrl);
      assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"), challenge);
      return Response.json({ access_token: coreToken, token_type: "Bearer", expires_in: 300, scope: "read:me" });
    }
    assert.equal(String(url), config.profileUrl);
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer " + coreToken);
    return Response.json({ data: { caona_user_id: subject, email: { verified: !badProfile }, account: { type: "individual", status: "active" } } });
  });
  const web = createWebIdentity({ caona, links, now: () => time, onRevoke: id => revoked.push(id) });
  async function begin() {
    const flow = await web.begin("/oauth/authorize?client_id=synthetic");
    const url = new URL(flow.url);
    challenge = url.searchParams.get("code_challenge");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    return { cookie: flow.cookie, callback: config.redirectUrl + "?code=synthetic&state=" + url.searchParams.get("state") };
  }
  return { web, begin, revoked, setSubject: id => { subject = id; }, advance: ms => { time += ms; },
    badProfile: () => { badProfile = true; }, calls: () => tokenCalls, revocations: () => revocations };
}

test("Core authorization uses PKCE, stable links, session rotation and revocation", async () => {
  const f = fixture(), first = await f.begin();
  const { token, returnTo } = await f.web.complete(first.callback, first.cookie);
  assert.equal(returnTo, "/oauth/authorize?client_id=synthetic");
  const session = f.web.session(token);
  assert.equal(session.userId, "owner-local");
  assert.equal(session.tenantId, "home");
  assert.equal(f.web.validCsrf(token, session.csrf), true);
  assert.equal(f.web.validCsrf(token, "forged"), false);
  assert.equal(f.revocations(), 1);
  await assert.rejects(f.web.complete(first.callback, first.cookie));
  f.setSubject(member);
  const second = await f.begin();
  const replacement = await f.web.complete(second.callback, second.cookie, token);
  assert.equal(f.web.session(token), null);
  assert.equal(f.web.session(replacement.token).role, "member");
  assert.deepEqual(f.revoked, [session.sessionId]);
  f.web.logout(replacement.token);
  assert.equal(f.web.session(replacement.token), null);
});

test("expired, forged, unlinked and unverified identities fail closed", async () => {
  const f = fixture();
  let flow = await f.begin();
  await assert.rejects(f.web.complete(flow.callback.replace(/state=.*/, "state=forged"), flow.cookie));
  assert.equal(f.calls(), 0);
  flow = await f.begin(); f.advance(300_001);
  await assert.rejects(f.web.complete(flow.callback, flow.cookie));
  f.setSubject("0".repeat(25) + "3"); flow = await f.begin();
  await assert.rejects(f.web.complete(flow.callback, flow.cookie));
  f.setSubject(owner); f.badProfile(); flow = await f.begin();
  await assert.rejects(f.web.complete(flow.callback, flow.cookie));
  assert.equal(f.revocations(), 2);
  await assert.rejects(f.web.begin("//evil.example.test"));
});

test("sessions expire and cannot authorize further requests", async () => {
  const f = fixture(), flow = await f.begin();
  const { token } = await f.web.complete(flow.callback, flow.cookie);
  const { sessionId, csrf } = f.web.session(token);
  f.advance(30 * 60_000);
  assert.equal(f.web.session(token), null);
  assert.equal(f.web.activeSession(sessionId), false);
  assert.equal(f.web.validCsrf(token, csrf), false);
});

test("local membership is revalidated and cannot cross tenants or become owner", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE app_users(user_id TEXT, email TEXT, tenant_id TEXT, status TEXT)");
    db.prepare("INSERT INTO app_users VALUES(?,?,?,?)").run("member", "member@example.test", "tenant-a", "active");
    const policy = createLocalAccessPolicy(db, { ownerId: "owner", ownerEmail: "owner@example.test", householdScope: "shared" });
    const member = { userId: "member", email: "member@example.test", tenantId: "tenant-a", role: "member" };
    assert.equal(policy(member), true);
    assert.equal(policy({ ...member, tenantId: "tenant-b" }), false);
    assert.equal(policy({ ...member, role: "owner" }), false);
    assert.equal(policy({ ...member, email: "other@example.test" }), false);
    db.exec("UPDATE app_users SET status='suspended'");
    assert.equal(policy(member), false);
    assert.equal(policy({ userId: "owner", email: "owner@example.test", tenantId: "owner", role: "owner" }), true);
  } finally { db.close(); }
});
