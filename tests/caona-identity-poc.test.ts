import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { caonaLoginExperiment } from "../platform/identity/caona-experiment.ts";

const accessToken = randomBytes(32).toString("hex");
const config = {
  authorizeUrl: "https://core.example.invalid/oauth/authorize",
  tokenUrl: "https://core.example.invalid/oauth/token",
  profileUrl: "https://core.example.invalid/api/v1/me",
  redirectUrl: "https://vida.example.invalid/auth/callback",
  clientId: "synthetic-client", clientSecret: randomBytes(32).toString("hex"), ownerCaonaId: "synthetic-owner",
};
const profile = {
  data: { caona_user_id: "synthetic-owner", email: { verified: true },
    account: { type: "individual", status: "active" } },
};
function callback(flow: { url: string }) {
  const state = new URL(flow.url).searchParams.get("state")!;
  return config.redirectUrl + "?code=synthetic-code&state=" + state;
}

test("confidential-client experiment binds PKCE and one-time state, then checks the owner profile", async () => {
  let challenge = "";
  const calls: string[] = [];
  const experiment = caonaLoginExperiment(config, async request => {
    calls.push(request.url);
    assert.equal(request.redirect, "error");
    if (request.url === config.tokenUrl) {
      const body = new URLSearchParams(request.body);
      assert.equal(body.get("grant_type"), "authorization_code");
      assert.equal(body.get("client_secret"), config.clientSecret);
      assert.equal(body.get("redirect_uri"), config.redirectUrl);
      assert.equal(createHash("sha256").update(body.get("code_verifier")!).digest("base64url"), challenge);
      return { status: 200, body: { access_token: accessToken, token_type: "Bearer", expires_in: 1800 } };
    }
    assert.equal(request.headers.authorization, "Bearer " + accessToken);
    return { status: 200, body: profile };
  });
  const flow = experiment.begin(), url = new URL(flow.url);
  challenge = url.searchParams.get("code_challenge")!;
  assert.equal(url.searchParams.get("scope"), "read:me");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.deepEqual(await experiment.complete(callback(flow), flow.flowCookie), { caonaUserId: config.ownerCaonaId });
  await assert.rejects(experiment.complete(callback(flow), flow.flowCookie));
  assert.deepEqual(calls, [config.tokenUrl, config.profileUrl]);
});

test("rejects mismatched state, expired flows and unverified or different owners", async () => {
  let time = 0, calls = 0;
  let responseProfile: unknown = profile;
  const experiment = caonaLoginExperiment(config, async request => {
    calls++;
    return request.url === config.tokenUrl
      ? { status: 200, body: { access_token: accessToken, token_type: "bearer", expires_in: 1800 } }
      : { status: 200, body: responseProfile };
  }, () => time);
  const first = experiment.begin();
  await assert.rejects(experiment.complete(callback(first).replace(/state=.*/, "state=wrong"), first.flowCookie));
  const expired = experiment.begin();
  time = 300_001;
  await assert.rejects(experiment.complete(callback(expired), expired.flowCookie));
  assert.equal(calls, 0);
  for (const data of [
    { ...profile.data, caona_user_id: "other-owner" },
    { ...profile.data, email: { verified: false } },
    { ...profile.data, account: { type: "individual", status: "suspended" } },
  ]) {
    responseProfile = { data };
    const flow = experiment.begin();
    await assert.rejects(experiment.complete(callback(flow), flow.flowCookie));
  }
});

test("rejects insecure endpoints and unexpected token scope", async () => {
  assert.throws(() => caonaLoginExperiment({ ...config, tokenUrl: "http://core.example.invalid/token" }, async () => ({ status: 500, body: {} })));
  const experiment = caonaLoginExperiment(config, async () => ({
    status: 200, body: { access_token: accessToken, token_type: "Bearer", expires_in: 1800, scope: "billing:write" },
  }));
  const flow = experiment.begin();
  await assert.rejects(experiment.complete(callback(flow), flow.flowCookie));
});
