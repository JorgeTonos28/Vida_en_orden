import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

type Configuration = {
  authorizeUrl: string; tokenUrl: string; profileUrl: string; redirectUrl: string;
  clientId: string; clientSecret: string; ownerCaonaId: string;
};
type Exchange = (request: {
  url: string; method: "GET" | "POST"; headers: Record<string, string>;
  body?: string; redirect: "error";
}) => Promise<{ status: number; body: unknown }>;
type Flow = { state: string; verifier: string; expires: number };

const random = () => randomBytes(32).toString("base64url");
const hash = (value: string) => createHash("sha256").update(value).digest("base64url");
const equal = (a: string, b: string) => timingSafeEqual(
  createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest(),
);
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
function secureUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid experiment URL");
  }
  return url;
}

/**
 * Unwired, in-memory contract experiment for the documented confidential-client
 * flow. The caller supplies a mock transport. This is not an MCP OAuth server.
 */
export function caonaLoginExperiment(config: Configuration, exchange: Exchange, now = Date.now) {
  const authorize = secureUrl(config.authorizeUrl);
  const token = secureUrl(config.tokenUrl);
  const profile = secureUrl(config.profileUrl);
  const redirect = secureUrl(config.redirectUrl);
  if (authorize.origin !== token.origin || authorize.origin !== profile.origin ||
      !config.clientId || !config.clientSecret || !config.ownerCaonaId) {
    throw new Error("Incomplete or inconsistent experiment configuration");
  }
  const flows = new Map<string, Flow>();
  return {
    begin() {
      const time = now();
      for (const [key, flow] of flows) if (flow.expires <= time) flows.delete(key);
      if (flows.size >= 128) throw new Error("Too many pending flows");
      const cookie = random(), state = random(), verifier = random();
      flows.set(hash(cookie), { state, verifier, expires: time + 300_000 });
      const url = new URL(authorize);
      url.search = new URLSearchParams({
        client_id: config.clientId, redirect_uri: redirect.href, scope: "read:me",
        response_type: "code", code_challenge_method: "S256",
        code_challenge: hash(verifier), state,
      }).toString();
      // A real web adapter must put this value in a Secure, HttpOnly, SameSite cookie.
      return { url: url.href, flowCookie: cookie };
    },
    async complete(callbackUrl: string, flowCookie: string) {
      const key = hash(flowCookie);
      const flow = flows.get(key);
      flows.delete(key);
      const callback = new URL(callbackUrl);
      if (!flow || flow.expires <= now() || callback.username || callback.password || callback.origin !== redirect.origin ||
          callback.pathname !== redirect.pathname || callback.hash ||
          callback.searchParams.has("error") ||
          callback.searchParams.getAll("state").length !== 1 ||
          callback.searchParams.getAll("code").length !== 1 ||
          callback.searchParams.getAll("iss").length > 1 ||
          (callback.searchParams.has("iss") && callback.searchParams.get("iss") !== authorize.origin) ||
          !equal(callback.searchParams.get("state") || "", flow.state)) {
        throw new Error("Invalid or expired authorization response");
      }
      const code = callback.searchParams.get("code");
      if (!code || code.length > 4096) throw new Error("Invalid authorization code");
      const result = await exchange({
        url: token.href, method: "POST", redirect: "error",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code", client_id: config.clientId, client_secret: config.clientSecret,
          redirect_uri: redirect.href, code, code_verifier: flow.verifier,
        }).toString(),
      });
      const grant = record(result.body);
      if (result.status !== 200 || typeof grant.access_token !== "string" ||
          !grant.access_token || grant.access_token.length > 16384 ||
          String(grant.token_type).toLowerCase() !== "bearer" ||
          typeof grant.expires_in !== "number" || !Number.isFinite(grant.expires_in) || grant.expires_in <= 0 ||
          (grant.scope !== undefined && grant.scope !== "read:me")) {
        throw new Error("Invalid token response");
      }
      const response = await exchange({
        url: profile.href, method: "GET", redirect: "error",
        headers: { authorization: "Bearer " + grant.access_token, accept: "application/json" },
      });
      const data = record(record(response.body).data);
      const account = record(data.account), email = record(data.email);
      if (response.status !== 200 || data.caona_user_id !== config.ownerCaonaId ||
          account.type !== "individual" || account.status !== "active" || email.verified !== true) {
        throw new Error("Owner identity not authorized");
      }
      return { caonaUserId: config.ownerCaonaId };
    },
  };
}
