import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCaonaClient, createWebIdentity } from "../platform/identity/web-identity.mjs";
import { createIdentityGateway } from "../platform/identity/identity-gateway.mjs";
import { createMcpAuthorization } from "../platform/identity/mcp-authorization.mjs";
import { createSyntheticCaona } from "../platform/identity/synthetic-caona.mjs";

const random = () => randomBytes(32).toString("base64url");
const challenge = value => createHash("sha256").update(value).digest("base64url");

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "veo-identity-"));
  const key = join(dir, "key.pem"), cert = join(dir, "cert.pem"), conf = join(dir, "openssl.cnf");
  const gitOpenSsl = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  writeFileSync(conf, "[req]\ndistinguished_name=dn\n[dn]\n");
  execFileSync(process.env.OPENSSL_BIN || (existsSync(gitOpenSsl) ? gitOpenSsl : "openssl"), [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", key, "-out", cert,
    "-config", conf, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost",
  ], { stdio: "ignore" });
  const credential = random();
  let gateway;
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    Promise.resolve(gateway(req, res, () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ user: req.headers["oai-authenticated-user-id"] }));
    })).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = "https://localhost:" + server.address().port, ca = readFileSync(cert);
  const synthetic = createSyntheticCaona(origin, credential);
  let oauth;
  const web = createWebIdentity({ caona: createCaonaClient(synthetic.config, synthetic.transport),
    links: [{ caonaId: synthetic.subject, userId: "owner", email: "owner@example.test", tenantId: "home", role: "owner" }],
    onRevoke: id => oauth.revokeSession(id) });
  oauth = createMcpAuthorization({ origin, web, ownerId: "owner" });
  gateway = createIdentityGateway({ origin, web, oauth, ownerId: "owner", ownerEmail: "owner@example.test",
    authorizeWeb: session => session.role === "owner" && session.userId === "owner", syntheticCaona: synthetic });
  const jar = new Map();
  async function call(path, { method = "GET", form, headers = {}, cookies = true } = {}) {
    const url = new URL(path, origin);
    assert.equal(url.origin, origin);
    const body = form && new URLSearchParams(form).toString();
    const matching = [...jar.values()].filter(item => url.pathname.startsWith(item.path)).map(item => item.value);
    return new Promise((resolve, reject) => {
      const req = request(url, { method, ca, agent: false,
        lookup: (_host, options, callback) => options.all ? callback(null, [{ address: "127.0.0.1", family: 4 }]) : callback(null, "127.0.0.1", 4),
        headers: { ...(cookies && matching.length ? { cookie: matching.join("; ") } : {}),
          ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(body) } : {}), ...headers } },
      res => {
        for (const raw of res.headers["set-cookie"] || []) {
          const [value, ...attrs] = raw.split(";").map(x => x.trim());
          const name = value.split("=")[0], path = attrs.find(x => /^path=/i.test(x))?.slice(5) || "/";
          const key = name + ":" + path;
          if (attrs.some(x => /^max-age=0$/i.test(x)) || value.endsWith("=")) jar.delete(key);
          else jar.set(key, { value, path });
        }
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
      });
      req.on("error", reject); req.end(body || undefined);
    });
  }
  async function follow(path, stop) {
    let result;
    for (let i = 0; i < 16; i++) {
      if (stop(new URL(path, origin))) return { path };
      result = await call(path);
      if (![302, 303].includes(result.status)) return { path, ...result };
      path = result.headers.location;
    }
    throw new Error("Too many redirects");
  }
  async function login() {
    const start = await call("/identity/login");
    assert.equal(start.status, 303);
    const loginPage = start.headers.location;
    assert.equal((await call(loginPage)).status, 200);
    const approved = await call(loginPage, { method: "POST", form: { credential }, headers: { origin } });
    assert.equal(approved.status, 303);
    const callback = await call(approved.headers.location);
    assert.equal(callback.status, 303);
    assert.equal((await call(approved.headers.location)).status, 401);
  }
  async function authorize(verifier) {
    const url = new URL("/oauth/authorize", origin);
    url.search = new URLSearchParams({ response_type: "code", client_id: oauth.clientId, redirect_uri: oauth.redirectUri,
      scope: "mcp:read", resource: oauth.resource, code_challenge: challenge(verifier), code_challenge_method: "S256", state: random() });
    const page = await follow(url.href, u => u.origin !== origin);
    assert.equal(page.status, 200, "consent page at " + new URL(page.path, origin).pathname + ": " + (page.body || "").slice(0, 160));
    const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)?.[1];
    assert.ok(csrf);
    const bad = await call(page.path, { method: "POST", form: { csrf: "forged", decision: "allow" }, headers: { origin } });
    assert.equal(bad.status, 403);
    const result = await call(page.path, { method: "POST", form: { csrf, decision: "allow" }, headers: { origin } });
    assert.equal(result.status, 303);
    const end = await follow(result.headers.location, u => u.origin !== origin);
    const callback = new URL(end.path, origin);
    assert.equal(callback.origin, new URL(oauth.redirectUri).origin, "OAuth response: " + callback.pathname + " status " + end.status +
      " body " + (end.body || "").slice(0, 140) + " " + callback.searchParams.get("error"));
    assert.equal(callback.searchParams.get("iss"), origin);
    assert.ok(callback.searchParams.get("code"), "authorization code missing: " + callback.searchParams.get("error"));
    return callback.searchParams.get("code");
  }
  const exchange = (code, verifier) => call("/oauth/token", { method: "POST", cookies: false,
    form: { grant_type: "authorization_code", client_id: oauth.clientId, redirect_uri: oauth.redirectUri,
      resource: oauth.resource, code, code_verifier: verifier } });
  return { origin, call, login, authorize, exchange, oauth,
    async close() { await new Promise(resolve => server.close(resolve)); rmSync(dir, { recursive: true, force: true }); } };
}

