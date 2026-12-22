/**
 * One document is downloaded and parsed once per reading session, without hiding changes or failures.
 * Run/verify: npm run build && node --test tests/document-cache.test.mjs (no live calls)
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createDocumentCache } from '../dist/achievement/document-cache.js';
import { createAchievementReader } from '../dist/achievement/read-service.js';
import { ReferenceCodec } from '../dist/achievement/references.js';
import { createServer } from '../dist/server.js';
import { fitWorkerOutput } from '../dist/worker/output-limit.js';

const secret = 'document-cache-test-only-secret-32-bytes';
const resource = { id: '123', title: '고등학교 과학 성취수준', sourceUrl: 'https://www.edunet.net/clssStdDt/view/150/123' };
const evidence = quote => [{ quote, location: { page: 1, table: 1, row: 2, column: 2 } }];
const level = (code, label) => ({ id: `${code}${label}`, achievementStandardCode: { raw: code, evidence: evidence(code) }, achievementLevel: { rawLabel: label, labelSystem: 'alphabetic', evidence: evidence(label) }, description: { raw: `${label} 설명`, evidence: evidence(`${label} 설명`) }, extraction: { method: 'table', confidence: 'high' } });
const codes = ['[10통과1-01-01]', '[10통과1-01-02]', '[10통과1-01-03]'];
const extracted = (overrides = {}) => ({ status: 'verified_extraction', contentHash: 'sha256:one', records: codes.flatMap(code => ['A', 'B', 'C'].map(label => level(code, label))), rawBlocks: [{ kind: 'paragraph', text: '원문', location: { page: 1 } }], warnings: [], documentExtractionComplete: true, visualContentInterpreted: false, ...overrides });

function setup({ result = extracted(), documents, gate } = {}) {
  const references = new ReferenceCodec(secret);
  const state = { calls: 0, aborted: 0, result, attachment: { id: 'a', fileName: '과학.pdf', format: 'pdf', byteSize: 1000, url: 'https://api.edunet.net/main/fileRsc/downloadFile/1' } };
  const config = { searchEnabled: true, pdfReadEnabled: true, hwpReadEnabled: true, hwpxReadEnabled: false, autoAttachmentSelectionEnabled: false, resourceReadEnabled: true, referenceSecret: secret };
  const deps = { references, config, resolveResource: async () => ({ resource, attachments: [state.attachment], warnings: [] }), gateway: { run: async (handle, signal) => {
    state.calls++;
    signal?.addEventListener('abort', () => { state.aborted++; });
    await gate?.promise;
    if (state.result instanceof Error) throw state.result;
    const { attachmentRef } = references.verify(handle, 'worker');
    return { ...structuredClone(state.result), attachment: { attachmentRef, fileName: state.attachment.fileName, format: 'pdf', downloadStatus: 'downloaded', parserVersion: '1' } };
  } } };
  const read = createAchievementReader({ ...deps, documents: documents ?? createDocumentCache() });
  const args = () => ({ achievementRef: references.issue('achievement', { resource }), attachmentRef: references.issue('attachment', { resourceId: `${resource.id}|${resource.sourceUrl}`, attachmentId: 'a' }) });
  return { state, deps, read, args };
}

test('paging and follow-up codes use one extraction and stay identical to separate extractions', async () => {
  const { state, deps, read, args } = setup();
  const separate = createAchievementReader(deps);
  const plain = ({ source, attachment, pagination, ...rest }) => ({ ...rest, hasMore: pagination.hasMore, hash: source.contentHash });
  let cursor, seen = [];
  do {
    const page = await read({ ...args(), maxItems: 4, ...(cursor ? { cursor } : {}) });
    seen.push(...page.records.map(record => record.id));
    cursor = page.pagination.cursor;
  } while (cursor);
  assert.equal(seen.length, 9);
  for (const achievementStandardCode of codes) assert.equal((await read({ ...args(), achievementStandardCode })).records.length, 3);
  assert.equal(state.calls, 1);
  for (const filter of [{}, { achievementStandardCode: codes[1] }, { levelLabel: 'B' }, { achievementStandardCode: '[10통과1-09-09]' }]) {
    assert.deepEqual(plain(await read({ ...args(), ...filter })), plain(await separate({ ...args(), ...filter })));
  }
});

test('a reused document keeps its own retrieval time and answers with the caller reference', async () => {
  let now = Date.parse('2026-12-22T00:00:00Z');
  const { read, args } = setup({ documents: createDocumentCache({ now: () => now }) });
  await read(args());
  now += 5 * 60_000;
  const input = args(), later = await read(input);
  assert.equal(later.source.retrievedAt, '2026-12-22T00:00:00.000Z');
  assert.equal(later.attachment.attachmentRef, input.attachmentRef);
});

test('a replaced attachment and an expired entry are read again, and a stale cursor is refused', async () => {
  let now = 0;
  const { state, read, args } = setup({ documents: createDocumentCache({ ttlMs: 60_000, now: () => now }) });
  const first = await read({ ...args(), maxItems: 1 });
  state.attachment = { ...state.attachment, byteSize: 2000 };
  state.result = extracted({ contentHash: 'sha256:two' });
  await assert.rejects(read({ ...args(), maxItems: 1, cursor: first.pagination.cursor }), /참조/);
  assert.equal(state.calls, 2);
  now = 59_999; await read(args()); assert.equal(state.calls, 2);
  now = 60_000; await read(args()); assert.equal(state.calls, 3);
});

test('failures are never reused', async () => {
  const { state, read, args } = setup({ result: new Error('crash') });
  assert.equal((await read(args())).status, 'worker_unavailable');
  state.result = extracted({ status: 'parse_failed', records: [], contentHash: 'sha256:one' });
  assert.equal((await read(args())).status, 'parse_failed');
  state.result = extracted();
  assert.equal((await read(args())).status, 'verified_extraction');
  assert.equal(state.calls, 3);
});

test('parallel reads of one document share a Worker; it stops only after every caller has left', async () => {
  const gate = Promise.withResolvers();
  const { state, read, args } = setup({ gate });
  const first = new AbortController();
  const cancelled = read({ ...args(), achievementStandardCode: codes[0] }, first.signal);
  const others = codes.map(achievementStandardCode => read({ ...args(), achievementStandardCode }));
  while (!state.calls) await new Promise(setImmediate);
  await new Promise(setImmediate);
  first.abort();
  await assert.rejects(cancelled, { code: 'ABORTED' });
  assert.equal(state.aborted, 0);
  gate.resolve();
  assert.deepEqual((await Promise.all(others)).map(result => result.records[0].achievementStandardCode.raw), codes);
  assert.equal(state.calls, 1);

  const alone = setup({ gate: Promise.withResolvers() }), controller = new AbortController();
  const reading = alone.read(alone.args(), controller.signal);
  while (!alone.state.calls) await new Promise(setImmediate);
  controller.abort();
  await assert.rejects(reading, { code: 'ABORTED' });
  assert.equal(alone.state.aborted, 1);
  // A new caller must not join the Worker that was just stopped.
  void alone.read(alone.args()).catch(() => {});
  while (alone.state.calls < 2) await new Promise(setImmediate);
});

test('memory stays bounded: the least recently used document leaves first and an oversized one is not kept', async () => {
  const result = text => ({ ...extracted({ records: [], status: 'metadata_only', rawBlocks: [{ kind: 'paragraph', text, location: {} }] }), attachment: { downloadStatus: 'downloaded' } });
  const cache = createDocumentCache({ maxChars: 2500 });
  const loads = [];
  const get = (key, size = 1000) => cache.get(key, async () => { loads.push(key); return result('가'.repeat(size - 250)); });
  await get('a'); await get('b'); await get('a'); await get('c');
  assert.deepEqual(loads, ['a', 'b', 'c']);
  await get('a'); assert.deepEqual(loads, ['a', 'b', 'c']);
  await get('b'); assert.deepEqual(loads, ['a', 'b', 'c', 'b']);
  await get('huge', 5000); await get('huge', 5000); await get('b');
  assert.deepEqual(loads, ['a', 'b', 'c', 'b', 'huge', 'huge']);
});

test('the MCP server reuses a document across tool calls', async () => {
  const { state, deps, args } = setup();
  const server = createServer(async () => { throw new Error('unused'); }, { achievement: { ...deps, registry: [] } });
  const client = new Client({ name: 'cache', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(st); await client.connect(ct);
    for (const achievementStandardCode of codes) {
      const response = await client.callTool({ name: 'read_edunet_achievement', arguments: { ...args(), achievementStandardCode } });
      assert.equal(response.structuredContent.records.length, 3);
    }
    assert.equal(state.calls, 1);
  } finally { await client.close(); await server.close(); }
});

test('an oversized extraction keeps its levels and drops only raw text', () => {
  const output = extracted({ rawBlocks: [{ kind: 'paragraph', text: '가'.repeat(20_000), location: {} }] });
  assert.equal(fitWorkerOutput(output, 'achievement', 50_000), output);
  const reduced = fitWorkerOutput(output, 'achievement', 10_000);
  assert.deepEqual(reduced.records, output.records);
  assert.deepEqual(reduced.rawBlocks, []);
  assert.ok(reduced.warnings.some(warning => warning.code === 'RAW_BLOCKS_OMITTED'));
  for (const [value, mode, limit] of [[output, 'resource', 10_000], [output, 'achievement', 500], [extracted({ records: [], rawBlocks: output.rawBlocks }), 'achievement', 10_000]]) {
    const failed = fitWorkerOutput(value, mode, limit);
    assert.equal(failed.status, 'parse_failed');
    assert.equal(failed.warnings[0].code, 'WORKER_OUTPUT_TOO_LARGE');
  }
});
