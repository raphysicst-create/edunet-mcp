import type { AchievementRecord, DeliveredRecord, EvidenceSpan } from "./contracts.js";

const collapsed = (value: string): string => value.trim().replace(/\s+/g, " ");

/**
 * Remove only repetition; every raw value, quotation and location stays on its field.
 * - sourceHash equal to the document hash is already stated once as source.contentHash.
 *   A different hash is kept so the read boundary can still reject it.
 * - normalized is kept only when it differs from raw by more than whitespace.
 * - record evidence keeps only spans that no field cites.
 * Applying it twice changes nothing, so the Worker and the reader can both call it.
 */
export function compactRecord(record: AchievementRecord | DeliveredRecord, contentHash: string | undefined): DeliveredRecord {
  const span = (value: EvidenceSpan): EvidenceSpan => {
    if (value.sourceHash === undefined || value.sourceHash !== contentHash) return value;
    const {sourceHash: _same, ...rest} = value;
    return rest;
  };
  const output: Record<string, unknown> = {};
  const cited = new Set<string>();
  for (const [name, value] of Object.entries(record)) {
    if (name === "evidence" || value === undefined) continue;
    if (typeof value !== "object" || !("evidence" in value)) { output[name] = value; continue; }
    const field: Record<string, unknown> = {...value, evidence: value.evidence.map(item => {
      const compact = span(item);
      cited.add(JSON.stringify(compact));
      return compact;
    })};
    const raw = "rawLabel" in value ? value.rawLabel : value.raw;
    for (const key of ["normalized", "normalizedLabel"]) if (field[key] === raw || field[key] === collapsed(raw)) delete field[key];
    output[name] = field;
  }
  const rest = (record.evidence ?? []).map(span).filter(item => !cited.has(JSON.stringify(item)));
  if (rest.length) output.evidence = rest;
  return output as DeliveredRecord;
}
