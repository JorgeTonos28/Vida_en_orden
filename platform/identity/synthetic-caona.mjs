import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { identityRedirect, identityReply } from "./identity-gateway.mjs";

const random = () => randomBytes(32).toString("base64url");
const digest = value => createHash("sha256").update(value).digest();
const equal = (a, b) => typeof a === "string" && timingSafeEqual(digest(a), digest(b));

/** Local test double for Core. It accepts only the runtime's synthetic bootstrap credential. */
export function createSyntheticCaona(origin, bootstrapToken) {
  const base = origin + "/__synthetic/caona", clientId = "synthetic-veo", clientSecret = random();
  const redirect = origin + "/identity/callback", codes = new Map(), tokens = new Map();
  const subject = "0".repeat(25) + "1";
  const config = { authorizeUrl: base + "/authorize", tokenUrl: base + "/token", profileUrl: base + "/me",
    revokeUrl: base + "/revoke", redirectUrl: redirect, clientId, clientSecret };
  function valid(params) {
    return params.get("client_id") === clientId && params.get("redirect_uri") === redirect &&
      params.get("response_type") === "code" && params.get("scope") === "read:me" &&
      params.get("code_challenge_method") === "S256" && /^[A-Za-z0-9_-]{43}$/.test(params.get("code_challenge") || "") &&
      /^[A-Za-z0-9_-]{43}$/.test(params.get("state") || "") &&
      [...params.keys()].every(key => params.getAll(key).length === 1);
  }
  function prune() {
    const now = Date.now();
    for (const map of [codes, tokens]) for (const [key, value] of map) if (value.expires <= now) map.delete(key);
  }
  return {
    config,
    async handle(req, res, url, readForm) {
      if (!valid(url.searchParams)) return identityReply(res, 400, { error: "invalid_request" });
      if (req.method === "GET") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
          "content-security-policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end('<!doctype html><html lang="es"><title>Identidad sintética</title><h1>Identidad de prueba</h1>' +
          '<form method="post"><label>Credencial sintética <input type="password" name="credential" required></label>' +
          '<button>Entrar</button></form></html>');
      }
      if (req.method !== "POST" || req.headers.origin !== origin) return identityReply(res, 403, { error: "origin_rejected" });
      let form;
      try { form = await readForm(req); } catch { return identityReply(res, 400, { error: "invalid_form" }); }
      if (!equal(form.get("credential"), bootstrapToken)) return identityReply(res, 401, { error: "invalid_credentials" });
      prune();
      if (codes.size >= 128) return identityReply(res, 429, { error: "rate_limited" });
      const code = random();
      codes.set(code, { challenge: url.searchParams.get("code_challenge"), expires: Date.now() + 120_000 });
      const callback = new URL(redirect);
      callback.search = new URLSearchParams({ code, state: url.searchParams.get("state"), iss: origin });
      return identityRedirect(res, callback.href);
    },
    async transport(url, options) {
      prune();
      if (String(url) === config.tokenUrl && options.method === "POST") {
        const form = new URLSearchParams(options.body), code = form.get("code"), entry = codes.get(code);
        codes.delete(code);
        const challenge = createHash("sha256").update(form.get("code_verifier") || "").digest("base64url");
        if (!entry || entry.challenge !== challenge || form.get("grant_type") !== "authorization_code" ||
            form.get("client_id") !== clientId || !equal(form.get("client_secret"), clientSecret) || form.get("redirect_uri") !== redirect) {
          return Response.json({ error: "invalid_grant" }, { status: 400 });
        }
        if (tokens.size >= 128) return Response.json({ error: "temporarily_unavailable" }, { status: 503 });
        const token = random();
        tokens.set(token, { expires: Date.now() + 300_000 });
        return Response.json({ access_token: token, token_type: "Bearer", expires_in: 300, scope: "read:me" });
      }
      if (String(url) === config.profileUrl && options.method === "GET") {
        const bearer = new Headers(options.headers).get("authorization") || "";
        if (!tokens.has(bearer.slice(7))) return Response.json({ error: "invalid_token" }, { status: 401 });
        return Response.json({ data: { caona_user_id: subject, email: { verified: true }, account: { type: "individual", status: "active" } } });
      }
      if (String(url) === base + "/revoke" && options.method === "POST") {
        const form = new URLSearchParams(options.body);
        if (form.get("client_id") !== clientId || !equal(form.get("client_secret"), clientSecret)) {
          return Response.json({ error: "invalid_client" }, { status: 401 });
        }
        tokens.delete(form.get("token"));
        return new Response(null, { status: 200 });
      }
      throw new Error("Unexpected synthetic endpoint");
    },
    subject,
  };
}
