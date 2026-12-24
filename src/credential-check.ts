import { createHash } from "node:crypto";
import type { EdunetConfig } from "./config.js";
import type { ParsedEdunetResponse } from "./response.js";

/**
 * EDUNET answers a missing or wrong key with HTTP 200, responseType=success and
 * totalCount=0 (observed 2026-12-22), which is identical to a real empty result.
 * A zero is therefore trusted only after the same credential has returned at
 * least one hit, using one shared control search when none has been seen yet.
 */
export const CONTROL_QUERY = "광합성";
const TRUST_MS = 30 * 60_000;
export type CredentialState = "accepted" | "rejected" | "unknown";

interface Entry {acceptedAt?: number; pending?: Promise<CredentialState>}
// Injected transports in tests must not inherit the trust earned by another one.
const stores = new WeakMap<object, Map<string, Entry>>();

function entryFor(transport: object, config: EdunetConfig): Entry {
  let store = stores.get(transport);
  if (!store) stores.set(transport, store = new Map());
  const key = createHash("sha256").update(JSON.stringify([config.apiKey, config.domain])).digest("hex");
  let entry = store.get(key);
  if (!entry) store.set(key, entry = {});
  return entry;
}
const hasHits = (response: ParsedEdunetResponse): boolean => response.items.length > 0 || (response.totalCount ?? 0) > 0;

/** Every ordinary response with a hit renews trust, so working keys rarely need the control search. */
export function recordResponse(transport: object, config: EdunetConfig, response: ParsedEdunetResponse, now = Date.now()): void {
  if (hasHits(response)) entryFor(transport, config).acceptedAt = now;
}

/** Parallel zero-result searches share one control request; a failed control request proves nothing. */
export async function checkCredential(transport: object, config: EdunetConfig, control: () => Promise<ParsedEdunetResponse>, now = Date.now()): Promise<CredentialState> {
  const entry = entryFor(transport, config);
  if (entry.acceptedAt !== undefined && now - entry.acceptedAt < TRUST_MS) return "accepted";
  entry.pending ??= control().then((response): CredentialState => {
    recordResponse(transport, config, response);
    return hasHits(response) ? "accepted" : response.totalCount === 0 ? "rejected" : "unknown";
  }, (): CredentialState => "unknown").finally(() => { delete entry.pending; });
  return entry.pending;
}
