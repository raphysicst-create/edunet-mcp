/** Temporary, allowlisted remote MCP request diagnostics; never logs bodies or arguments.
 * Disable with EDUNET_MCP_DIAGNOSTIC_LOG=0 (also false/off, case-insensitive).
 * Remove this file and the diagnostic import/option/start/body calls in remote-http.ts.
 * Verify: npm test && npm run build:vercel
 */
import type { IncomingMessage, ServerResponse } from "node:http";

const MAX_STRING_LENGTH = 200;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const DISABLED_VALUES = new Set(["0", "false", "off"]);
const NO_DIAGNOSTIC = { recordBody(_body: string): void {} };

export interface DiagnosticLogOptions {
  enabled?: boolean;
  /** Receives one JSON line, including its trailing newline. */
  sink?: (line: string) => void | Promise<void>;
}

function cleanString(value: unknown): string | undefined {
  return typeof value === "string" ? value.replace(CONTROL_CHARACTERS, "").slice(0, MAX_STRING_LENGTH) : undefined;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function clientInfo(value: unknown): Record<string, unknown> | undefined {
  const info = object(value);
  if (!info) return undefined;
  return { name: cleanString(info.name), version: cleanString(info.version), title: cleanString(info.title) };
}

function rpcFields(value: unknown): Record<string, unknown> {
  const message = object(value);
  const params = object(message?.params);
  const meta = object(params?._meta);
  const initialize = message?.method === "initialize";
  return {
    method: cleanString(message?.method),
    hasId: message !== undefined && Object.hasOwn(message, "id"),
    protocolVersion: initialize ? cleanString(params?.protocolVersion) : undefined,
    clientInfo: initialize ? clientInfo(params?.clientInfo) : undefined,
    metaClientInfo: clientInfo(meta?.["io.modelcontextprotocol/clientInfo"]),
    metaProtocolVersion: cleanString(meta?.["io.modelcontextprotocol/protocolVersion"]),
    toolName: message?.method === "tools/call" ? cleanString(params?.name) : undefined,
  };
}

function requestFields(request: IncomingMessage): Record<string, unknown> {
  const header = (name: string): string | undefined => {
    const value = request.headers[name];
    return cleanString(Array.isArray(value) ? value.join(", ") : value);
  };
  let path: string | undefined;
  try { path = new URL(request.url ?? "/api/mcp", "http://localhost").pathname; } catch { /* No raw URL fallback. */ }
  return {
    httpMethod: cleanString(request.method), path: cleanString(path),
    xVercelForwardedFor: header("x-vercel-forwarded-for"),
    userAgent: header("user-agent"), accept: header("accept"), contentType: header("content-type"),
    origin: header("origin"), mcpProtocolVersionHeader: header("mcp-protocol-version"),
    hasAuthorization: request.headers.authorization !== undefined,
    hasCookie: request.headers.cookie !== undefined,
    hasMcpSessionId: request.headers["mcp-session-id"] !== undefined,
  };
}

function writeStdout(line: string): void {
  process.stdout.write(line);
}

/** Observes completion without touching response status, headers, body or request flow. */
export function createDiagnosticLog(request: IncomingMessage, response: ServerResponse, options: DiagnosticLogOptions = {}) {
  try {
    const enabled = options.enabled ?? !DISABLED_VALUES.has((process.env.EDUNET_MCP_DIAGNOSTIC_LOG ?? "").toLowerCase());
    if (!enabled) return NO_DIAGNOSTIC;
    const started = performance.now();
    const entry = { event: "mcp_diagnostic", time: new Date().toISOString(), ...requestFields(request) };
    const sink = options.sink ?? writeStdout;
    let written = false;
    const finish = (): void => {
      if (written) return;
      written = true;
      try {
        response.off("finish", finish);
        response.off("close", finish);
        const line = JSON.stringify({ ...entry, durationMs: performance.now() - started, status: response.statusCode }) + "\n";
        void Promise.resolve(sink(line)).catch(() => {});
      } catch { /* Diagnostics must never affect the response or expose raw values. */ }
    };
    response.once("finish", finish);
    response.once("close", finish);
    return {
      recordBody(body: string): void {
        try {
          if (written) return;
          const value: unknown = JSON.parse(body);
          Object.assign(entry, Array.isArray(value) ? { batch: value.map(rpcFields) } : rpcFields(value));
        } catch { /* Invalid JSON still gets HTTP-only diagnostics. */ }
      },
    };
  } catch {
    return NO_DIAGNOSTIC;
  }
}
