/**
 * Bounds for reading one official document, shared by the server and its Worker.
 * Measured on 2026-12-22 with every board document: the largest PDF is 79.3 MiB, the largest extraction
 * 6.4M characters, and the slowest read 32 seconds, all inside the Worker's 256 MiB heap.
 */
const MiB = 1024 * 1024;
export const MAX_DOWNLOAD_BYTES = 96 * MiB;
/** Every resource with a larger HWP also publishes a PDF, and HWP must be decompressed in memory. */
const MAX_HWP_BYTES = 10 * MiB;
export const maxDocumentBytes = (format: string): number => format === "pdf" ? MAX_DOWNLOAD_BYTES : MAX_HWP_BYTES;
export const describeLimit = (format: string): string => `${maxDocumentBytes(format) / MiB}MiB`;
export const MAX_WORKER_OUTPUT_CHARS = 8_000_000;
/** Below the 60-second request timeout that MCP clients commonly use. */
export const WORKER_TIMEOUT_MS = 50_000;
export const DOCUMENT_DOWNLOAD_TIMEOUT_MS = 25_000;
