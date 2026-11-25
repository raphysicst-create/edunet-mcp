// Verify removable MCP diagnostics, byte-identical responses and allowlist privacy.
// Run: npm run build && node --test tests/diagnostic-log.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { EventEmitter } from "node:events";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "../dist/server.js";
import { loadAchievementConfig } from "../dist/achievement/config.js";
import { createRemoteHandler } from "../dist/remote-http.js";
import { createDiagnosticLog } from "../dist/diagnostic-log.js";

const HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18" };
const ENV_KEY = "EDUNET_MCP_DIAGNOSTIC_LOG";
const config = loadAchievementConfig({
  EDUNET_ACHIEVEMENT_SEARCH_ENABLED: "true", EDUNET_ACHIEVEMENT_PDF_READ_ENABLED: "true",
  EDUNET_ACHIEVEMENT_HWP_READ_ENABLED: "true", EDUNET_REFERENCE_SECRET: "r".repeat(64),
});
const search = async conditions => ({
  conditions, items: [{ id: "test", title: conditions.query, content: "CANARY-RESPONSE-only", contentTruncated: false, url: null, category: null }],
  pagination: { page: 1, pageSize: conditions.pageSize, returnedCount: 1, totalCount: 1, hasNextPage: false, nextPage: null, pageLimitReached: false },
  source: "EDUNET_SEARCH_API", originalRead: false, attachmentsRead: false, integrationStatus: "live_verified", warnings: [],
});
const makeServer = () => createServer(search, { achievement: { config } });
const initialize = { jsonrpc: "2.0", id: 1, method: "initialize", params: {
  protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "diagnostic-test", version: "1.2.3", title: "Test client" },
} };
const list = { jsonrpc: "2.0", id: 2, method: "tools/list" };
const call = query => ({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_edunet", arguments: { query } } });

async function endpoint(t, options = {}, factory = makeServer) {
  const handler = createRemoteHandler(factory, options);
  const pending = new Set();
  const server = createHttpServer((req, res) => {
    const exchange = handler(req, res).catch(error => { res.destroy(error); });
    pending.add(exchange);
    void exchange.finally(() => pending.delete(exchange));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const url = `http://127.0.0.1:${server.address().port}/api/mcp`;
  return async (body, { method = "POST", headers = {}, suffix = "" } = {}) => {
    const response = await fetch(url + suffix, {
      method, headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(5000),
      body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    await Promise.all([...pending]);
    return { status: response.status, headers: Object.fromEntries(response.headers), bytes };
  };
}

function stableHeaders(headers) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) => name !== "date"));
}

function observedRequest(headers = {}, options = {}) {
  const lines = [];
  const request = { method: "POST", url: "/api/mcp?token=CANARY-QUERY-unit", headers };
  const response = Object.assign(new EventEmitter(), { statusCode: 200 });
  const diagnostic = createDiagnosticLog(request, response, { enabled: true, sink: line => { lines.push(line); }, ...options });
  return { request, response, diagnostic, lines };
}

test("diagnostics preserve HTTP status, every body byte and stable headers", async t => {
  const enabledLines = [];
  const disabledLines = [];
  const enabled = await endpoint(t, { diagnostic: { enabled: true, sink: line => { enabledLines.push(line); } } });
  const disabled = await endpoint(t, { diagnostic: { enabled: false, sink: line => { disabledLines.push(line); } } });
  const cases = [
    ["initialize", initialize, {}, 200],
    ["notifications/initialized", { jsonrpc: "2.0", method: "notifications/initialized" }, {}, 202],
    ["tools/list", list, {}, 200],
    ["tools/call", call("science"), {}, 200],
    ["GET", undefined, { method: "GET" }, 405],
    ["Content-Type", list, { headers: { "Content-Type": "text/plain" } }, 415],
  ];
  for (const [name, body, extra, status] of cases) {
    await t.test(name, async () => {
      const on = await enabled(body, extra);
      const off = await disabled(body, extra);
      assert.equal(on.status, status);
      assert.equal(on.status, off.status);
      assert.deepEqual(on.bytes, off.bytes);
      assert.deepEqual(Object.keys(on.headers).sort(), Object.keys(off.headers).sort());
      assert.deepEqual(stableHeaders(on.headers), stableHeaders(off.headers));
    });
  }
  assert.equal(enabledLines.length, cases.length);
  assert.equal(disabledLines.length, 0);
  assert.deepEqual(enabledLines.map(line => JSON.parse(line).status), cases.map(item => item[3]));
  assert.equal(JSON.parse(enabledLines[1]).hasId, false);
});

test("only allowlisted identifiers survive credentials, arguments, query and response canaries", async t => {
  const lines = [];
  const post = await endpoint(t, { diagnostic: { enabled: true, sink: line => { lines.push(line); } } });
  const body = call("CANARY-ARG-search");
  body.id = "CANARY-ID-value";
  body.params.private = "CANARY-PARAM-value";
  const response = await post(body, { suffix: "?token=CANARY-QUERY-value", headers: {
    Authorization: "Bearer CANARY-AUTH-value", Cookie: "sid=CANARY-COOKIE-value",
    "mcp-session-id": "CANARY-SESSION-value", "x-private": "CANARY-HEADER-value",
    "x-vercel-forwarded-for": "198.51.100.23, 203.0.113.9", "User-Agent": "Go-http-client/2.0",
  } });
  assert.equal(response.status, 200);
  assert.match(response.bytes.toString(), /CANARY-ARG-search/);
  assert.match(response.bytes.toString(), /CANARY-RESPONSE-only/);
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines.join(""), /CANARY/);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.hasAuthorization, true);
  assert.equal(entry.hasCookie, true);
  assert.equal(entry.hasMcpSessionId, true);
  assert.equal(entry.toolName, "search_edunet");
  assert.equal(entry.method, "tools/call");
  assert.equal(entry.hasId, true);
  assert.equal(entry.path, "/api/mcp");
  assert.equal(entry.xVercelForwardedFor, "198.51.100.23, 203.0.113.9");
  assert.equal(entry.userAgent, "Go-http-client/2.0");
  assert.equal(entry.mcpProtocolVersionHeader, "2025-06-18");
});

