/** Teacher-style grade and subject spellings, compared as scopes and never written into extracted fields. */
export type School = "초등학교" | "중학교" | "고등학교";
interface SchoolTerm {school: School; first: number; years: number; name: RegExp; short: string}
// Absolute school years let one overlap test cover 초3 ⊂ 3~4학년군 and 중2 ⊂ 중학교.
const schools: readonly SchoolTerm[] = [
  {school: "초등학교", first: 1, years: 6, name: /초등|\(초\)/, short: "초"},
  // 초·중등 covers every school, so it must not select 중학교.
  {school: "중학교", first: 7, years: 3, name: /중학|(?<![가-힣])(?<!초\s*[·ㆍ‧・.,]\s*)중등(?!교사|\s*임용)|\(중\)/, short: "중"},
  {school: "고등학교", first: 10, years: 3, name: /고등|고교|\(고\)/, short: "고"},
];
const shortGrade = (term: SchoolTerm): RegExp => new RegExp(`(?<![가-힣A-Za-z0-9])${term.short}\\s*([1-${term.years}])(?!\\d)`, "u");
const normalize = (value: string): string => value.normalize("NFC").replace(/\s+/g, " ").trim();

/** 중2, 고1, 초3 and full school names. The first school in school order wins, as in earlier releases. */
export function schoolOf(value: string | undefined): School | undefined {
  if (!value) return undefined;
  const text = normalize(value);
  return schools.find(term => term.name.test(text) || shortGrade(term).test(text))?.school
    // Only elementary school has a fourth year or above, and only 중학교 groups all three years.
    ?? (/(?<!\d)[4-6]\s*학년/.test(text) ? "초등학교" : /(?<!\d)1\s*[~∼～-]\s*3\s*학년군/.test(text) ? "중학교" : undefined);
}

/** The explicit school years named by one grade label, or undefined when it is ambiguous. */
function gradeYears(value: string): {first: number; last: number} | undefined {
  const text = normalize(value);
  const combined = /([초중고])(?:\s*[·ㆍ‧・,/]\s*중)?\s*[·ㆍ‧・,/]\s*([중고])(?:등)?학교/.exec(text);
  if (combined) {
    const [from, to] = [combined[1], combined[2]].map(short => schools.find(term => term.short === short)!);
    return from!.first < to!.first ? {first: from!.first, last: to!.first + to!.years - 1} : undefined;
  }
  const named = schools.filter(term => term.name.test(text) || shortGrade(term).test(text));
  if (named.length > 1) return undefined;
  const school = named[0]?.school ?? schoolOf(text);
  const term = schools.find(item => item.school === school);
  if (!term) return undefined;
  // 중1~중3 repeats the school letter; a bare hyphen (중2-1) names a semester, not a range.
  const compact = text.replace(/([~∼～])\s*[초중고](?=\s*[1-6])/g, "$1");
  const range = /(?<!\d)([1-6])\s*(?:학년)?\s*[~∼～]\s*([1-6])(?!\d)/.exec(compact) ?? /(?<!\d)([1-6])\s*[·ㆍ,-]\s*([1-6])\s*학년/.exec(compact);
  const single = shortGrade(term).exec(text) ?? /(?<!\d)([1-6])\s*학년/.exec(text);
  const first = Number(range?.[1] ?? single?.[1] ?? 1), last = Number(range?.[2] ?? single?.[1] ?? term.years);
  if (first > last || last > term.years) return undefined;
  // A two-item list such as 1·3학년 is not the range between them.
  if (range && /[·ㆍ,]/.test(range[0]) && last !== first + 1) return undefined;
  return {first: term.first + first - 1, last: term.first + last - 1};
}

/** The grade words inside a free-text query, without unit or page numbers that follow. */
export function namedGrade(query: string | undefined): string | undefined {
  return /(?<![가-힣])(?:초등학교|중학교|고등학교|초등|중등|고등|[초중고])\s*[1-6](?!\d)(?:\s*[~∼～-]\s*[1-6](?=\s*학년))?(?:\s*학년군?)?/.exec(normalize(query ?? ""))?.[0];
}

interface SourceField {raw: string; normalized?: string | undefined}
/** Exact spelling first, then overlap of explicitly named school years. */
export function gradeMatches(field: SourceField, requested: string): boolean {
  if (field.raw === requested || field.normalized === requested) return true;
  const wanted = gradeYears(requested), found = gradeYears(field.raw);
  return !!wanted && !!found && wanted.first <= found.last && found.first <= wanted.last;
}
const subjectKey = (value: string): string => canonicalSubject(value).replace(/[\s·ㆍ‧・()[\]]/g, "").normalize("NFKC"); // NFKC would turn ㆍ into another letter.
/** Spacing and middle dots are typography; different subject names never match. */
export function subjectMatches(field: SourceField, requested: string): boolean {
  return field.raw === requested || field.normalized === requested || subjectKey(field.raw) === subjectKey(requested);
}

const subjectAliases: Readonly<Record<string, string>> = {기가: "기술가정", 통과: "통합과학", 통사: "통합사회"};
/** Common staff-room abbreviations, accepted only as the complete subject name. */
export function canonicalSubject(value: string): string {
  const trimmed = value.trim();
  return Object.hasOwn(subjectAliases, trimmed) ? subjectAliases[trimmed]! : trimmed;
}
/** Remove grade words so they do not become a board title keyword. */
export function withoutGradeTerms(value: string): string {
  return schools.reduce((text, term) => text.replace(new RegExp(shortGrade(term).source, "gu"), " "), value)
    .replace(/초등학교|중학교|고등학교|초등|중등|고등|고교|(?<!\d)[1-6]\s*(?:[~∼～·ㆍ,-]\s*[1-6]\s*)?학년군?/g, " ").replace(/\s+/g, " ").trim();
}
