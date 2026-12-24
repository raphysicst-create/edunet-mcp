import type { EvidenceSpan, FieldValue } from "../../achievement/contracts.js";
import type { RawBlock } from "../intermediate/blocks.js";
import type { TableCell } from "./page-breaks.js";

export function evidence(block: RawBlock, sourceHash: string, raw = block.text): EvidenceSpan {
  const start = block.text.indexOf(raw);
  if (start < 0) throw new Error("Evidence must be an exact source substring");
  return {
    quote: raw,
    location: { ...block.location, charStart: start, charEnd: start + raw.length },
    sourceHash,
  };
}

export function field(block: RawBlock, sourceHash: string, raw = block.text): FieldValue {
  return { raw, normalized: raw.trim().replace(/\s+/g, " "), evidence: [evidence(block, sourceHash, raw)] };
}

/** Text that runs over a page break keeps one exact quote per page; raw joins them like any other line break. */
export function continuedField(cell: TableCell, sourceHash: string, raw = cell.text): FieldValue {
  const parts = [...(raw.trim() ? [field(cell, sourceHash, raw)] : []), ...(cell.continuations ?? []).map(block => field(block, sourceHash))];
  const text = parts.map(part => part.raw).join("\n");
  return { raw: text, normalized: text.trim().replace(/\s+/g, " "), evidence: parts.flatMap(part => part.evidence) };
}

export function uniqueEvidence(spans: EvidenceSpan[]): EvidenceSpan[] {
  const seen = new Set<string>();
  return spans.filter(span => {
    const key = JSON.stringify(span);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
