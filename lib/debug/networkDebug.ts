import { logger } from "./logger";
import { measureAsync } from "./performance";
import { reportError } from "./errorTracking";

interface DebugFetchOptions extends RequestInit {
  label?: string;
  slowThresholdMs?: number;
}

export interface NetworkLogEntry {
  url: string;
  method: string;
  status: number | null;
  ok: boolean;
  durationMs: number;
  timestamp: string;
  error?: string;
}

const RECENT_LIMIT = 100;
const recentRequests: NetworkLogEntry[] = [];

function recordRequest(entry: NetworkLogEntry) {
  recentRequests.push(entry);
  if (recentRequests.length > RECENT_LIMIT) {
    recentRequests.shift();
  }
}

export async function debugFetch(
  input: RequestInfo | URL,
  options: DebugFetchOptions = {},
): Promise<Response> {
  const { label, slowThresholdMs, ...fetchOptions } = options;
  const url = typeof input === "string" ? input : input.toString();
  const method = fetchOptions.method ?? "GET";
  const opName = label ?? `${method} ${url}`;

  const start = performance.now();

  try {
    const response = await measureAsync(opName, () => fetch(input, fetchOptions));
    const durationMs = performance.now() - start;

    recordRequest({
      url,
      method,
      status: response.status,
      ok: response.ok,
      durationMs: Math.round(durationMs),
      timestamp: new Date().toISOString(),
    });

    if (!response.ok) {
      logger.warn(`Non-OK response from ${opName}`, {
        status: response.status,
        durationMs: Math.round(durationMs),
      });
    }

    if (slowThresholdMs && durationMs > slowThresholdMs) {
      logger.warn(`${opName} exceeded custom slow threshold`, {
        durationMs: Math.round(durationMs),
        slowThresholdMs,
      });
    }

    return response;
  } catch (err) {
    const durationMs = performance.now() - start;
    const message = err instanceof Error ? err.message : "Unknown network error";

    recordRequest({
      url,
      method,
      status: null,
      ok: false,
      durationMs: Math.round(durationMs),
      timestamp: new Date().toISOString(),
      error: message,
    });

    reportError(err, { source: "network", url, method });
    throw err;
  }
}

export function getRecentNetworkRequests(limit = RECENT_LIMIT): NetworkLogEntry[] {
  return recentRequests.slice(-limit);
}
