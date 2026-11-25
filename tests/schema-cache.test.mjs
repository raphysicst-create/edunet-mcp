/**
 * Verify cached Standard Schema conversion against original schemas through MCP.
 * Run/verify: npm run build && node --test tests/schema-cache.test.mjs
 * No live API calls; original-converter spies are installed before server import.
 */
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { performance } from "node:perf_hooks";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { withCachedJsonSchema } from "../dist/schema-cache.js";
import { searchInputSchema, searchOutputSchema } from "../dist/schema.js";
import { loadAchievementConfig } from "../dist/achievement/config.js";
import {
  searchAchievementInputSchema, achievementSearchResponseSchema,
  readAchievementInputSchema, readAchievementResponseSchema,
  readResourceInputSchema, readResourceResponseSchema,
} from "../dist/achievement/contracts.js";

const RAW = {
  search_edunet: [searchInputSchema, searchOutputSchema],
  search_edunet_achievement: [searchAchievementInputSchema, achievementSearchResponseSchema],
  read_edunet_achievement: [readAchievementInputSchema, readAchievementResponseSchema],
  read_edunet_resource: [readResourceInputSchema, readResourceResponseSchema],
};
const conversions = [];
const restores = [];
for (const [name, schemas] of Object.entries(RAW)) {
  for (const [index, schema] of schemas.entries()) {
    const io = index === 0 ? "input" : "output";
    const converter = schema["~standard"].jsonSchema;
    const original = converter[io];
    const counter = { name, io, calls: 0 };
    conversions.push(counter);
    converter[io] = function (options) { counter.calls++; return original.call(this, options); };
    restores.push(() => { converter[io] = original; });
  }
}
after(() => { for (const restore of restores) restore(); });
const { createServer } = await import("../dist/server.js");
const TARGET = { target: "draft-2020-12" };

function config(searchEnabled, resourceEnabled = false) {
  return loadAchievementConfig({
    EDUNET_ACHIEVEMENT_SEARCH_ENABLED: String(searchEnabled), EDUNET_RESOURCE_READ_ENABLED: String(resourceEnabled),
    EDUNET_ACHIEVEMENT_PDF_READ_ENABLED: "true", EDUNET_ACHIEVEMENT_HWP_READ_ENABLED: "true",
    EDUNET_REFERENCE_SECRET: "offline-test-secret".repeat(4),
  });
}

async function offlineSearch(conditions) {
  return {
    conditions, items: [],
    pagination: { page: conditions.page, pageSize: conditions.pageSize, returnedCount: 0,
      totalCount: 0, hasNextPage: false, nextPage: null, pageLimitReached: false },
    source: "EDUNET_SEARCH_API", originalRead: false, attachmentsRead: false,
    integrationStatus: "live_verified", warnings: [],
  };
}

function makeServer(achievementConfig, uncached = false) {
  const register = McpServer.prototype.registerTool;
  if (uncached) McpServer.prototype.registerTool = function (name, options, handler) {
    const [inputSchema, outputSchema] = RAW[name];
    return register.call(this, name, { ...options, inputSchema, outputSchema }, handler);
  };
  try { return createServer(offlineSearch, { achievement: { config: achievementConfig } }); }
  finally { McpServer.prototype.registerTool = register; }
}

