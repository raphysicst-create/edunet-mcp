/**
 * EDUNET answers a wrong key with HTTP 200 and totalCount=0, so a zero needs a control search.
 * Run/verify: npm run build && node --test tests/credential-check.test.mjs (no live calls)
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { searchEdunet } from '../dist/client.js';
import { checkCredential } from '../dist/credential-check.js';
import { createServer } from '../dist/server.js';
import { createAchievementSearch } from '../dist/achievement/search-orchestrator.js';
import { searchAchievementInputSchema } from '../dist/achievement/contracts.js';
import { ReferenceCodec } from '../dist/achievement/references.js';
import { isControl, withWorkingKey } from './support/control-search.mjs';

const config = { apiKey: 'credential-check-synthetic-key', domain: 'example.test' };
// Shape observed live on 2026-12-22 for both a missing and a wrong key.
const zero = '<search><totalResults><dataList/></totalResults><totalCount>0</totalCount><conditions><responseType>success</responseType></conditions></search>';
const hit = '<search><totalCount>1</totalCount><totalResults><dataList><data><conts_id>7</conts_id><ttl>자료</ttl></data></dataList></totalResults></search>';
const input = query => ({ query, categories: [], sort: 'relevance', searchType: 'title_summary', page: 1, pageSize: 10 });
const upstream = answer => {
  const urls = [];
  return { urls, deps: { config, http: { fetch: async (url, init) => { urls.push(url); return answer(url, init); } } } };
};

test('a key that never returns a hit is an authentication error, not an empty result', async () => {
  const { urls, deps } = upstream(async () => new Response(zero));
  await assert.rejects(searchEdunet(input('희귀 주제'), undefined, deps), { code: 'AUTHENTICATION' });
  assert.equal(urls.length, 2);
  assert.ok(isControl(urls[1]));
  assert.equal(urls[1].searchParams.get('sno'), config.apiKey);
  const server = createServer((request, signal) => searchEdunet(request, signal, deps), { achievement: { config: { searchEnabled: false } } });
  const client = new Client({ name: 'credential', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(st); await client.connect(ct);
    const response = await client.callTool({ name: 'search_edunet', arguments: { query: '희귀 주제' } });
    assert.equal(response.isError, true);
    assert.equal(response._meta['edunet/errorCode'], 'AUTHENTICATION');
    assert.match(response.content[0].text, /자료 없음으로 해석하지 마세요.*키를 대화에 붙여넣으라고 요구하지 마세요/);
    assert.doesNotMatch(JSON.stringify(response), /credential-check-synthetic-key/);
  } finally { await client.close(); await server.close(); }
});

test('a real zero stays a zero and a trusted key is not checked again', async () => {
  const { urls, deps } = upstream(withWorkingKey(async () => new Response(zero)));
  const first = await searchEdunet(input('희귀 주제'), undefined, deps);
  assert.equal(first.pagination.totalCount, 0);
  assert.ok(!first.warnings.some(warning => warning.includes('확인용 검색')));
  assert.equal(urls.length, 2);
  await searchEdunet(input('다른 희귀 주제'), undefined, deps);
  assert.equal(urls.length, 3);
});

test('an earlier hit already proves the key', async () => {
  const { urls, deps } = upstream(async url => new Response(url.searchParams.get('kwd') === '있는 주제' ? hit : zero));
  await searchEdunet(input('있는 주제'), undefined, deps);
  assert.equal((await searchEdunet(input('희귀 주제'), undefined, deps)).pagination.totalCount, 0);
  assert.equal(urls.length, 2);
});

test('an inconclusive control keeps the zero but says it is unverified', async () => {
  for (const control of [async () => new Response('busy', { status: 503 }), async () => { throw new TypeError('fetch failed'); }, async () => new Response('<search><totalResults><dataList/></totalResults></search>')]) {
    const { urls, deps } = upstream(async url => isControl(url) ? control() : new Response(zero));
    const search = (request, signal) => searchEdunet(request, signal, deps);
    const result = await search(input('희귀 주제'));
    assert.equal(result.pagination.totalCount, 0);
    assert.ok(result.warnings.some(warning => warning.includes('인증 문제인지 확인하지 못했습니다')));
    assert.equal(urls.length, 2, 'the control request is not retried');
    const server = createServer(search, { achievement: { config: { searchEnabled: false } } });
    const client = new Client({ name: 'credential', version: '1' });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(st); await client.connect(ct);
      const response = await client.callTool({ name: 'search_edunet', arguments: { query: '희귀 주제' } });
      assert.match(response.content[0].text, /인증 문제인지 확인하지 못했습니다/);
    } finally { await client.close(); await server.close(); }
  }
});

test('parallel zero results share one control request, and one cancellation does not end it for the others', async () => {
  const gate = Promise.withResolvers();
  const { urls, deps } = upstream(async url => { if (isControl(url)) await gate.promise; return new Response(isControl(url) ? hit : zero); });
  const controller = new AbortController();
  const cancelled = searchEdunet(input('질의 0'), controller.signal, deps);
  const others = Array.from({ length: 6 }, (_, index) => searchEdunet(input(`질의 ${index + 1}`), undefined, deps));
  while (urls.filter(isControl).length === 0) await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(cancelled, { code: 'ABORTED' });
  gate.resolve();
  assert.deepEqual((await Promise.all(others)).map(result => result.pagination.totalCount), Array(6).fill(0));
  assert.equal(urls.filter(isControl).length, 1);
});

test('trust expires and is never shared between keys', async () => {
  const transport = {}, answer = totalCount => async () => ({ items: [], totalCount, encoding: 'utf-8' });
  assert.equal(await checkCredential(transport, config, answer(3)), 'accepted');
  assert.equal(await checkCredential(transport, config, answer(0)), 'accepted');
  assert.equal(await checkCredential(transport, config, answer(0), Date.now() + 31 * 60_000), 'rejected');
  assert.equal(await checkCredential(transport, { ...config, apiKey: 'another' }, answer(0)), 'rejected');
});

test('achievement discovery names the key problem and still returns the official board', async () => {
  const { deps } = upstream(async () => new Response(zero));
  const resource = { id: '602681', title: '(중)2022 개정 교육과정에 따른 성취수준(과학)', sourceUrl: 'https://www.edunet.net/cmnBoard/view/57/602681' };
  const search = createAchievementSearch({ references: new ReferenceCodec('credential-test-only-32-byte-secret-value'),
    search: (request, signal) => searchEdunet(request, signal, deps),
    listOfficial: async () => ({ resources: [resource], keyword: '과학', school: '4', hasNext: false }),
    resolveResource: async value => ({ resource: value, attachments: [], warnings: [] }) });
  const result = await search(searchAchievementInputSchema.parse({ subject: '과학', grade: '중2' }));
  assert.equal(result.status, 'partial');
  assert.equal(result.results[0].title, resource.title);
  assert.equal(result.warnings.filter(warning => warning.code === 'search_authentication_failed').length, 1);
});
