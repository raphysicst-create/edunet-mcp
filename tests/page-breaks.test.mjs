/**
 * A standard printed over two PDF pages is joined only when nothing about the join is a guess.
 * Run/verify: npm run build && node --test tests/page-breaks.test.mjs
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { achievementRecordSchema } from '../dist/achievement/contracts.js';
import { extractAchievements } from '../dist/worker/achievement/extract.js';

const header = [['성취기준', 1, 1], ['성취기준별 성취수준', 1, 2]];
/** Rows of [text, rowSpan, columnSpan]; undefined marks a column covered by a merged cell. */
const table = (number, page, rows) => ({ number, page, rows });
/** One merged standard cell followed by its labels. */
const standard = (text, labels, describe = label => `${text.slice(0, 14)} ${label} 설명`) => labels.map((label, index) => [index ? undefined : [text, labels.length, 1], [label, 1, 1], [describe(label), 1, 1]]);
const note = (text, page, kind = 'paragraph') => ({ note: true, text, page, kind });
function document(...items) {
  const blocks = [];
  for (const item of items) {
    if (item.note) { blocks.push({ text: item.text, kind: item.kind, location: { ...(item.page ? { page: item.page } : {}), block: blocks.length + 1 } }); continue; }
    for (const [r, row] of item.rows.entries()) for (const [c, cell] of row.entries()) if (cell) {
      blocks.push({ text: cell[0], kind: 'table_cell', rowSpan: cell[1], columnSpan: cell[2], location: { ...(item.page ? { page: item.page } : {}), block: blocks.length + 1, table: item.number, row: r + 1, column: c + 1 } });
    }
  }
  return { blocks, parserName: 'test', parserVersion: '1', documentExtractionComplete: true, warnings: [] };
}
const furniture = page => [note(String(page), page), note('2022 개정 교육과정에 따른 성취수준', page + 1)];
const extract = doc => {
  const before = JSON.stringify(doc), result = extractAchievements(doc, 'hash');
  assert.equal(JSON.stringify(doc), before, 'source blocks must stay untouched');
  for (const record of result.records) {
    achievementRecordSchema.parse(record);
    for (const value of Object.values(record)) for (const span of value?.evidence ?? []) {
      const block = doc.blocks.find(item => item.location.block === span.location.block);
      assert.equal(block.text.slice(span.location.charStart, span.location.charEnd), span.quote);
    }
  }
  return { ...result, levels: result.records.filter(record => record.achievementLevel).map(record => `${record.achievementStandardCode.raw}${record.achievementLevel.rawLabel}`), codes: result.warnings.map(warning => warning.code) };
};
const [one, two, three] = ['[6도02-01] 갈등을 다룬다.', '[6도02-02] 규칙을 지킨다.', '[6도02-03] 배려를 실천한다.'];
const all = (code, labels) => [...labels].map(label => `${code}${label}`);

test('levels on the next page join the code above them, and the standards after them survive', () => {
  const result = extract(document(
    table(1, 53, [header, ...standard(one, ['A', 'B'])]), ...furniture(53),
    table(2, 54, [header, ...standard('', ['C', 'D', 'E'], label => `이어진 ${label}`), ...standard(two, ['A', 'B', 'C'])]),
  ));
  assert.deepEqual(result.levels, [...all('[6도02-01]', 'ABCDE'), ...all('[6도02-02]', 'ABC')]);
  const [first, , third] = result.records;
  assert.equal(third.description.raw, '이어진 C');
  assert.equal(third.description.evidence[0].location.page, 54);
  assert.equal(third.achievementStandardCode.evidence[0].location.page, 53);
  assert.ok(third.extraction.parserWarnings.includes('PAGE_BREAK_JOINED'));
  assert.equal(third.extraction.confidence, 'medium');
  assert.equal(first.extraction.parserWarnings, undefined);
  assert.ok(result.codes.includes('PAGE_BREAK_JOINED'));
  assert.ok(!result.codes.includes('PAGE_BREAK_UNRESOLVED'));
});

test('a sentence cut by the page break keeps both printed parts and one quote per page', () => {
  const tail = standard('용하여 설명할 수 있다.', ['', 'B', 'C'], label => label ? `설명 ${label}` : '로 나타낼 수 있다.');
  const result = extract(document(
    table(1, 27, [header, ...standard('[12고물01-03] 회전 관성을 이', ['A'], () => '관계를 수식으')]), ...furniture(27),
    table(2, 28, [header, ...tail]),
  ));
  assert.deepEqual(result.levels, all('[12고물01-03]', 'ABC'));
  const [a, b] = result.records;
  assert.equal(a.description.raw, '관계를 수식으\n로 나타낼 수 있다.');
  assert.deepEqual(a.description.evidence.map(span => [span.location.page, span.quote]), [[27, '관계를 수식으'], [28, '로 나타낼 수 있다.']]);
  for (const record of [a, b]) assert.equal(record.achievementStandardText.raw, '회전 관성을 이\n용하여 설명할 수 있다.');
  assert.equal(a.achievementStandardCode.raw, '[12고물01-03]');
  assert.equal(b.description.raw, '설명 B');
});