async function withClient(server, inspect) {
  const client = new Client({ name: "schema-cache-test", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return await inspect(client);
  } finally { await client.close(); await server.close(); }
}

test("the second createServer and tools/list never repeat original conversion", async () => {
  assert.ok(conversions.every(counter => counter.calls === 0), "module wrapping must be lazy");
  await withClient(makeServer(config(true, true)), client => client.listTools());
  assert.deepEqual(conversions.map(counter => counter.calls), Array(8).fill(1));
  await withClient(makeServer(config(true, true)), async client => {
    assert.equal((await client.listTools()).tools.length, 4);
    await client.listTools();
    assert.ok(!(await client.callTool({ name: "search_edunet", arguments: { query: "빛", pageSize: 1 } })).isError);
  });
  assert.deepEqual(conversions.map(counter => counter.calls), Array(8).fill(1));
});

for (const [enabled, resource] of [[false, false], [true, false], [true, true]]) {
  test(`tools/list is deeply and byte-for-byte equal (achievement=${enabled}, resource=${resource})`, async () => {
    const options = config(enabled, resource);
    const original = await withClient(makeServer(options, true), client => client.listTools());
    const cached = await withClient(makeServer(options), client => client.listTools());
    assert.deepEqual(cached, original);
    assert.equal(JSON.stringify(cached), JSON.stringify(original));
    assert.equal(cached.tools.length, !enabled ? 1 : resource ? 4 : 3);
    for (const tool of cached.tools) {
      for (const key of ["name", "inputSchema", "outputSchema", "annotations", "description"]) assert.ok(key in tool);
    }
  });
}

test("original and cached MCP validation errors and successful output match exactly", async () => {
  const argumentsList = [
    { query: "빛", unknown: true }, { query: "빛", pageSize: 0 }, { query: "빛", pageSize: 21 },
    { query: "빛", pageSize: 1.5 }, { query: " " }, { query: "  빛  ", pageSize: 1 },
  ];
  const inspect = async client => {
    const results = [];
    for (const args of argumentsList) results.push(await client.callTool({ name: "search_edunet", arguments: args }));
    return results;
  };
  const original = await withClient(makeServer(config(true), true), inspect);
  const cached = await withClient(makeServer(config(true)), inspect);
  assert.deepEqual(cached, original);
  assert.equal(JSON.stringify(cached), JSON.stringify(original));
  assert.ok(cached.slice(0, -1).every(result => result.isError === true));
  assert.ok(!cached.at(-1).isError);
});

test("zod getter, parse, safeParse and Standard validation keep the original behavior", async () => {
  const schema = z.strictObject({ value: z.string().trim().min(1), count: z.number().min(1).default(2) });
  let owner = schema;
  while (!Object.hasOwn(owner, "~standard")) owner = Object.getPrototypeOf(owner);
  const descriptor = Object.getOwnPropertyDescriptor(owner, "~standard");
  assert.equal(typeof descriptor.get, "function");
  assert.equal(Object.hasOwn(schema, "~standard"), false);
  const standard = schema["~standard"];
  const memoized = Object.getOwnPropertyDescriptor(schema, "~standard");
  const wrapped = withCachedJsonSchema(schema);
  assert.notEqual(wrapped, schema);
  assert.equal(withCachedJsonSchema(schema), wrapped);
  assert.equal(withCachedJsonSchema(wrapped), wrapped);
  assert.equal(schema["~standard"], standard);
  assert.deepEqual(Object.getOwnPropertyDescriptor(schema, "~standard"), memoized);
  assert.deepEqual(Object.getOwnPropertyDescriptor(owner, "~standard"), descriptor);
  assert.equal(wrapped.parse, schema.parse);
  assert.equal(wrapped.safeParse, schema.safeParse);
  assert.equal(wrapped._zod, schema._zod);
  assert.deepEqual(wrapped.parse({ value: " x " }), schema.parse({ value: " x " }));
  for (const value of [{ value: " x " }, { value: "", count: 0 }, { value: "x", extra: true }]) {
    assert.equal(JSON.stringify(wrapped.safeParse(value)), JSON.stringify(schema.safeParse(value)));
    assert.deepEqual(await wrapped["~standard"].validate(value), await standard.validate(value));
  }
  for (const io of ["input", "output"]) {
    for (const target of ["draft-2020-12", "draft-07", "openapi-3.0"]) {
      assert.deepEqual(wrapped["~standard"].jsonSchema[io]({ target }), standard.jsonSchema[io]({ target }));
    }
  }
});

test("each schema, target and direction has a separate cache; vendor options stay correct", () => {
  const calls = [];
  const makeSchema = label => {
    const converters = Object.fromEntries(["input", "output"].map(io => [io, function (options) {
      assert.equal(this, converters);
      calls.push({ label, io, target: options.target });
      return { type: "object", description: options.libraryOptions?.description ?? label, properties: { [io]: { type: "string" } } };
    }]));
    const standard = { version: 1, vendor: "test", jsonSchema: converters,
      validate(value) { assert.equal(this, standard); return { value }; } };
    return { "~standard": standard };
  };
  const wrapped = withCachedJsonSchema(makeSchema("first"));
  for (let repeat = 0; repeat < 2; repeat++) {
    for (const io of ["input", "output"]) {
      for (const target of ["draft-2020-12", "draft-07"]) wrapped["~standard"].jsonSchema[io]({ target });
    }
  }
  assert.equal(calls.length, 4);
  assert.deepEqual(wrapped["~standard"].validate("value"), { value: "value" });
  const other = withCachedJsonSchema(makeSchema("second"));
  assert.equal(other["~standard"].jsonSchema.input(TARGET).description, "second");
  for (const description of ["custom one", "custom two"]) {
    assert.equal(wrapped["~standard"].jsonSchema.input({ ...TARGET, libraryOptions: { description } }).description, description);
  }
  assert.equal(wrapped["~standard"].jsonSchema.input(TARGET).description, "first");
});

test("mutating returned nested schemas, arrays and MCP tool definitions cannot poison the cache", async () => {
  const wrapped = withCachedJsonSchema(searchInputSchema);
  const converters = wrapped["~standard"].jsonSchema;
  for (const io of ["input", "output"]) {
    const expected = structuredClone(converters[io](TARGET));
    const changed = converters[io](TARGET);
    changed.properties.query.description = "poisoned";
    changed.required.push("poisoned");
    delete changed.properties.pageSize;
    assert.deepEqual(converters[io](TARGET), expected);
  }
  const before = await withClient(makeServer(config(true)), async client => {
    const expected = await client.listTools();
    const changed = await client.listTools();
    changed.tools[0].inputSchema.properties.query.type = "number";
    changed.tools[0].outputSchema.properties.items.items.properties.title.type = "number";
    assert.deepEqual(await client.listTools(), expected);
    return expected;
  });
  assert.deepEqual(await withClient(makeServer(config(true)), client => client.listTools()), before);
});

function freezeDeep(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

test("clones permit SDK mutations; frozen results throw (timed safety comparison)", t => {
  const original = readAchievementResponseSchema["~standard"].jsonSchema.output(TARGET);
  const frozen = freezeDeep(structuredClone(original));
  assert.throws(() => { frozen.properties.kind.type = "number"; }, TypeError);
  assert.throws(() => { frozen.required.push("new SDK field"); }, TypeError);
  const clone = structuredClone(original);
  clone.properties.kind.type = "number";
  clone.required.push("new SDK field");
  assert.deepEqual(frozen, original);
  const wrapped = withCachedJsonSchema(readAchievementResponseSchema);
  const candidates = { frozen: () => frozen, clone: () => wrapped["~standard"].jsonSchema.output(TARGET),
    conversion: () => readAchievementResponseSchema["~standard"].jsonSchema.output(TARGET) };
  for (const [name, run] of Object.entries(candidates)) {
    for (let index = 0; index < 20; index++) run();
    const before = performance.now();
    for (let index = 0; index < 200; index++) run();
    t.diagnostic(`${name}: ${((performance.now() - before) / 200).toFixed(4)} ms/call (200 calls); frozen writes throw, clone writes succeed`);
  }
});
