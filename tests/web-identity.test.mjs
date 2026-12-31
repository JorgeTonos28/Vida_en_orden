import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createCaonaClient, createWebIdentity } from "../platform/identity/web-identity.mjs";

const owner = "0".repeat(25) + "1", member = "0".repeat(25) + "2";
const links = [
  { caonaId: owner, userId: "owner-local", email: "owner@example.test", tenantId: "home", role: "owner" },
  { caonaId: member, userId: "member-local", email: "member@example.test", tenantId: "other", role: "member" },
];
const config = { authorizeUrl: "https://core.example.test/oauth/authorize", tokenUrl: "https://core.example.test/oauth/token",
  profileUrl: "https://core.example.test/api/v1/me", redirectUrl: "https://veo.example.test/identity/callback",
  clientId: "synthetic-client", clientSecret: "synthetic-secret" };

function fixture() {
  let subject = owner, time = 1000, challenge, tokenCalls = 0, badProfile = false;
  const revoked = [];
  const caona = createCaonaClient(config, async (url, options) => {
    if (String(url) === config.tokenUrl) {
      tokenCalls++;
      const body = new URLSearchParams(options.body);
      assert.equal(body.get("client_secret"), config.clientSecret);
      assert.equal(body.get("redirect_uri"), config.redirectUrl);
      assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"), challenge);
      return Response.json({ access_token: "synthetic-core-token", token_type: "Bearer", expires_in: 300, scope: "read:me" });
    }
    assert.equal(String(url), config.profileUrl);
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer synthetic-core-token");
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
    badProfile: () => { badProfile = true; }, calls: () => tokenCalls };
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
