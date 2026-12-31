import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";
import { initializeSyntheticStore, openSyntheticStore, verifyIntegrity } from "../platform/sqlite/store.ts";

function send(origin, path, cert, options = {}) {
  return new Promise((accept, reject) => {
    const body = options.form ? new URLSearchParams(options.form).toString() :
      options.body === undefined ? undefined : JSON.stringify(options.body);
    const req = request(new URL(path, origin), {
      method: options.method || "GET", ca: cert, agent: false,
      headers: { ...options.headers, ...(body ? { "content-type": options.form ? "application/x-www-form-urlencoded" : "application/json", "content-length": Buffer.byteLength(body) } : {}) },
      lookup: (_host, settings, callback) => settings.all
        ? callback(null, [{ address: "127.0.0.1", family: 4 }]) : callback(null, "127.0.0.1", 4),
    }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => accept({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.setTimeout(30000, () => req.destroy(Error("Synthetic request timed out")));
    req.on("error", reject);
    req.end(body);
  });
}

function cookies(response) { return (response.headers["set-cookie"] || []).map(value => value.split(";")[0]).join("; "); }
function namedCookie(response, name) {
  return (response.headers["set-cookie"] || []).find(value => value.startsWith(name + "="))?.split(";")[0] || "";
}

async function launch(environment) {
  const env = Object.fromEntries(["PATH", "SystemRoot", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]
    .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
  Object.assign(env, environment, { NEXT_TELEMETRY_DISABLED: "1" });
  const useSignal = process.platform !== "win32";
  const entry = useSignal ? new URL("../platform/node/runtime.mjs", import.meta.url) : new URL("./helpers/node-runtime-child.mjs", import.meta.url);
  const child = fork(entry, [], {
    execArgv: ["--experimental-strip-types"], env, stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  const lines = createInterface({ input: child.stdout });
  child.stderr.resume();
  const ready = await new Promise((accept, reject) => {
    if (useSignal) lines.on("line", line => {
      try {
        const event = JSON.parse(line);
        if (event.event === "synthetic-ready") accept("https://localhost:" + event.port);
      } catch { /* Next may write non-JSON startup messages. */ }
    });
    else child.once("message", message => message.type === "ready" ? accept(message.origin) : reject(Error("Synthetic runtime failed to start")));
    child.once("error", reject);
    child.once("exit", code => reject(Error("Synthetic runtime exited before ready: " + code)));
  });
  let closing;
  return { origin: ready, close() {
    return closing ??= new Promise((accept, reject) => {
      let result;
      const timeout = setTimeout(() => { child.kill(); reject(Error("Synthetic runtime did not stop")); }, 15000);
      child.on("message", message => { if (message.type === "closed") result = message; });
      child.once("exit", code => {
        clearTimeout(timeout);
        if (code === 0 && (useSignal || result)) accept({ forced: result?.forced || false });
        else reject(Error("Synthetic runtime failed to stop"));
      });
      if (useSignal) child.kill("SIGTERM");
      else child.send("shutdown");
    });
  } };
}

test("persistent Node UI and MCP enforce boundaries across restart", { timeout: 180000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "veo-runtime-test-"));
  const keyFile = join(root, "key.pem"), certFile = join(root, "cert.pem"), opensslConfig = join(root, "openssl.cnf");
  const gitOpenSsl = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  const openssl = process.env.OPENSSL_BIN || (existsSync(gitOpenSsl) ? gitOpenSsl : "openssl");
  let runtime;
  try {
    writeFileSync(opensslConfig, "[req]\ndistinguished_name=dn\n[dn]\n");
    execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", keyFile,
      "-out", certFile, "-config", opensslConfig, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
    const bootstrapToken = randomBytes(32).toString("hex"), mcpToken = randomBytes(32).toString("hex");
    const directory = join(root, "installation");
    const store = initializeSyntheticStore(directory);
    store.close();
    const config = { VEO_RUNTIME_MODE: "synthetic", VEO_DATA_DIR: directory, VEO_PORT: "0",
      VEO_TLS_KEY_FILE: keyFile, VEO_TLS_CERT_FILE: certFile, VEO_SYNTHETIC_BOOTSTRAP_TOKEN: bootstrapToken, VEO_SYNTHETIC_MCP_TOKEN: mcpToken };
    const { readFileSync } = await import("node:fs");
    const cert = readFileSync(certFile);
    runtime = await launch(config);
    const origin = runtime.origin;
    const call = (path, options) => send(origin, path, cert, options);
    assert.equal((await call("/health/live")).status, 200);
    assert.equal((await call("/health/ready", { method: "HEAD" })).status, 200);
    assert.equal((await call("/health/ready", { method: "POST" })).status, 405);
    assert.equal((await call("/health/ready", { headers: { origin: "https://other.example.test" } })).status, 403);
    assert.equal((await call("/api/state", { headers: { "oai-authenticated-user-id": "synthetic-owner" } })).status, 401);
    const login = await call("/__synthetic/session", { method: "POST", headers: { authorization: "Bearer " + bootstrapToken } });
    assert.equal(login.status, 204);
    const session = cookies(login);
    const privacy = await call("/api/privacy", { headers: { cookie: session } });
    assert.equal(privacy.status, 200, privacy.body);
    const privacyState = JSON.parse(privacy.body);
    const browserCookies = session + "; " + cookies(privacy);
    const headers = { cookie: browserCookies, origin, "x-veo-csrf": privacyState.csrfToken };
    const create = index => call("/api/action", { method: "POST", headers, body: { action: "createTask", title: "Synthetic runtime task " + index } });
    assert.equal((await call("/api/action", { method: "POST", headers: { ...headers, "x-veo-csrf": "invalid" }, body: { action: "createTask", title: "Rejected" } })).status, 403);
    const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "synthetic-test", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
    const rpc = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_tasks", arguments: { query: "Synthetic runtime task" }, _meta: meta } };
    const rpcHeaders = { authorization: "Bearer " + mcpToken, "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "search_tasks" };
    const search = () => call("/mcp", { method: "POST", headers: rpcHeaders, body: rpc });
    assert.equal((await call("/mcp", { method: "POST", headers: { ...rpcHeaders, authorization: "Bearer " + bootstrapToken }, body: rpc })).status, 401);
    const concurrent = await Promise.all([create(0), create(1), create(2), search(), search()]);
    for (const response of concurrent) assert.equal(response.status, 200, response.body);
    const found = await search();
    assert.equal(JSON.parse(found.body).error, undefined, found.body);
    assert.match(found.body, /Synthetic runtime task 0/);
    const closed = runtime;
    runtime = undefined;
    assert.deepEqual(await closed.close(), { forced: false });
    runtime = await launch(config);
    assert.equal((await send(runtime.origin, "/api/state", cert, { headers: { cookie: browserCookies } })).status, 401);
    const secondLogin = await send(runtime.origin, "/__synthetic/session", cert, { method: "POST", headers: { authorization: "Bearer " + bootstrapToken } });
    const state = await send(runtime.origin, "/api/state", cert, { headers: { cookie: cookies(secondLogin) } });
    assert.equal(state.status, 200, state.body);
    assert.match(state.body, /Synthetic runtime task 2/);
    const inspection = openSyntheticStore(directory);
    try { verifyIntegrity(inspection.sqlite); } finally { inspection.close(); }
    const previous = runtime;
    runtime = undefined;
    await previous.close();
    runtime = await launch({ ...config, VEO_SYNTHETIC_IDENTITY: "oauth" });
    const oauthOrigin = runtime.origin;
    const oauthLogin = await send(oauthOrigin, "/identity/login", cert);
    assert.equal(oauthLogin.status, 303);
    const flow = namedCookie(oauthLogin, "__Host-veo-login");
    const approved = await send(oauthOrigin, oauthLogin.headers.location, cert, { method: "POST",
      headers: { origin: oauthOrigin }, form: { credential: bootstrapToken } });
    assert.equal(approved.status, 303);
    const callback = await send(oauthOrigin, approved.headers.location, cert, { headers: { cookie: flow } });
    assert.equal(callback.status, 303);
    const authenticated = namedCookie(callback, "__Host-veo-session");
    assert.ok(authenticated);
    const persisted = await send(oauthOrigin, "/api/state", cert, { headers: { cookie: authenticated } });
    assert.equal(persisted.status, 200, persisted.body);
    assert.match(persisted.body, /Synthetic runtime task 2/);
    assert.equal((await send(oauthOrigin, "/mcp", cert, { method: "POST",
      headers: { authorization: "Bearer " + mcpToken }, body: rpc })).status, 401);
  } finally {
    try { if (runtime) await runtime.close(); } finally {
      if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith("veo-runtime-test-")) throw Error("Unexpected temporary path");
      rmSync(root, { recursive: true, force: true });
    }
  }
});
