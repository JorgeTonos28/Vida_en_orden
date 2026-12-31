import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import next from "next";
import { createSqliteD1 } from "../sqlite/d1.ts";
import { openSyntheticStore, verifyMigrations, verifySyntheticMetadata } from "../sqlite/store.ts";
import { syntheticRuntimeConfig } from "./config.ts";
import { createSyntheticGateway } from "./gateway.mjs";
import { createCaonaClient, createWebIdentity } from "../identity/web-identity.mjs";
import { createIdentityGateway, createLocalAccessPolicy } from "../identity/identity-gateway.mjs";
import { createMcpAuthorization } from "../identity/mcp-authorization.mjs";
import { createSyntheticCaona } from "../identity/synthetic-caona.mjs";
import { HOUSEHOLD_SCOPE } from "../../lib/data-scopes.ts";

const runtimeKey = Symbol.for("vida-en-orden.node-poc.runtime");
const root = fileURLToPath(new URL("../../", import.meta.url));

/** Persistent, loopback-only synthetic runtime. Production identity is deliberately unavailable. */
export async function startPersistentRuntime(config) {
  if (Reflect.has(globalThis, runtimeKey)) throw new Error("A Node runtime is already active");
  const store = openSyntheticStore(config.directory);
  let app, server, handler, gateway, origin = "", stopping = false, closePromise;
  const sockets = new Set();
  try {
    verifyMigrations(store.sqlite);
    verifySyntheticMetadata(store.sqlite);
    const runtime = {
      DB: createSqliteD1(store.sqlite), VEO_INSTALLATION_ID: store.installationId,
      MCP_OWNER_USER_ID: "synthetic-owner", MCP_OWNER_EMAIL: "owner@example.test",
      MCP_PROPOSALS_ENABLED: "false", MCP_BUSINESS_WRITES_ENABLED: "false",
      MCP_PRODUCTION_EXECUTION_ENABLED: "false", MCP_APPROVAL_ORIGIN: "",
    };
    Reflect.set(globalThis, runtimeKey, runtime);
    process.env.VEO_NODE_BUILD = "1";
    process.env.NEXT_TELEMETRY_DISABLED = "1";
    server = createServer({ key: readFileSync(config.keyFile), cert: readFileSync(config.certFile), minVersion: "TLSv1.2" }, (req, res) => {
      const reply = (status, value) => {
        res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
        res.end(req.method === "HEAD" ? undefined : JSON.stringify(value));
      };
      try {
        if (!origin || req.headers.host !== new URL(origin).host) return reply(400, { error: "invalid_host" });
        const url = new URL(req.url || "/", origin);
        if (url.origin !== origin) return reply(400, { error: "invalid_origin" });
        if (url.pathname === "/health/live" || url.pathname === "/health/ready") {
          if (req.headers.origin && req.headers.origin !== origin || req.headers["sec-fetch-site"] === "cross-site") {
            return reply(403, { error: "origin_rejected" });
          }
          if (req.method !== "GET" && req.method !== "HEAD") return reply(405, { error: "method_not_allowed" });
          if (stopping || !handler) return reply(503, { status: "stopping" });
          if (url.pathname === "/health/ready") store.sqlite.prepare("SELECT 1").get();
          return reply(200, { status: "ok" });
        }
        if (stopping || !handler) return reply(503, { error: "unavailable" });
        Promise.resolve(gateway(req, res, (request, response) => {
          Promise.resolve(handler(request, response)).catch(() => {
            if (!response.headersSent) response.writeHead(500, { "cache-control": "no-store" });
            response.end();
          });
        })).catch(() => {
          if (!res.headersSent) reply(503, { error: "identity_unavailable" });
          else res.end();
        });
      } catch {
        if (!res.headersSent) reply(503, { error: "unavailable" });
        else res.end();
      }
    });
    server.headersTimeout = 15000;
    server.requestTimeout = 30000;
    server.keepAliveTimeout = 5000;
    server.maxConnections = 128;
    server.on("connection", socket => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); });
    await new Promise((accept, reject) => {
      server.once("error", reject);
      server.listen(config.port, "127.0.0.1", accept);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Unexpected listener address");
    origin = "https://localhost:" + address.port;
    runtime.MCP_APPROVAL_ORIGIN = origin;
    if (config.identityMode === "oauth") {
      runtime.MCP_CATALOG_PROPOSALS_DISABLED = "true";
      runtime.MCP_STREAMABLE_LEGACY_ENABLED = "true";
      const syntheticCaona = createSyntheticCaona(origin, config.bootstrapToken);
      let authorization;
      const web = createWebIdentity({
        caona: createCaonaClient(syntheticCaona.config, syntheticCaona.transport),
        links: [{ caonaId: syntheticCaona.subject, userId: runtime.MCP_OWNER_USER_ID, email: runtime.MCP_OWNER_EMAIL,
          tenantId: runtime.MCP_OWNER_USER_ID, role: "owner" }],
        onRevoke: id => authorization?.revokeSession(id),
      });
      authorization = createMcpAuthorization({ origin, web, ownerId: runtime.MCP_OWNER_USER_ID });
      const authorizeWeb = createLocalAccessPolicy(store.sqlite, { ownerId: runtime.MCP_OWNER_USER_ID,
        ownerEmail: runtime.MCP_OWNER_EMAIL, householdScope: HOUSEHOLD_SCOPE });
      gateway = createIdentityGateway({ origin, web, oauth: authorization, ownerId: runtime.MCP_OWNER_USER_ID,
        ownerEmail: runtime.MCP_OWNER_EMAIL, authorizeWeb, syntheticCaona });
    } else {
      gateway = createSyntheticGateway({
        bootstrapToken: config.bootstrapToken, mcpToken: config.mcpToken,
        origin: () => origin, userId: runtime.MCP_OWNER_USER_ID, email: runtime.MCP_OWNER_EMAIL,
        sessionPath: "/__synthetic/session", cookieName: "__Host-veo-synthetic-session",
      });
    }
    app = next({ dev: false, dir: root, hostname: "localhost", port: address.port });
    await app.prepare();
    handler = app.getRequestHandler();
    return {
      origin, port: address.port,
      close() {
        return closePromise ??= (async () => {
          stopping = true;
          let forced = false;
          const timer = setTimeout(() => { forced = true; for (const socket of sockets) socket.destroy(); }, 10000);
          timer.unref();
          try {
            await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));
            await app.close();
            return { forced };
          } finally {
            clearTimeout(timer);
            store.close();
            Reflect.deleteProperty(globalThis, runtimeKey);
          }
        })();
      },
    };
  } catch (error) {
    if (server?.listening) await new Promise(accept => server.close(accept));
    if (app) await app.close().catch(() => {});
    store.close();
    Reflect.deleteProperty(globalThis, runtimeKey);
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const runtime = await startPersistentRuntime(syntheticRuntimeConfig(process.env));
    let stopping = false;
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => {
      if (stopping) return;
      stopping = true;
      try { if ((await runtime.close()).forced) process.exitCode = 1; }
      catch { process.exitCode = 1; }
    });
    console.log(JSON.stringify({ event: "synthetic-ready", port: runtime.port }));
  } catch {
    console.error("Synthetic runtime startup failed");
    process.exitCode = 1;
  }
}
