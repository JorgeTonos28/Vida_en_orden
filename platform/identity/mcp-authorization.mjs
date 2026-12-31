import { generateKeyPairSync, randomBytes } from "node:crypto";
import { Provider } from "oidc-provider";

const random = () => randomBytes(32).toString("base64url");
const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Isolated, bounded adapter for synthetic tests. Restart invalidates every grant.
function memoryAdapter() {
  const entries = new Map();
  const prune = () => {
    const now = Date.now();
    for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key);
  };
  return class {
    constructor(model) { this.model = model; }
    key(id) { return this.model + ":" + id; }
    async upsert(id, payload, ttl) {
      prune();
      if (entries.size >= 4096 && !entries.has(this.key(id))) throw new Error("OAuth storage limit");
      entries.set(this.key(id), { model: this.model, payload: structuredClone(payload), expires: ttl ? Date.now() + ttl * 1000 : Infinity });
    }
    async find(id) {
      prune();
      const value = entries.get(this.key(id))?.payload;
      return value && structuredClone(value);
    }
    async findByUid(uid) { return this.findMatching("uid", uid); }
    async findByUserCode(code) { return this.findMatching("userCode", code); }
    async findMatching(field, value) {
      prune();
      for (const entry of entries.values()) if (entry.model === this.model && entry.payload[field] === value) return structuredClone(entry.payload);
    }
    async destroy(id) { entries.delete(this.key(id)); }
    async consume(id) {
      const entry = entries.get(this.key(id));
      if (!entry || entry.payload.consumed) throw new Error("OAuth code already consumed");
      entry.payload.consumed = Math.floor(Date.now() / 1000);
    }
    async revokeByGrantId(id) {
      for (const [key, entry] of entries) if (entry.model === this.model && entry.payload.grantId === id) entries.delete(key);
    }
  };
}

