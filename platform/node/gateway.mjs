import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const sessionLifetime = 30 * 60_000;
const digest = value => createHash("sha256").update(value).digest();

function matches(actual, expected) {
  return typeof actual === "string" && actual.length <= 512 &&
    timingSafeEqual(digest(actual), digest(expected));
}

function bearer(request) {
  const value = request.headers.authorization;
  return typeof value === "string" && value.startsWith("Bearer ") ? value.slice(7) : "";
}

function cookie(request, cookieName) {
  return (request.headers.cookie || "").split(";").map(part => part.trim())
    .find(part => part.startsWith(cookieName + "="))?.slice(cookieName.length + 1) || "";
}

export function createSyntheticGateway({ bootstrapToken, mcpToken, origin, userId, email,
  sessionPath = "/__poc/session", cookieName = "__Host-veo-poc-session" }) {
  if (typeof bootstrapToken !== "string" || bootstrapToken.length < 32 ||
      typeof mcpToken !== "string" || mcpToken.length < 32 || matches(bootstrapToken, mcpToken)) {
    throw new Error("Distinct synthetic tokens of at least 32 characters are required");
  }
  const sessions = new Map();
  const respond = (response, status, message) => {
    response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify({ error: message }));
  };
  return function gateway(request, response, next) {
    const expectedOrigin = origin();
    if (!expectedOrigin || request.headers.host !== new URL(expectedOrigin).host) {
      return respond(response, 400, "invalid_host");
    }
    const url = new URL(request.url || "/", expectedOrigin);
    if (url.origin !== expectedOrigin) return respond(response, 400, "invalid_origin");
    const suppliedOrigin = request.headers.origin;
    if ((suppliedOrigin && suppliedOrigin !== expectedOrigin) || request.headers["sec-fetch-site"] === "cross-site") {
      return respond(response, 403, "origin_rejected");
    }
    if (url.pathname === sessionPath) {
      if (request.method !== "POST" || !matches(bearer(request), bootstrapToken)) {
        return respond(response, 401, "unauthorized");
      }
      const now = Date.now();
      for (const [key, expiry] of sessions) if (expiry <= now) sessions.delete(key);
      if (sessions.size >= 128) return respond(response, 429, "session_limit");
      const session = randomBytes(32).toString("base64url");
      sessions.set(digest(session).toString("hex"), now + sessionLifetime);
      response.writeHead(204, {
        "set-cookie": cookieName + "=" + session + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1800",
        "cache-control": "no-store",
      });
      return response.end();
    }

    const isMcp = url.pathname === "/mcp" || url.pathname.startsWith("/mcp/");
    if (isMcp) {
      if (url.pathname !== "/mcp" || !matches(bearer(request), mcpToken)) {
        return respond(response, 401, "unauthorized");
      }
    } else if (!url.pathname.startsWith("/_next/static/") && url.pathname !== "/favicon.svg") {
      const expiry = sessions.get(digest(cookie(request, cookieName)).toString("hex"));
      if (!expiry || expiry <= Date.now()) return respond(response, 401, "unauthorized");
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method || "") && suppliedOrigin !== expectedOrigin) {
        return respond(response, 403, "origin_required");
      }
    } else {
      return next(request, response);
    }

    // The bridge owns these headers. Never accept an identity from the client.
    for (const name of Object.keys(request.headers)) {
      if (name.startsWith("oai-authenticated-user-") || name.startsWith("x-forwarded-") || name === "authorization") {
        delete request.headers[name];
      }
    }
    request.headers["oai-authenticated-user-id"] = userId;
    request.headers["oai-authenticated-user-email"] = email;
    request.headers["x-forwarded-proto"] = "https";
    request.headers["x-forwarded-host"] = new URL(expectedOrigin).host;
    return next(request, response);
  };
}
