/**
 * Short-lived reuse of one extracted document, so paging and follow-up codes do not download and parse it again.
 * Memory only: nothing is written to disk and every entry is released after its lifetime.
 * Verify: npm run build && node --test tests/document-cache.test.mjs
 */
import { EdunetError } from "../errors.js";
import type { WorkerResult } from "./contracts.js";

export interface ExtractedDocument {result: WorkerResult; retrievedAt: string}
type Load = (signal: AbortSignal) => Promise<WorkerResult>;
export interface DocumentCache {get(key: string, load: Load, signal?: AbortSignal): Promise<ExtractedDocument>}
export interface DocumentCacheOptions {ttlMs?: number; maxChars?: number; now?: () => number}
interface Entry {document: ExtractedDocument; chars: number; expires: number; timer: NodeJS.Timeout}
interface Job {promise: Promise<ExtractedDocument>; controller: AbortController; waiters: number}

/** Failures and partial downloads are always retried; only a completely read file is worth keeping. */
const reusable = (result: WorkerResult): boolean => !!result.contentHash && result.attachment?.downloadStatus === "downloaded"
  && ["verified_extraction", "metadata_only", "no_text"].includes(result.status);

function waitFor<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = (): void => reject(new EdunetError("ABORTED"));
    if (signal.aborted) abort(); else signal.addEventListener("abort", abort, {once: true});
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/** The default lifetime equals that of a signed reference. Two of the largest documents fit in maxChars. */
export function createDocumentCache({ttlMs = 15 * 60_000, maxChars = 16_000_000, now = Date.now}: DocumentCacheOptions = {}): DocumentCache {
  const entries = new Map<string, Entry>(), jobs = new Map<string, Job>();
  function drop(key: string): void {
    clearTimeout(entries.get(key)?.timer);
    entries.delete(key);
  }
  function keep(key: string, document: ExtractedDocument): void {
    const chars = JSON.stringify(document.result).length;
    if (chars > maxChars) return;
    drop(key);
    // Map order is least recently used first.
    let total = chars;
    for (const entry of entries.values()) total += entry.chars;
    for (const [oldest, entry] of entries) {
      if (total <= maxChars) break;
      total -= entry.chars;
      drop(oldest);
    }
    entries.set(key, {document, chars, expires: now() + ttlMs, timer: setTimeout(() => drop(key), ttlMs).unref()});
  }
  function start(key: string, load: Load): Job {
    const controller = new AbortController();
    const job: Job = {controller, waiters: 0, promise: load(controller.signal).then(result => {
      const document = {result, retrievedAt: new Date(now()).toISOString()};
      if (reusable(result)) keep(key, document);
      return document;
    }).finally(() => {if (jobs.get(key) === job) jobs.delete(key);})};
    job.promise.catch(() => {}); // Every waiter may already have been cancelled.
    jobs.set(key, job);
    return job;
  }
  return {async get(key, load, signal) {
    if (signal?.aborted) throw new EdunetError("ABORTED");
    const entry = entries.get(key);
    if (entry && entry.expires > now()) {
      entries.delete(key);
      entries.set(key, entry);
      return entry.document;
    }
    drop(key);
    // Parallel requests for one document share a single Worker; it stops only when nobody waits for it.
    const job = jobs.get(key) ?? start(key, load);
    job.waiters++;
    try {return await waitFor(job.promise, signal);}
    finally {
      if (--job.waiters === 0 && jobs.get(key) === job) {
        jobs.delete(key);
        job.controller.abort();
      }
    }
  }};
}