test("synthetic OAuth flow binds owner, resource, PKCE, consent and revocation", { timeout: 120000 }, async () => {
  const f = await fixture();
  try {
    const metadata = await f.call("/.well-known/oauth-protected-resource/mcp");
    assert.equal(JSON.parse(metadata.body).resource, f.origin + "/mcp");
    const discovery = JSON.parse((await f.call("/.well-known/oauth-authorization-server")).body);
    assert.equal(discovery.issuer, f.origin);
    assert.equal(discovery.code_challenge_methods_supported.includes("S256"), true);
    assert.deepEqual(discovery.scopes_supported, ["mcp:read"]);
    assert.deepEqual(discovery.token_endpoint_auth_methods_supported, ["none"]);
    const denied = await f.call("/mcp", { headers: { "oai-authenticated-user-id": "owner" } });
    assert.equal(denied.status, 401);
    assert.match(denied.headers["www-authenticate"], /resource_metadata=/);
    await f.login();
    const session = JSON.parse((await f.call("/identity/session")).body);
    assert.equal(session.userId, "owner");
    const invalid = new URL("/oauth/authorize", f.origin);
    invalid.search = new URLSearchParams({ response_type: "code", client_id: f.oauth.clientId,
      redirect_uri: f.oauth.redirectUri, scope: "mcp:write", resource: f.oauth.resource,
      code_challenge: challenge(random()), code_challenge_method: "S256", state: random() });
    assert.equal((await f.call(invalid)).status, 400);
    invalid.searchParams.set("scope", "mcp:read");
    invalid.searchParams.set("resource", "https://other.example.test/mcp");
    assert.equal((await f.call(invalid)).status, 400);
    assert.equal((await f.call("/api/state", { method: "POST", headers: { origin: "https://evil.example.test" } })).status, 403);
    const forwarded = await f.call("/api/state", { headers: { "oai-authenticated-user-id": "forged", "x-forwarded-host": "evil.example.test" } });
    assert.equal(JSON.parse(forwarded.body).user, "owner");
    const verifier = random(), code = await f.authorize(verifier);
    const grant = await f.exchange(code, verifier);
    assert.equal(grant.status, 200, "token exchange: " + JSON.parse(grant.body).error);
    const token = JSON.parse(grant.body).access_token;
    assert.ok(token);
    assert.equal((await f.call("/mcp", { method: "POST", cookies: false, headers: { authorization: "Bearer " + token } })).status, 200);
    assert.equal((await f.exchange(code, verifier)).status, 400);
    assert.equal((await f.call("/mcp", { method: "POST", cookies: false, headers: { authorization: "Bearer " + token } })).status, 401);
    const secondVerifier = random(), secondCode = await f.authorize(secondVerifier);
    const secondGrant = JSON.parse((await f.exchange(secondCode, secondVerifier)).body);
    const revokedToken = secondGrant.access_token;
    assert.ok(revokedToken);
    assert.equal((await f.call("/oauth/revoke", { method: "POST", cookies: false,
      form: { client_id: f.oauth.clientId, token: revokedToken } })).status, 200);
    assert.equal((await f.call("/mcp", { method: "POST", cookies: false, headers: { authorization: "Bearer " + revokedToken } })).status, 401);
    const thirdVerifier = random(), thirdCode = await f.authorize(thirdVerifier);
    const activeToken = JSON.parse((await f.exchange(thirdCode, thirdVerifier)).body).access_token;
    assert.ok(activeToken);
    const wrong = await f.authorize(random());
    assert.equal((await f.exchange(wrong, random())).status, 400);
    assert.equal((await f.call("/identity/logout", { method: "POST", form: { csrf: "forged" }, headers: { origin: f.origin } })).status, 403);
    assert.equal((await f.call("/identity/logout", { method: "POST", form: { csrf: session.csrf }, headers: { origin: f.origin } })).status, 303);
    assert.equal((await f.call("/mcp", { method: "POST", cookies: false, headers: { authorization: "Bearer " + activeToken } })).status, 401);
    assert.equal((await f.call("/identity/session")).status, 401);
  } finally { await f.close(); }
});
