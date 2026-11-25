/**
 * Measure server-process CPU for the real Vercel MCP handler, entirely offline.
 * Run: npm run build && node scripts/measure-remote-cpu.mjs [--requests 300] [--repeats 3]
 * Verify: node scripts/measure-remote-cpu.mjs --baseline .scratch/cpu/before.json --json .scratch/cpu/after.json
 * Each batch follows 20 warmups; median batch means avoid Windows timer quantization.
 * The child replaces every upstream fetch; only the parent uses loopback HTTP.
 */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const WARMUPS = 20;
const PROTOCOL = "2025-06-18";
const TIMEOUT_MS = 30_000;
const STEPS = {
  initialize: { jsonrpc: "2.0", id: 1, method: "initialize", params: {
    protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "cpu-measurement", version: "1" },
  } },
  initialized: { jsonrpc: "2.0", method: "notifications/initialized" },
  toolsList: { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  search: { jsonrpc: "2.0", id: 3, method: "tools/call", params: {
    name: "search_edunet", arguments: { query: "광합성", pageSize: 1 },
  } },
};
const KINDS = [...Object.keys(STEPS), "pollCycle"];

function parseOptions(args) {
  const options = { requests: 300, repeats: 3 };
  for (let index = 0; index < args.length; index++) {
    const key = { "--requests": "requests", "--repeats": "repeats", "--json": "json", "--baseline": "baseline" }[args[index]];
    if (!key || args[index + 1] === undefined) throw new Error(`Unknown or incomplete option: ${args[index]}`);
    const value = args[++index];
    options[key] = key === "requests" || key === "repeats" ? Number(value) : resolve(ROOT, value);
  }
  for (const key of ["requests", "repeats"]) {
    if (!Number.isSafeInteger(options[key]) || options[key] < 1) throw new Error(`${key} must be a positive integer`);
  }
  for (const key of ["json", "baseline"]) {
    if (options[key] && !options[key].startsWith(resolve(ROOT) + "/") && !options[key].startsWith(resolve(ROOT) + "\\")) {
      throw new Error(`${key} must stay inside the project`);
    }
  }
  if (options.json && options.json === options.baseline) throw new Error("Baseline and output paths must differ");
  return options;
}

function childEnvironment() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("EDUNET_") && key !== "NODE_OPTIONS"));
  return Object.assign(env, {
    EDUNET_API_KEY: "offline-dummy-key", EDUNET_DOMAIN: "example.test", EDUNET_REFERENCE_SECRET: "x".repeat(64),
    EDUNET_ACHIEVEMENT_SEARCH_ENABLED: "true", EDUNET_ACHIEVEMENT_PDF_READ_ENABLED: "true",
    EDUNET_ACHIEVEMENT_HWP_READ_ENABLED: "true",
  });
}

async function runServer() {
  const fixture = await readFile(new URL("../tests/fixtures/edunet-search-live.xml", import.meta.url));
  let fixtureFetches = 0;
  globalThis.fetch = async input => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.hostname, "api.edunet.net", "Unexpected upstream fetch (network is disabled)");
    fixtureFetches++;
    return new Response(fixture, { headers: { "Content-Type": "application/xml;charset=UTF-8" } });
  };
  const before = process.cpuUsage();
  const handler = (await import("../api/mcp.mjs")).default;
  const imported = process.cpuUsage(before);
  const pending = new Set();
  const server = createServer((request, response) => {
    const exchange = handler(request, response).catch(error => { response.destroy(error); process.exitCode = 1; });
    pending.add(exchange);
    void exchange.finally(() => pending.delete(exchange));
  });
  process.on("message", async message => {
    if (message.type === "cpu") {
      await Promise.all([...pending]);
      const cpu = process.cpuUsage();
      process.send({ type: "cpu", us: cpu.user + cpu.system, fixtureFetches, externalNetworkCalls: 0 });
    } else if (message.type === "stop") {
      await Promise.all([...pending]);
      server.closeAllConnections();
      server.close(() => process.disconnect());
    }
  });
  process.on("disconnect", () => { server.closeAllConnections(); server.close(); });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  process.send({ type: "ready", port: server.address().port, coldImportCpuMs: (imported.user + imported.system) / 1000 });
}

function receive(child, type) {
  return new Promise((resolveMessage, reject) => {
    const timer = setTimeout(() => finish(new Error(`Child ${type} timed out`)), TIMEOUT_MS);
    const onMessage = message => { if (message.type === type) finish(undefined, message); };
    const onExit = code => finish(new Error(`Child exited before ${type}: ${code}`));
    const finish = (error, value) => {
      clearTimeout(timer);
      child.off("message", onMessage); child.off("exit", onExit); child.off("error", finish);
      if (error) reject(error); else resolveMessage(value);
    };
    child.on("message", onMessage); child.once("exit", onExit); child.once("error", finish);
  });
}

async function sampleCpu(child) {
  const response = receive(child, "cpu");
  child.send({ type: "cpu" });
  return response;
}

