import type { WorkerResult } from "../achievement/contracts.js";
import { MAX_WORKER_OUTPUT_CHARS } from "../achievement/document-limits.js";

/** Keep the extracted levels of an unusually large document by leaving out raw text, which readers need only without levels. */
export function fitWorkerOutput(output: WorkerResult, mode: unknown, maxChars = MAX_WORKER_OUTPUT_CHARS): WorkerResult {
  const fits = (value: WorkerResult): boolean => JSON.stringify(value).length <= maxChars;
  if (fits(output)) return output;
  if (mode === "achievement" && output.records.length) {
    const reduced: WorkerResult = {...output, rawBlocks: [], warnings: [...output.warnings, {code: "RAW_BLOCKS_OMITTED", message: "문서가 커서 원문 블록은 생략하고 추출한 레코드만 제공합니다. 원문 전체는 원문 링크에서 확인하세요."}]};
    if (fits(reduced)) return reduced;
  }
  return {status: "parse_failed", records: [], warnings: [{code: "WORKER_OUTPUT_TOO_LARGE", message: "문서 추출 결과가 Worker 응답 제한을 초과했습니다."}], visualContentInterpreted: false, documentExtractionComplete: false};
}
