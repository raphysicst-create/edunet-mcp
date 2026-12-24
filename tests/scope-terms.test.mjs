// Teacher-style grade and subject input. Run: npm run build && node --test tests/scope-terms.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeMatches, schoolOf, subjectMatches } from '../dist/achievement/scope-terms.js';
import { listingConditions, metadataRelevance } from '../dist/achievement/official-listing.js';
import { createAchievementSearch } from '../dist/achievement/search-orchestrator.js';
import { searchAchievementInputSchema } from '../dist/achievement/contracts.js';

const field = raw => ({ raw });

test('short and full school names select one school; unrelated words select none', () => {
  for (const [school, values] of Object.entries({
    초등학교: ['초3', '초 3', '초등', '초등학교 3학년', '(초)', '3~4학년군', '5학년'],
    중학교: ['중2', '중 2', '중등', '중학교', '중1~중3', '1~3학년군', '중2과학'],
    고등학교: ['고1', '고등', '고교', '고등학교 1학년', '중·고등학교'],
  })) for (const value of values) assert.equal(schoolOf(value), school, value);
  for (const value of ['집중 2차시', '중국어', '최고 1위', '초·중등 교육과정', '초중등', '중등교사', '2학년', '1~2학년군', '중4', '고12', '2022 개정', '', undefined]) assert.equal(schoolOf(value), undefined, String(value));
});

test('a requested grade matches only documents whose printed scope contains it', () => {
  for (const [printed, requested] of [['중학교', '중2'], ['중학교', '중학교 2학년'], ['중학교 1~3학년', '중2'], ['중학교 1~3학년군', '중학교'], ['초등학교 3~4학년군', '초3'], ['초등학교 3~4학년군', '초등학교'],
    ['3~4학년군', '초4'], ['고등학교', '고1'], ['중학교 1학년', '중1~중2'], ['중학교 1∼2학년군', '중2-1'], ['1학년', '1학년'], ['초·중학교', '중1'], ['초·중학교', '초6'], ['중·고등학교', '중2'], ['초·중·고등학교', '고3']]) assert.equal(gradeMatches(field(printed), requested), true, `${printed} / ${requested}`);
  for (const [printed, requested] of [['중학교 1학년', '중2'], ['초등학교 5~6학년군', '초3'], ['고등학교', '중3'], ['중학교', '고1'], ['1학년', '중1'], ['1~2학년군', '중1'], ['중학교 1·3학년', '중2'], ['초·중학교', '고1'], ['중·고등학교', '초6'], ['중학교', '아무거나']]) assert.equal(gradeMatches(field(printed), requested), false, `${printed} / ${requested}`);
  assert.equal(gradeMatches({ raw: '중학교 1학년', normalized: '중1' }, '중1'), true);
});

test('subject comparison ignores typography but never merges different subjects', () => {
  for (const [printed, requested] of [['기술·가정', '기술가정'], ['기술ㆍ가정', '기가'], ['생활과 윤리', '생활과윤리'], ['과학', '과학']]) assert.equal(subjectMatches(field(printed), requested), true, `${printed} / ${requested}`);
  for (const [printed, requested] of [['국어', '중국어'], ['과학', '통합과학'], ['공통수학1', '공통수학2'], ['사회', '사회·문화']]) assert.equal(subjectMatches(field(printed), requested), false, `${printed} / ${requested}`);
});

test('board conditions understand staff-room input and keep languages apart from 국어', () => {
  for (const [input, expected] of [
    [{ grade: '중2', subject: '과학' }, { keyword: '과학', school: '4' }],
    [{ query: '중2 과학 성취수준' }, { keyword: '과학', school: '4' }],
    [{ grade: '고1', subject: '공통수학1' }, { keyword: '수학', school: '58' }],
    [{ grade: '초3', subject: '수학' }, { keyword: '', school: '3' }],
    [{ grade: '고등학교', subject: '중국어' }, { keyword: '중국어', school: '58' }],
    [{ query: '고2 일본어 성취수준' }, { keyword: '일본어', school: '58' }],
    [{ subject: '제2외국어' }, { keyword: '제2외국어' }],
    [{ grade: '중3', subject: '중국어' }, { keyword: '생활외국어', school: '4' }],
    [{ grade: '중1', subject: '기가' }, { keyword: '기술가정', school: '4' }],
    [{ query: '중1 기가 성취수준' }, { keyword: '기술가정', school: '4' }],
    [{ grade: '고1', subject: '국어' }, { keyword: '국어', school: '58' }],
    [{ query: '중2 물의 순환 성취수준' }, { keyword: '물의 순환', school: '4' }],
    // The grade field decides when free text also names another school.
    [{ grade: '고1', query: '중학교 내용과 이어지는 과학 성취수준' }, { keyword: '과학', school: '58' }],
  ]) assert.deepEqual(listingConditions(searchAchievementInputSchema.parse(input)), expected, JSON.stringify(input));
});

test('elementary candidates lead with the grade band that contains the requested grade', () => {
  // Titles as listed on the official board on 2026-12-22.
  const titles = ['(초) 2022 일부 개정 교육과정 [건강한 생활] 성취수준 및 예시 평가 도구', '(초)2022 개정 교육과정에 따른 성취수준(1~2학년군)', '(초)2022 개정 교육과정에 따른 성취수준(3~4학년군)', '(초)2022 개정 교육과정에 따른 성취수준(5~6학년군)'];
  const lead = input => titles.map(title => ({ title, score: metadataRelevance({ id: '1', title }, searchAchievementInputSchema.parse(input)) })).sort((a, b) => b.score - a.score)[0].title;
  assert.equal(lead({ grade: '초3', subject: '수학' }), titles[2]);
  assert.equal(lead({ grade: '초등학교 6학년', subject: '과학' }), titles[3]);
  assert.equal(lead({ query: '초2 국어 성취수준' }), titles[1]);
  // A unit range in free text is not a grade range.
  assert.equal(lead({ query: '초등학교 3학년 수학 1~2단원 성취수준' }), titles[2]);
  // A middle-school title without a printed year is neither preferred nor demoted.
  assert.equal(metadataRelevance({ id: '1', title: '(중)성취수준(과학)' }, searchAchievementInputSchema.parse({ grade: '중2', subject: '과학' })), metadataRelevance({ id: '1', title: '(중)성취수준(과학)' }, searchAchievementInputSchema.parse({ grade: '중학교', subject: '과학' })));
});

test('numbered and parenthesized course codes are recognized in metadata', async () => {
  for (const code of ['[10통과1-01-01]', '[10한사1-01-01]', '[9사(지리)01-01]', '[9과05-01]', '[12미적Ⅰ-01-01]', '[12심회Ⅱ01-01]', '[12영II-01-01]']) {
    const search = createAchievementSearch({ references: { issue: () => 'ref' }, registry: [],
      search: async () => ({ items: [{ id: '1', title: `성취기준 ${code} 자료`, content: '', url: null, category: null }], pagination: { hasNextPage: false }, warnings: [] }),
      resolveResource: async resource => ({ resource, attachments: [], warnings: [] }) });
    assert.equal((await search(searchAchievementInputSchema.parse({ query: '성취기준' }))).results[0].codeHint, code);
  }
});