function makeRequests(port) {
  const url = `http://127.0.0.1:${port}/api/mcp`;
  const post = async kind => {
    const response = await fetch(url, { method: "POST", headers: {
      "Content-Type": "application/json", Accept: "application/json, text/event-stream",
      ...(kind === "initialize" ? {} : { "mcp-protocol-version": PROTOCOL }),
    }, body: JSON.stringify(STEPS[kind]), signal: AbortSignal.timeout(TIMEOUT_MS) });
    assert.equal(response.status, kind === "initialized" ? 202 : 200, `${kind} HTTP status`);
    const text = await response.text();
    if (kind === "initialized") return;
    const body = JSON.parse(text);
    assert.ok(body.result && !body.error, `${kind} JSON-RPC response`);
    if (kind === "initialize") assert.equal(body.result.protocolVersion, PROTOCOL);
    if (kind === "toolsList") assert.deepEqual(body.result.tools.map(tool => tool.name), [
      "search_edunet", "search_edunet_achievement", "read_edunet_achievement",
    ]);
    if (kind === "search") {
      assert.ok(!body.result.isError, "search must succeed against the fixture");
      assert.equal(body.result.structuredContent.conditions.pageSize, 1);
    }
  };
  return async kind => {
    if (kind === "pollCycle") { for (const step of Object.keys(STEPS)) await post(step); }
    else await post(kind);
  };
}

async function measureBatch(child, request, kind, count) {
  for (let index = 0; index < WARMUPS; index++) await request(kind);
  const before = await sampleCpu(child);
  for (let index = 0; index < count; index++) await request(kind);
  const after = await sampleCpu(child);
  const requests = count * (kind === "pollCycle" ? 4 : 1);
  return { requests, totalCpuMs: (after.us - before.us) / 1000, cpuMsPerRequest: (after.us - before.us) / 1000 / requests };
}

async function measureRepeat(options) {
  const child = fork(fileURLToPath(import.meta.url), ["--server"], {
    cwd: ROOT, env: childEnvironment(), execArgv: [], windowsHide: true, stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  try {
    const ready = await receive(child, "ready");
    const request = makeRequests(ready.port);
    const batches = {};
    for (const kind of KINDS) batches[kind] = await measureBatch(child, request, kind, options.requests);
    const counters = await sampleCpu(child);
    assert.equal(counters.fixtureFetches, 2 * (WARMUPS + options.requests));
    return { coldImportCpuMs: ready.coldImportCpuMs, batches, fixtureFetches: counters.fixtureFetches, externalNetworkCalls: 0 };
  } finally {
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      const timer = setTimeout(() => child.kill(), 5000);
      if (child.connected) child.send({ type: "stop" }); else child.kill();
      try { await exited; } finally { clearTimeout(timer); }
    }
  }
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function printResults(result, baseline) {
  console.log(`Server CPU ms/request | N=${result.requestsPerBatch}, R=${result.repeats}, warmups=${WARMUPS}; median of batch means`);
  console.log("kind                     before        after    reduction");
  for (const kind of ["coldImport", ...KINDS]) {
    const after = kind === "coldImport" ? result.coldImportCpuMs : result.measurements[kind].cpuMsPerRequest;
    const before = baseline && (kind === "coldImport" ? baseline.coldImportCpuMs : baseline.measurements[kind].cpuMsPerRequest);
    const reduction = before > 0 ? `${((1 - after / before) * 100).toFixed(2)}%` : "-";
    console.log(`${kind.padEnd(22)} ${before === undefined ? "-".padStart(10) : before.toFixed(4).padStart(10)} ${after.toFixed(4).padStart(12)} ${reduction.padStart(12)}`);
  }
  console.log("coldImport: ms/import; pollCycle: four HTTP requests/cycle, normalized per request.");
  console.log(`Upstream network calls: 0; fixture fetches: ${result.samples.reduce((sum, sample) => sum + sample.fixtureFetches, 0)}`);
}

async function main() {
  const options = parseOptions(process.argv.slice(2));
  const baseline = options.baseline ? JSON.parse(await readFile(options.baseline, "utf8")) : undefined;
  if (baseline) {
    assert.equal(baseline.formatVersion, 1);
    assert.equal(baseline.requestsPerBatch, options.requests, "Baseline batch size differs");
    assert.equal(baseline.repeats, options.repeats, "Baseline repeat count differs");
  }
  const samples = [];
  for (let index = 0; index < options.repeats; index++) {
    samples.push(await measureRepeat(options));
    console.error(`Measured repeat ${index + 1}/${options.repeats}`);
  }
  const measurements = Object.fromEntries(KINDS.map(kind => [kind, {
    cpuMsPerRequest: median(samples.map(sample => sample.batches[kind].cpuMsPerRequest)),
    requestsPerBatch: options.requests * (kind === "pollCycle" ? 4 : 1),
  }]));
  const result = { formatVersion: 1, measuredAt: new Date().toISOString(), node: process.version, platform: process.platform,
    requestsPerBatch: options.requests, repeats: options.repeats, warmups: WARMUPS,
    coldImportCpuMs: median(samples.map(sample => sample.coldImportCpuMs)), measurements, samples };
  printResults(result, baseline);
  if (options.json) {
    await mkdir(dirname(options.json), { recursive: true });
    await writeFile(options.json, JSON.stringify(result, null, 2) + "\n");
  }
}

try {
  if (process.argv[2] === "--server") await runServer();
  else await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  if (process.connected) process.disconnect();
}