test('one standard may continue over more than two pages', () => {
  const result = extract(document(
    table(1, 1, [header, ...standard(one, ['A', 'B'])]), ...furniture(1),
    table(2, 2, [header, ...standard('', ['C'])]), ...furniture(2),
    table(3, 3, [header, ...standard('', ['D', 'E']), ...standard(two, ['A', 'B', 'C'])]),
  ));
  assert.deepEqual(result.levels, [...all('[6도02-01]', 'ABCDE'), ...all('[6도02-02]', 'ABC')]);
});

test('a page may continue the table without printing the header again', () => {
  const first = table(1, 57, [header, ...standard(one, ['A', 'B', 'C'])]);
  assert.deepEqual(extract(document(first, ...furniture(57), table(2, 58, standard(two, ['A', 'B', 'C'])))).levels, [...all('[6도02-01]', 'ABC'), ...all('[6도02-02]', 'ABC')]);
  assert.deepEqual(extract(document(table(1, 57, [header, ...standard(one, ['A', 'B'])]), ...furniture(57), table(2, 58, [...standard('', ['C']), ...standard(two, ['A', 'B', 'C'])]))).levels,
    [...all('[6도02-01]', 'ABC'), ...all('[6도02-02]', 'ABC')]);
  // The same rows are not a level table when nothing before them says so, or when their shape differs.
  assert.deepEqual(extract(document(table(1, 58, standard(two, ['A', 'B', 'C'])))).levels, []);
  const wide = standard(two, ['A', 'B', 'C']).map(row => [...row, ['배점', 1, 1]]);
  for (const rows of [wide, standard(two, ['A', 'C']), standard(two, ['상', '중']), standard('평가 요소', ['A', 'B', 'C'])]) {
    assert.deepEqual(extract(document(first, ...furniture(57), table(2, 58, rows))).levels, all('[6도02-01]', 'ABC'));
  }
});

test('an uncertain join is never made, and complete standards on that page are still returned', () => {
  const previous = table(1, 10, [header, ...standard(one, ['A', 'B'])]);
  const next = (labels, page = 11) => table(9, page, [header, ...standard('', labels), ...standard(two, ['A', 'B', 'C'])]);
  const kept = [...all('[6도02-01]', 'AB'), ...all('[6도02-02]', 'ABC')];
  for (const [name, doc] of [
    ['a missing level', document(previous, ...furniture(10), next(['D', 'E']))],
    ['a repeated level', document(previous, ...furniture(10), next(['B', 'C']))],
    ['a skipped page', document(previous, ...furniture(10), next(['C'], 12))],
    ['the same page', document(previous, next(['C'], 10))],
    ['a new section', document(previous, note('(2) 다음 영역', 11, 'heading'), next(['C']))],
    ['another table between', document(previous, table(5, 10, [[['평가 요소', 1, 1], ['배점', 1, 1]]]), next(['C']))],
  ]) {
    const result = extract(doc);
    assert.deepEqual(result.levels, kept, name);
    assert.ok(result.codes.includes('PAGE_BREAK_UNRESOLVED'), name);
    assert.ok(!result.codes.includes('PAGE_BREAK_JOINED'), name);
  }
});

test('rows that could be a standard of their own, or were never merged, still reject the whole table', () => {
  const previous = table(1, 10, [header, ...standard(one, ['A', 'B'])]);
  const unmerged = ['C', 'D', 'E'].map(label => [['', 1, 1], [label, 1, 1], [`설명 ${label}`, 1, 1]]);
  for (const rows of [
    standard('', ['A', 'B', 'C']),
    [...unmerged, ...standard(two, ['A', 'B', 'C'])],
    [...standard('', ['C', 'D']), ...standard(two, ['E'])],
    [...standard('', ['C']), ...standard(two, ['A', 'B', 'C']), ...standard('', ['A', 'B'])],
  ]) assert.deepEqual(extract(document(previous, ...furniture(10), table(2, 11, [header, ...rows]))).levels, all('[6도02-01]', 'AB'), JSON.stringify(rows[0]));
});

test('documents without page numbers are never joined', () => {
  const result = extract(document(table(1, undefined, [header, ...standard(one, ['A', 'B'])]), table(2, undefined, [header, ...standard('', ['C']), ...standard(three, ['A', 'B', 'C'])])));
  assert.deepEqual(result.levels, all('[6도02-01]', 'AB'));
});
