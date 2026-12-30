import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import next from "next";
import { createSyntheticDatabase } from "../sqlite/synthetic-schema.mjs";
import { createSyntheticGateway } from "./gateway.mjs";

const runtimeKey = Symbol.for("vida-en-orden.node-poc.runtime");
const root = fileURLToPath(new URL("../../", import.meta.url));

/** Loopback-only experiment. The database is always new, synthetic and in memory. */
export async function startSyntheticServer({ key, cert, bootstrapToken, mcpToken, port = 0 }) {
  if (Reflect.has(globalThis, runtimeKey)) throw new Error("A synthetic runtime is already active");
  const { sqlite, database } = createSyntheticDatabase();
  const userId = "synthetic-owner";
  const email = "owner@example.invalid";
  const runtime = {
    DB: database,
    MCP_OWNER_USER_ID: userId,
    MCP_OWNER_EMAIL: email,
    VEO_INSTALLATION_ID: "veo_" + randomBytes(16).toString("hex"),
    MCP_PROPOSALS_ENABLED: "false",
    MCP_BUSINESS_WRITES_ENABLED: "false",
    MCP_PRODUCTION_EXECUTION_ENABLED: "false",
    MCP_APPROVAL_ORIGIN: "",
  };
  Reflect.set(globalThis, runtimeKey, runtime);
  process.env.VEO_NODE_POC = "1";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  let app;
  let server;
  try {
    let handler;
    let origin = "";
    const gateway = createSyntheticGateway({ bootstrapToken, mcpToken, userId, email, origin: () => origin });
    server = createServer({ key, cert }, (request, response) => {
      try {
        if (!handler) {
          response.writeHead(503, { "cache-control": "no-store" });
          return response.end();
        }
        gateway(request, response, (req, res) => {
          Promise.resolve(handler(req, res)).catch(() => {
            if (!res.headersSent) res.writeHead(500, { "cache-control": "no-store" });
            res.end();
          });
        });
      } catch {
        if (!response.headersSent) response.writeHead(400, { "cache-control": "no-store" });
        response.end();
      }
    });
    await new Promise((accept, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", accept);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Unexpected listener address");
    // Next normalizes loopback IP addresses to localhost in Request.url.
    origin = "https://localhost:" + address.port;
    runtime.MCP_APPROVAL_ORIGIN = origin;
    app = next({ dev: false, dir: root, hostname: "localhost", port: address.port });
    await app.prepare();
    handler = app.getRequestHandler();
    return {
      origin,
      async close() {
        await new Promise((accept, reject) => server.close(error => error ? reject(error) : accept()));
        await app.close();
        sqlite.close();
        Reflect.deleteProperty(globalThis, runtimeKey);
      },
    };
  } catch (error) {
    if (server?.listening) await new Promise(accept => server.close(accept));
    if (app) await app.close().catch(() => {});
    sqlite.close();
    Reflect.deleteProperty(globalThis, runtimeKey);
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.VEO_SYNTHETIC_POC !== "1") throw new Error("Explicit synthetic PoC opt-in required");
  const key = readFileSync(process.env.VEO_POC_KEY_FILE || "");
  const cert = readFileSync(process.env.VEO_POC_CERT_FILE || "");
  const server = await startSyntheticServer({
    key, cert,
    bootstrapToken: process.env.VEO_POC_BOOTSTRAP_TOKEN,
    mcpToken: process.env.VEO_POC_MCP_TOKEN,
    port: Number(process.env.VEO_POC_PORT || 3443),
  });
  console.log("Synthetic loopback PoC listening at " + server.origin);
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => { await server.close(); process.exit(0); });
  }
}
