import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import * as oauth from "oauth4webapi";

const random = () => randomBytes(32).toString("base64url");
const hash = value => createHash("sha256").update(value).digest("hex");
const equal = (a, b) => typeof a === "string" && typeof b === "string" &&
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
const record = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};

function secureEndpoint(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error("Invalid identity endpoint");
  return url;
}

/** Confidential OAuth client for the Core Passport contract. No OIDC discovery is assumed. */
export function createCaonaClient(config, transport = fetch) {
  const authorize = secureEndpoint(config.authorizeUrl), token = secureEndpoint(config.tokenUrl);
  const profile = secureEndpoint(config.profileUrl), redirect = secureEndpoint(config.redirectUrl);
  const revoke = secureEndpoint(config.revokeUrl || new URL("/oauth/revoke", authorize.origin).href);
  if (authorize.origin !== token.origin || token.origin !== profile.origin || profile.origin !== revoke.origin ||
      !config.clientId || !config.clientSecret) {
    throw new Error("Inconsistent Core identity configuration");
  }
  const server = { issuer: authorize.origin, authorization_endpoint: authorize.href, token_endpoint: token.href, revocation_endpoint: revoke.href };
  const client = { client_id: config.clientId };
  const options = { [oauth.customFetch]: (url, init) => transport(url, { ...init, redirect: "error", signal: AbortSignal.timeout(10000) }) };
  return {
    async begin() {
      const state = oauth.generateRandomState(), verifier = oauth.generateRandomCodeVerifier();
      const url = new URL(authorize);
      url.search = new URLSearchParams({ client_id: config.clientId, redirect_uri: redirect.href,
        response_type: "code", scope: "read:me", state, code_challenge_method: "S256",
        code_challenge: await oauth.calculatePKCECodeChallenge(verifier) });
      return { url: url.href, state, verifier };
    },
    async complete(callback, flow) {
      const url = new URL(callback);
      if (url.origin !== redirect.origin || url.pathname !== redirect.pathname || url.hash || url.username || url.password ||
          url.searchParams.getAll("code").length !== 1 || url.searchParams.getAll("state").length !== 1) throw new Error("Invalid callback");
      const params = oauth.validateAuthResponse(server, client, url, flow.state);
      const response = await oauth.authorizationCodeGrantRequest(server, client, oauth.ClientSecretPost(config.clientSecret),
        params, redirect.href, flow.verifier, options);
      const grant = await oauth.processAuthorizationCodeResponse(server, client, response);
      if (grant.scope !== undefined && grant.scope !== "read:me" || !Number.isFinite(grant.expires_in) || grant.expires_in <= 0) {
        throw new Error("Invalid Core grant");
      }
      try {
        const result = await oauth.protectedResourceRequest(grant.access_token, "GET", profile, undefined, undefined, options);
        if (!result.ok) throw new Error("Core profile unavailable");
        const data = record(record(await result.json()).data), account = record(data.account), email = record(data.email);
        if (typeof data.caona_user_id !== "string" || !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(data.caona_user_id) ||
            account.type !== "individual" || account.status !== "active" || email.verified !== true) throw new Error("Invalid Core identity");
        return data.caona_user_id;
      } finally {
        const revoked = await oauth.revocationRequest(server, client, oauth.ClientSecretPost(config.clientSecret), grant.access_token, options);
        await oauth.processRevocationResponse(revoked);
      }
    },
  };
}

/** Single-process synthetic sessions. Restart invalidates all sessions and pending flows. */
export function createWebIdentity({ caona, links, now = Date.now, onRevoke = () => {} }) {
  const flows = new Map(), sessions = new Map(), secret = randomBytes(32);
  const bySubject = new Map(links.map(link => [link.caonaId, Object.freeze({ ...link })]));
  if (bySubject.size !== links.length || new Set(links.map(link => link.userId)).size !== links.length ||
      links.some(link => !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(link.caonaId) || !link.userId || !link.email || !link.tenantId ||
      !["owner", "member"].includes(link.role))) throw new Error("Invalid identity links");
  const prune = map => { for (const [key, item] of map) if (item.expires <= now()) map.delete(key); };
  const csrf = token => createHmac("sha256", secret).update(token).digest("base64url");
  function session(token) {
    if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const entry = sessions.get(hash(token));
    if (!entry || entry.expires <= now()) { sessions.delete(hash(token)); return null; }
    const link = bySubject.get(entry.caonaId);
    return link ? { ...link, sessionId: hash(token), csrf: csrf(token), expires: entry.expires } : null;
  }
  return {
    async begin(returnTo = "/") {
      if (typeof returnTo !== "string" || !/^\/(?:$|oauth\/authorize(?:\?|$))/.test(returnTo) || returnTo.length > 4096) throw new Error("Invalid return path");
      prune(flows);
      if (flows.size >= 128) throw new Error("Too many login attempts");
      const flow = await caona.begin(), cookie = random();
      if (flows.size >= 128) throw new Error("Too many login attempts");
      flows.set(hash(cookie), { ...flow, returnTo, expires: now() + 300_000 });
      return { url: flow.url, cookie };
    },
    async complete(callback, cookie, previousToken) {
      if (typeof cookie !== "string" || cookie.length !== 43) throw new Error("Invalid login flow");
      const key = hash(cookie), flow = flows.get(key);
      flows.delete(key);
      if (!flow || flow.expires <= now()) throw new Error("Expired login flow");
      const caonaId = await caona.complete(callback, flow), link = bySubject.get(caonaId);
      if (!link || flow.expires <= now()) throw new Error("Identity is not linked or flow expired");
      prune(sessions);
      if (sessions.size >= 128) throw new Error("Too many sessions");
      if (previousToken) this.logout(previousToken);
      const token = random();
      sessions.set(hash(token), { caonaId, expires: now() + 30 * 60_000 });
      return { token, returnTo: flow.returnTo };
    },
    session,
    validCsrf(token, supplied) { return !!session(token) && equal(csrf(token), supplied); },
    activeSession(id) {
      const entry = sessions.get(id);
      return !!entry && entry.expires > now() && bySubject.has(entry.caonaId);
    },
    logout(token) {
      if (typeof token !== "string" || token.length !== 43) return;
      const id = hash(token);
      if (sessions.delete(id)) onRevoke(id);
    },
  };
}
