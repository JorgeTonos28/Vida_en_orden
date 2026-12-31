const sessionCookie = "__Host-veo-session", flowCookie = "__Host-veo-login";
const cookie = (name, value, age) => name + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + age;
const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function getCookie(req, name) {
  const values = (req.headers.cookie || "").split(";").map(x => x.trim()).filter(x => x.startsWith(name + "="));
  return values.length === 1 ? values[0].slice(name.length + 1) : "";
}

export async function readForm(req) {
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    throw new Error("Invalid form content type");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw new Error("Form too large");
    chunks.push(chunk);
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
  for (const key of form.keys()) if (form.getAll(key).length !== 1) throw new Error("Duplicate form field");
  return form;
}

export function identityReply(res, status, value, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", ...headers });
  res.end(JSON.stringify(value));
}
export function identityRedirect(res, location, cookies = []) {
  res.writeHead(303, { location, "cache-control": "no-store", ...(cookies.length ? { "set-cookie": cookies } : {}) });
  res.end();
}

/** Recheck local membership on every request, including after a session was issued. */
export function createLocalAccessPolicy(database, { ownerId, ownerEmail, householdScope }) {
  const membership = database.prepare("SELECT tenant_id, status FROM app_users WHERE user_id = ? AND email = ? LIMIT 1");
  return session => {
    if (!session) return false;
    if (session.role === "owner") return session.userId === ownerId && session.email === ownerEmail && session.tenantId === ownerId;
    if (session.role !== "member" || session.userId === ownerId || !session.tenantId || session.tenantId === householdScope) return false;
    const row = membership.get(session.userId, session.email);
    return !!row && row.status === "active" && row.tenant_id === session.tenantId;
  };
}

/** The only path to the Next handler. Client-supplied identity headers never cross it. */
export function createIdentityGateway({ origin, web, oauth, ownerId, ownerEmail, authorizeWeb, syntheticCaona }) {
  if (typeof authorizeWeb !== "function") throw new Error("A local access policy is required");
  const authPaths = new Set(["/oauth/authorize", "/oauth/token", "/oauth/revoke",
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]);
  const challenge = 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource", scope="mcp:read"';
  return async function gateway(req, res, next) {
    if (req.headers.host !== new URL(origin).host) return identityReply(res, 400, { error: "invalid_host" });
    const url = new URL(req.url || "/", origin);
    if (url.origin !== origin) return identityReply(res, 400, { error: "invalid_origin" });
    const token = getCookie(req, sessionCookie);
    const candidate = web.session(token);
    const session = candidate && authorizeWeb(candidate) ? candidate : null;
    if (url.pathname === "/identity/login" && req.method === "GET") {
      try {
        const flow = await web.begin(url.searchParams.get("returnTo") || "/");
        return identityRedirect(res, flow.url, [cookie(flowCookie, flow.cookie, 300)]);
      } catch { return identityReply(res, 400, { error: "invalid_login" }); }
    }
    if (url.pathname === "/identity/callback" && req.method === "GET") {
      try {
        const result = await web.complete(url.href, getCookie(req, flowCookie), token);
        return identityRedirect(res, result.returnTo, [cookie(flowCookie, "", 0), cookie(sessionCookie, result.token, 1800)]);
      } catch { return identityReply(res, 401, { error: "login_failed" }, { "set-cookie": cookie(flowCookie, "", 0) }); }
    }
    if (url.pathname === "/identity/signed-out" && req.method === "GET") return identityReply(res, 200, { signedOut: true });
    if (url.pathname === "/identity/session" && req.method === "GET") {
      if (!session || req.headers.origin && req.headers.origin !== origin || req.headers["sec-fetch-site"] === "cross-site") {
        return identityReply(res, 401, { error: "unauthorized" });
      }
      return identityReply(res, 200, { userId: session.userId, role: session.role, csrf: session.csrf, expires: session.expires });
    }
    if (url.pathname === "/identity/logout") {
      if (!session) return identityReply(res, 401, { error: "unauthorized" });
      if (req.method === "GET") {
        if (req.headers.origin && req.headers.origin !== origin || req.headers["sec-fetch-site"] === "cross-site") return identityReply(res, 403, { error: "origin_rejected" });
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
          "content-security-policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
        return res.end('<!doctype html><html lang="es"><title>Cerrar sesión</title><form method="post"><input type="hidden" name="csrf" value="' +
          escape(session.csrf) + '"><button>Cerrar sesión</button></form></html>');
      }
      if (req.method !== "POST" || req.headers.origin !== origin) return identityReply(res, 403, { error: "origin_rejected" });
      let form;
      try { form = await readForm(req); } catch { return identityReply(res, 400, { error: "invalid_form" }); }
      if (!web.validCsrf(token, form.get("csrf"))) return identityReply(res, 403, { error: "csrf_rejected" });
      web.logout(token);
      return identityRedirect(res, "/identity/signed-out", [cookie(sessionCookie, "", 0)]);
    }
    if (syntheticCaona && url.pathname === "/__synthetic/caona/authorize") return syntheticCaona.handle(req, res, url, readForm);
    if (authPaths.has(url.pathname) || /^\/oauth\/authorize\/[A-Za-z0-9_-]+$/.test(url.pathname) || url.pathname.startsWith("/identity/interaction/")) {
      if (url.pathname.startsWith("/oauth/authorize/") && !session) return identityReply(res, 403, { error: "owner_required" });
      if (url.pathname === "/oauth/authorize" && req.method === "GET" && !session) {
        return identityRedirect(res, "/identity/login?returnTo=" + encodeURIComponent(url.pathname + url.search));
      }
      return oauth.handle(req, res, url, token, readForm);
    }
    const isMcp = url.pathname === "/mcp";
    if (isMcp) {
      if (req.headers.origin && req.headers.origin !== origin) return identityReply(res, 403, { error: "origin_rejected" });
      const bearer = /^Bearer ([A-Za-z0-9_-]{20,256})$/.exec(req.headers.authorization || "")?.[1];
      if (!await oauth.verify(bearer)) return identityReply(res, 401, { error: "invalid_token" }, { "www-authenticate": challenge });
    } else if (!url.pathname.startsWith("/_next/static/") && url.pathname !== "/favicon.svg") {
      if (req.headers.origin && req.headers.origin !== origin || req.headers["sec-fetch-site"] === "cross-site") {
        return identityReply(res, 403, { error: "origin_rejected" });
      }
      if (!session && url.pathname === "/" && req.method === "GET") return identityRedirect(res, "/identity/login");
      if (!session) return identityReply(res, 401, { error: "unauthorized" });
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin !== origin) {
        return identityReply(res, 403, { error: "origin_required" });
      }
    } else return next(req, res);
    const identity = isMcp ? { userId: ownerId, email: ownerEmail } : session;
    for (const name of Object.keys(req.headers)) {
      if (name.startsWith("oai-authenticated-user-") || name.startsWith("x-forwarded-") || name === "authorization") delete req.headers[name];
    }
    if (isMcp) delete req.headers.cookie;
    req.headers["oai-authenticated-user-id"] = identity.userId;
    req.headers["oai-authenticated-user-email"] = identity.email;
    req.headers["x-forwarded-proto"] = "https";
    req.headers["x-forwarded-host"] = new URL(origin).host;
    return next(req, res);
  };
}