test("initialize and 2026 metadata expose only client name, version and title", async t => {
  const lines = [];
  const post = await endpoint(t, { diagnostic: { enabled: true, sink: line => { lines.push(line); } } });
  const body = structuredClone(initialize);
  body.params.clientInfo.private = "CANARY-CLIENT-extra";
  assert.equal((await post(body)).status, 200);
  const metaResponse = await post({ ...list, params: { _meta: {
    "io.modelcontextprotocol/clientInfo": { name: "meta-client", version: "2.0", title: "Meta title", private: "CANARY-META-extra" },
    "io.modelcontextprotocol/clientCapabilities": {},
    "io.modelcontextprotocol/protocolVersion": "2026-07-28", private: "CANARY-META-private",
  } } }, { headers: { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" } });
  assert.equal(metaResponse.status, 200, metaResponse.bytes.toString());
  const [init, meta] = lines.map(line => JSON.parse(line));
  assert.deepEqual(init.clientInfo, initialize.params.clientInfo);
  assert.equal(init.protocolVersion, "2025-06-18");
  assert.deepEqual(meta.metaClientInfo, { name: "meta-client", version: "2.0", title: "Meta title" });
  assert.equal(meta.metaProtocolVersion, "2026-07-28");
  assert.equal(init.hasAuthorization, false);
  assert.equal(init.hasCookie, false);
  assert.equal(init.hasMcpSessionId, false);
  assert.doesNotMatch(lines.join(""), /CANARY/);
});

test("early 403, 413, 400 and 500 responses each produce one diagnostic", async t => {
  const lines = [];
  const diagnostic = { enabled: true, sink: line => { lines.push(line); } };
  const post = await endpoint(t, { maxBodyBytes: 128, diagnostic });
  const failed = await endpoint(t, { diagnostic }, () => { throw new Error("CANARY-ERROR-private"); });
  const responses = [
    await post(list, { headers: { Origin: "https://untrusted.example" } }),
    await post({ padding: "x".repeat(256) }),
    await post('{"private":"CANARY-BODY-malformed"'),
    await failed(list),
  ];
  assert.deepEqual(responses.map(response => response.status), [403, 413, 400, 500]);
  assert.equal(lines.length, responses.length);
  assert.deepEqual(lines.map(line => JSON.parse(line).status), [403, 413, 400, 500]);
  assert.equal(JSON.parse(lines[0]).origin, "https://untrusted.example");
  assert.ok(lines.slice(0, 3).every(line => !Object.hasOwn(JSON.parse(line), "method")));
  assert.doesNotMatch(lines.join(""), /CANARY/);
});

test("environment defaults to enabled and is re-evaluated for each request", async t => {
  const original = process.env[ENV_KEY];
  t.after(() => { if (original === undefined) delete process.env[ENV_KEY]; else process.env[ENV_KEY] = original; });
  const lines = [];
  const post = await endpoint(t, { diagnostic: { sink: line => { lines.push(line); } } });
  for (const value of ["0", "false", "FALSE", "off", "OfF"]) {
    process.env[ENV_KEY] = value;
    assert.equal((await post(list)).status, 200);
    assert.equal(lines.length, 0);
  }
  delete process.env[ENV_KEY];
  assert.equal((await post(list)).status, 200);
  assert.equal(lines.length, 1);
  process.env[ENV_KEY] = "1";
  assert.equal((await post(list)).status, 200);
  assert.equal(lines.length, 2);
  process.env[ENV_KEY] = "off";
  assert.equal((await post(list)).status, 200);
  assert.equal(lines.length, 2);
});

test("throwing or rejecting diagnostic sinks leave responses intact", async t => {
  const normal = await endpoint(t, { diagnostic: { enabled: false } });
  const expected = await normal(list);
  for (const sink of [() => { throw new Error("sink failed"); }, async () => { throw new Error("async sink failed"); }]) {
    const broken = await endpoint(t, { diagnostic: { enabled: true, sink } });
    const response = await broken(list);
    assert.equal(response.status, 200);
    assert.deepEqual(response.bytes, expected.bytes);
    assert.deepEqual(stableHeaders(response.headers), stableHeaders(expected.headers));
  }
});

test("batch elements keep independent allowlisted RPC fields in a single line", () => {
  const { diagnostic, response, lines } = observedRequest();
  diagnostic.recordBody(JSON.stringify([
    initialize, { jsonrpc: "2.0", method: "notifications/initialized" }, call("CANARY-ARG-batch"),
    { ...list, id: null, params: { protocolVersion: "CANARY-PROTOCOL-wrong-method", clientInfo: { name: "CANARY-CLIENT-wrong-method" },
      _meta: { "io.modelcontextprotocol/clientInfo": { name: "batch-client" }, "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } },
  ]));
  response.emit("finish");
  response.emit("close");
  assert.equal(lines.length, 1);
  assert.equal(lines[0].split("\n").length, 2);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.batch.length, 4);
  assert.deepEqual(entry.batch.map(item => item.hasId), [true, false, true, true]);
  assert.deepEqual(entry.batch[0].clientInfo, initialize.params.clientInfo);
  assert.equal(entry.batch[0].protocolVersion, "2025-06-18");
  assert.equal(entry.batch[2].toolName, "search_edunet");
  assert.deepEqual(entry.batch[3].metaClientInfo, { name: "batch-client" });
  assert.equal(entry.batch[3].metaProtocolVersion, "2026-07-28");
  assert.doesNotMatch(lines.join(""), /CANARY/);
});

function assertCleanStrings(value) {
  if (typeof value === "string") {
    assert.ok(value.length <= 200);
    assert.doesNotMatch(value, /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/);
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) assertCleanStrings(child);
  }
}

test("all captured strings are bounded and cleaned without coercing objects", () => {
  const dirty = "\u0000\t\n\r\u007f\u0085\u2028\u2029" + "x".repeat(250);
  const { diagnostic, response, lines } = observedRequest({
    "user-agent": dirty, accept: dirty, "content-type": dirty, origin: dirty,
    "mcp-protocol-version": dirty, "x-vercel-forwarded-for": [dirty, dirty],
  });
  diagnostic.recordBody(JSON.stringify([
    { ...initialize, params: { protocolVersion: dirty, clientInfo: { name: dirty, version: dirty, title: dirty } } },
    { method: "tools/call", params: { name: dirty, _meta: {
      "io.modelcontextprotocol/clientInfo": { name: dirty, version: dirty, title: dirty },
      "io.modelcontextprotocol/protocolVersion": dirty,
    } } },
    { method: dirty },
    { method: "initialize", params: { protocolVersion: { private: "CANARY-OBJECT" }, clientInfo: { name: { private: "CANARY-OBJECT" } } } },
  ]));
  response.emit("finish");
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.userAgent, "x".repeat(200));
  assert.equal(entry.batch[0].clientInfo.title, "x".repeat(200));
  assert.equal(entry.batch[1].toolName, "x".repeat(200));
  assertCleanStrings(entry);
  assert.doesNotMatch(lines.join(""), /CANARY/);
});

test("close without finish logs once using start time and final response status", () => {
  const before = Date.now();
  const { diagnostic, response, lines } = observedRequest();
  const after = Date.now();
  diagnostic.recordBody("{invalid JSON CANARY-BODY");
  response.statusCode = 503;
  response.emit("close");
  response.emit("finish");
  response.emit("close");
  assert.equal(lines.length, 1);
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.event, "mcp_diagnostic");
  assert.equal(entry.status, 503);
  assert.equal(new Date(entry.time).toISOString(), entry.time);
  assert.ok(Date.parse(entry.time) >= before && Date.parse(entry.time) <= after);
  assert.ok(Number.isFinite(entry.durationMs) && entry.durationMs >= 0);
  assert.equal(entry.httpMethod, "POST");
  assert.doesNotMatch(lines.join(""), /CANARY/);
});

test("default sink writes one newline-terminated JSON record to stdout", t => {
  const lines = [];
  const write = t.mock.method(process.stdout, "write", line => { lines.push(line); return true; });
  const { response } = observedRequest({}, { sink: undefined });
  response.emit("finish");
  write.mock.restore();
  assert.equal(lines.length, 1);
  assert.ok(lines[0].endsWith("\n"));
  assert.equal(JSON.parse(lines[0]).event, "mcp_diagnostic");
});
