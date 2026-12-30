import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import test from "node:test";
import { startSyntheticServer } from "../platform/node/server.mjs";

function httpsRequest(origin, path, certificate, { method = "GET", headers = {}, body } = {}) {
  return new Promise((accept, reject) => {
    const req = request(new URL(path, origin), {
      method, headers, ca: certificate, agent: false,
      lookup: (_hostname, options, callback) => options.all
        ? callback(null, [{ address: "127.0.0.1", family: 4 }])
        : callback(null, "127.0.0.1", 4),
    }, res => {
      const chunks = [];
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => accept({
        status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

function cookiesFrom(response) {
  return (response.headers["set-cookie"] || []).map(value => value.split(";")[0]).join("; ");
}

function certificateFiles(directory) {
  const keyPath = join(directory, "key.pem");
  const certPath = join(directory, "cert.pem");
  const configPath = join(directory, "openssl.cnf");
  writeFileSync(configPath, "[req]\ndistinguished_name=dn\n[dn]\n");
  const gitOpenSsl = "C:\\Program Files\\Git\\usr\\bin\\openssl.exe";
  const openssl = process.env.OPENSSL_BIN || (existsSync(gitOpenSsl) ? gitOpenSsl : "openssl");
  execFileSync(openssl, [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-keyout", keyPath, "-out", certPath, "-config", configPath,
    "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost",
  ], { stdio: "ignore" });
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

test("Node HTTPS serves the existing UI, privacy and MCP against isolated SQLite", { timeout: 180_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "veo-node-poc-"));
  let server;
  try {
    const { key, cert } = certificateFiles(directory);
    const bootstrapToken = randomBytes(32).toString("hex");
    const mcpToken = randomBytes(32).toString("hex");
    server = await startSyntheticServer({ key, cert, bootstrapToken, mcpToken });
    const send = (path, options) => httpsRequest(server.origin, path, cert, options);

    const spoof = await send("/api/state", { headers: { "oai-authenticated-user-id": "synthetic-owner" } });
    assert.equal(spoof.status, 401);
    assert.equal((await send("/__poc/session", {
      method: "POST", headers: { authorization: "Bearer " + randomBytes(32).toString("hex") },
    })).status, 401);
    const login = await send("/__poc/session", {
      method: "POST", headers: { authorization: "Bearer " + bootstrapToken },
    });
    assert.equal(login.status, 204);
    assert.match(login.headers["set-cookie"][0], /HttpOnly; Secure; SameSite=Strict/);
    const session = cookiesFrom(login);
    assert.equal((await send("/", { headers: { cookie: session } })).status, 200);
    const privacy = await send("/api/privacy", { headers: { cookie: session } });
    assert.equal(privacy.status, 200, privacy.body);
    const privacyState = JSON.parse(privacy.body);
    assert.equal(privacyState.schemaReady, true);
    const browserCookies = session + "; " + cookiesFrom(privacy);
    const actionHeaders = {
      cookie: browserCookies, origin: server.origin, "content-type": "application/json",
      "x-veo-csrf": privacyState.csrfToken,
    };
    assert.equal((await send("/api/action", {
      method: "POST", headers: { ...actionHeaders, origin: "https://other.example.invalid" },
      body: { action: "createTask", title: "Synthetic portability task" },
    })).status, 403);
    const withoutCsrf = { ...actionHeaders };
    delete withoutCsrf["x-veo-csrf"];
    assert.equal((await send("/api/action", {
      method: "POST", headers: withoutCsrf,
      body: { action: "createTask", title: "Rejected synthetic task" },
    })).status, 403);
    const created = await send("/api/action", {
      method: "POST", headers: actionHeaders,
      body: { action: "createTask", title: "Synthetic portability task" },
    });
    assert.equal(created.status, 200, created.body);
    const state = await send("/api/state", { headers: { cookie: browserCookies } });
    assert.equal(state.status, 200, state.body);
    assert.match(state.body, /Synthetic portability task/);

    const meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "synthetic-test", version: "1" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const rpc = { jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "search_tasks", arguments: { query: "Synthetic portability task" }, _meta: meta } };
    const rpcHeaders = {
      "content-type": "application/json", "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/call", "Mcp-Name": "search_tasks",
    };
    assert.equal((await send("/mcp", { method: "POST", headers: { ...rpcHeaders, cookie: session }, body: rpc })).status, 401);
    const result = await send("/mcp", {
      method: "POST", headers: { ...rpcHeaders, authorization: "Bearer " + mcpToken }, body: rpc,
    });
    assert.equal(result.status, 200, result.body);
    const response = JSON.parse(result.body);
    assert.equal(response.error, undefined, result.body);
    assert.match(JSON.stringify(response.result), /Synthetic portability task/);
    const names = [];
    let cursor;
    for (let page = 0; page < 10; page++) {
      const listed = await send("/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "tools/list", authorization: "Bearer " + mcpToken },
        body: { jsonrpc: "2.0", id: page + 2, method: "tools/list", params: { _meta: meta, ...(cursor ? { cursor } : {}) } },
      });
      assert.equal(listed.status, 200, listed.body);
      const list = JSON.parse(listed.body).result;
      names.push(...list.tools.map(tool => tool.name));
      cursor = list.nextCursor;
      if (!cursor) break;
    }
    assert.equal(cursor, undefined);
    assert.ok(names.includes("search_tasks"));
    assert.ok(!names.includes("prepare_change_plan"));
    assert.equal((await send("/mcp", {
      method: "POST", headers: { ...rpcHeaders, "Mcp-Name": "get_task", authorization: "Bearer " + mcpToken },
      body: rpc,
    })).status, 400);
  } finally {
    try {
      if (server) await server.close();
    } finally {
      if (dirname(resolve(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith("veo-node-poc-")) {
        throw new Error("Unexpected temporary directory");
      }
      rmSync(directory, { recursive: true, force: true });
    }
  }
});