export function createMcpAuthorization({ origin, web, ownerId, clientId = "synthetic-chatgpt",
  redirectUri = "https://chatgpt.example.test/oauth/callback" }) {
  if (new URL(origin).origin !== origin || !origin.startsWith("https://") || !ownerId ||
      new URL(redirectUri).protocol !== "https:") throw new Error("Invalid synthetic OAuth configuration");
  const resource = origin + "/mcp", grants = new Map();
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...privateKey.export({ format: "jwk" }), kid: "synthetic", use: "sig", alg: "RS256" };
  const provider = new Provider(origin, {
    adapter: memoryAdapter(), jwks: { keys: [jwk] },
    routes: { authorization: "/oauth/authorize", token: "/oauth/token", revocation: "/oauth/revoke" },
    clients: [{ client_id: clientId, redirect_uris: [redirectUri], response_types: ["code"],
      grant_types: ["authorization_code"], token_endpoint_auth_method: "none" }],
    cookies: { keys: [random()], long: { secure: true, httpOnly: true, sameSite: "lax" },
      short: { secure: true, httpOnly: true, sameSite: "lax" } },
    pkce: { required: () => true }, responseTypes: ["code"], scopes: ["openid"], clientAuthMethods: ["none"],
    loadExistingGrant: async ctx => ctx.oidc.result?.consent?.grantId ?
      ctx.oidc.provider.Grant.find(ctx.oidc.result.consent.grantId) : undefined,
    findAccount: async (_ctx, accountId) => accountId === ownerId ? { accountId, claims: async () => ({ sub: accountId }) } : undefined,
    interactions: { url: (_ctx, interaction) => "/identity/interaction/" + interaction.uid },
    features: {
      devInteractions: { enabled: false }, userinfo: { enabled: false },
      revocation: { enabled: true, allowedPolicy: async (_ctx, client, token) => token.clientId === client.clientId },
      resourceIndicators: { enabled: true, getResourceServerInfo: async (_ctx, indicator) => {
        if (indicator !== resource) throw new Error("Unknown resource");
        return { audience: resource, scope: "mcp:read", accessTokenTTL: 900 };
      } },
    },
    ttl: { AuthorizationCode: 120, AccessToken: 900, Interaction: 300, Session: 1800, Grant: 1800 },
  });
  const callback = provider.callback();
  const fail = (res, status, error) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ error }));
  };
  return {
    resource, clientId, redirectUri,
    metadata() { return { resource, authorization_servers: [origin], scopes_supported: ["mcp:read"], bearer_methods_supported: ["header"] }; },
    async verify(token) {
      if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,256}$/.test(token)) return false;
      const access = await provider.AccessToken.find(token);
      const binding = access && grants.get(access.grantId);
      return !!(access && access.aud === resource && access.accountId === ownerId && access.clientId === clientId &&
        access.scopes.has("mcp:read") && binding && web.activeSession(binding));
    },
    revokeSession(sessionId) {
      for (const [grant, session] of grants) if (session === sessionId) {
        grants.delete(grant);
        Promise.all([provider.AccessToken.revokeByGrantId(grant), provider.AuthorizationCode.revokeByGrantId(grant),
          provider.Grant.find(grant).then(value => value?.destroy())]).catch(() => {});
      }
    },
    async handle(req, res, url, sessionToken, readForm) {
      if (url.pathname === "/.well-known/oauth-authorization-server") {
        if (req.method !== "GET") return fail(res, 405, "method_not_allowed");
        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
        return res.end(JSON.stringify({ issuer: origin, authorization_endpoint: origin + "/oauth/authorize",
          token_endpoint: origin + "/oauth/token", revocation_endpoint: origin + "/oauth/revoke",
          response_types_supported: ["code"], grant_types_supported: ["authorization_code"],
          token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"],
          code_challenge_methods_supported: ["S256"], scopes_supported: ["mcp:read"],
          authorization_response_iss_parameter_supported: true }));
      }
      if (url.pathname === "/.well-known/oauth-protected-resource" || url.pathname === "/.well-known/oauth-protected-resource/mcp") {
        if (req.method !== "GET") return fail(res, 405, "method_not_allowed");
        res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
        return res.end(JSON.stringify(this.metadata()));
      }
      if (url.pathname === "/oauth/authorize" && req.method === "GET") {
        const session = web.session(sessionToken);
        if (!session || session.role !== "owner" || session.userId !== ownerId) return fail(res, 403, "owner_required");
        if (url.searchParams.getAll("resource").length !== 1 || url.searchParams.get("resource") !== resource ||
            url.searchParams.get("scope") !== "mcp:read" || url.searchParams.get("code_challenge_method") !== "S256" ||
            url.searchParams.has("request") || url.searchParams.has("request_uri")) return fail(res, 400, "invalid_request");
        // Always bind a new grant to the current web session and ask for consent.
        url.searchParams.set("prompt", "consent");
        req.url = url.pathname + url.search;
        return callback(req, res);
      }
      if (url.pathname.startsWith("/identity/interaction/")) {
        const session = web.session(sessionToken);
        if (!session || session.role !== "owner" || session.userId !== ownerId) return fail(res, 403, "owner_required");
        const details = await provider.interactionDetails(req, res);
        if (details.prompt.name === "login" && req.method === "GET") {
          return provider.interactionFinished(req, res, { login: { accountId: ownerId } }, { mergeWithLastSubmission: false });
        }
        if (details.prompt.name !== "consent" || details.session?.accountId !== ownerId) return fail(res, 403, "invalid_interaction");
        if (req.method === "GET") {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
            "content-security-policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
            "referrer-policy": "no-referrer" });
          return res.end('<!doctype html><html lang="es"><title>Autorizar MCP</title><h1>Autorizar lectura MCP</h1>' +
            '<p>El cliente de prueba solicita acceso de lectura.</p><form method="post"><input type="hidden" name="csrf" value="' +
            escape(session.csrf) + '"><button name="decision" value="allow">Autorizar</button>' +
            '<button name="decision" value="deny">Denegar</button></form></html>');
        }
        if (req.method !== "POST" || req.headers.origin !== origin) return fail(res, 403, "origin_rejected");
        const form = await readForm(req);
        if (!web.validCsrf(sessionToken, form.get("csrf"))) return fail(res, 403, "csrf_rejected");
        if (form.get("decision") !== "allow") return provider.interactionFinished(req, res, { error: "access_denied" });
        for (const [id, binding] of grants) if (!web.activeSession(binding)) grants.delete(id);
        if (grants.size >= 256) return fail(res, 429, "grant_limit");
        const grant = new provider.Grant({ accountId: ownerId, clientId });
        grant.addResourceScope(resource, "mcp:read");
        const grantId = await grant.save();
        grants.set(grantId, session.sessionId);
        return provider.interactionFinished(req, res, { consent: { grantId } });
      }
      return callback(req, res);
    },
  };
}
