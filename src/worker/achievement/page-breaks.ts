/**
 * Reassemble level tables that a PDF page break cut in two.
 * A standard that continues on the next page leaves rows without a code at the top of that page's table.
 * Verify: npm run build && node --test tests/page-breaks.test.mjs
 */
import type { RawBlock } from "../intermediate/blocks.js";
import { tableRows } from "../intermediate/tables.js";

/** A cell whose text may go on at the top of the next page. */
export interface TableCell extends RawBlock {continuations?: RawBlock[]}
export type TableRow = Map<number, TableCell>;
export interface LogicalTable {
  rows: TableRow[];
  /** Rows printed on a later page than the code they belong to. */
  joined: Set<TableRow>;
  /** Rows at the top of the page that could not be tied to one standard with certainty. */
  unresolvedRows: number;
}
export interface TableRules {isHeader: (row: TableRow) => boolean; hasCode: (text: string) => boolean}
interface Open {table: LogicalTable; header: TableRow; page: number}

const [STANDARD, LEVEL, DESCRIPTION] = [1, 2, 3];
const labelOf = (row: TableRow): string => row.get(LEVEL)?.text.trim() ?? "";
/** A, B, C … without a gap, a repetition or another notation. */
const completeRun = (labels: string[]): boolean => labels.length > 0 && labels.length <= 5 && labels.every((label, index) => label === "ABCDE"[index]);

/**
 * Rows above the first code that share one standard cell. Undefined when they could own that code or start a
 * standard of their own, or when a later row has no code either, which means the cells were not read reliably.
 */
function pageTail(body: TableRow[], {hasCode, isHeader}: TableRules): TableRow[] | undefined {
  const first = body[0]?.get(STANDARD);
  if (!first || hasCode(first.text)) return [];
  const end = body.findIndex(row => row.get(STANDARD) !== first);
  const rows = end < 0 ? body : body.slice(0, end), rest = body.slice(rows.length);
  if (labelOf(rows[0]!) === "A" || rest[0] && labelOf(rest[0]) !== "A") return undefined;
  return rest.every(row => isHeader(row) || hasCode(row.get(STANDARD)?.text ?? "")) ? rows : undefined;
}

/** A page can also continue the table without printing the header again. Every row must then have the header's exact shape. */
function continuesWithoutHeader(rows: TableRow[], {hasCode}: TableRules): boolean {
  const groups = new Map<TableCell, string[]>();
  for (const [index, row] of rows.entries()) {
    const standard = row.get(STANDARD);
    if (row.size !== 3 || !standard || !row.get(DESCRIPTION)?.text.trim() || [...row.values()].some(cell => (cell.columnSpan ?? 1) !== 1)) return false;
    if (index > 0 && !labelOf(row)) return false;
    groups.set(standard, [...(groups.get(standard) ?? []), labelOf(row)]);
  }
  return [...groups].every(([standard, labels], index) => hasCode(standard.text) ? completeRun(labels) : index === 0);
}

/** Tie the tail to the last standard of the previous page only when its levels continue exactly where that page stopped. */
function attach(target: LogicalTable, tail: TableRow[], {hasCode}: TableRules): boolean {
  const last = target.rows.at(-1)!, standard = last.get(STANDARD);
  if (!standard || !hasCode(standard.text)) return false;
  const cut = labelOf(tail[0]!) ? undefined : tail[0]!.get(DESCRIPTION);
  const labelled = labelOf(tail[0]!) ? tail : tail.slice(1);
  if (!completeRun([...target.rows.filter(row => row.get(STANDARD) === standard).map(labelOf), ...labelled.map(labelOf)])) return false;
  const extend = (cell: TableCell | undefined, column: number, rest: RawBlock | undefined): void => {
    if (!cell || !rest?.text.trim()) return;
    const whole = {...cell, continuations: [...(cell.continuations ?? []), rest]};
    for (const row of target.rows) if (row.get(column) === cell) row.set(column, whole);
  };
  extend(last.get(DESCRIPTION), DESCRIPTION, cut);
  extend(standard, STANDARD, tail[0]!.get(STANDARD));
  for (const row of labelled) {
    const joined: TableRow = new Map(row).set(STANDARD, last.get(STANDARD)!);
    target.rows.push(joined);
    target.joined.add(joined);
  }
  return true;
}

/** Tables by number. Only page furniture (paragraphs) may stand between two parts of one table; HWP tables have no page and stay as they are. */
export function logicalTables(blocks: RawBlock[], rules: TableRules): Map<number, LogicalTable> {
  const cells = new Map<number, RawBlock[]>();
  for (const block of blocks) {
    const table = block.kind === "table_cell" ? block.location.table : undefined;
    if (table === undefined) continue;
    const group = cells.get(table);
    if (group) group.push(block); else cells.set(table, [block]);
  }
  const tables = new Map<number, LogicalTable>();
  let open: Open | undefined;
  for (const block of blocks) {
    if (block.kind === "heading") open = undefined;
    const number = block.kind === "table_cell" ? block.location.table : undefined;
    if (number === undefined || tables.has(number)) continue;
    const rows: TableRow[] = [...tableRows(cells.get(number)!).values()];
    const table: LogicalTable = {rows, joined: new Set(), unresolvedRows: 0};
    tables.set(number, table);
    const page = block.location.page, previous = open;
    open = undefined;
    if (page === undefined || !rows[0]) continue;
    const follows = previous !== undefined && page === previous.page + 1;
    const header = rules.isHeader(rows[0]) ? rows[0] : follows && continuesWithoutHeader(rows, rules) ? previous.header : undefined;
    if (!header) continue;
    const body = header === rows[0] ? rows.slice(1) : rows;
    const tail = pageTail(body, rules);
    if (!tail) continue;
    const attached = tail.length > 0 && follows && attach(previous.table, tail, rules);
    if (!attached) table.unresolvedRows = tail.length;
    table.rows = [header, ...body.slice(tail.length)];
    open = {table: attached && tail.length === body.length ? previous.table : table, header, page};
  }
  return tables;
}
