import { logger } from "./logger";


const SLOW_OPERATION_THRESHOLD_MS = 1000;

export interface PerformanceRecord {
  name: string;
  durationMs: number;
  timestamp: string;
  slow: boolean;
}

const RECENT_LIMIT = 100;
const recentRecords: PerformanceRecord[] = [];

function recordMeasurement(name: string, durationMs: number) {
  const record: PerformanceRecord = {
    name,
    durationMs: Math.round(durationMs * 100) / 100,
    timestamp: new Date().toISOString(),
    slow: durationMs > SLOW_OPERATION_THRESHOLD_MS,
  };

  recentRecords.push(record);
  if (recentRecords.length > RECENT_LIMIT) {
    recentRecords.shift();
  }

  if (record.slow) {
    logger.warn(`Slow operation detected: ${name}`, {
      durationMs: record.durationMs,
      thresholdMs: SLOW_OPERATION_THRESHOLD_MS,
    });
  } else {
    logger.debug(`Operation timed: ${name}`, { durationMs: record.durationMs });
  }

  return record;
}

export async function measureAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    recordMeasurement(name, performance.now() - start);
  }
}


export function measureSync<T>(name: string, fn: () => T): T {
  const start = performance.now();
  try {
    return fn();
  } finally {
    recordMeasurement(name, performance.now() - start);
  }
}

export function getRecentPerformanceRecords(limit = RECENT_LIMIT): PerformanceRecord[] {
  return recentRecords.slice(-limit);
}

export interface MemorySnapshot {
  usedMB: number | null;
  totalMB: number | null;
  limitMB: number | null;
  supported: boolean;
}

export function getMemorySnapshot(): MemorySnapshot {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number };
  };

  if (!perf.memory) {
    return { usedMB: null, totalMB: null, limitMB: null, supported: false };
  }

  const toMB = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;

  return {
    usedMB: toMB(perf.memory.usedJSHeapSize),
    totalMB: toMB(perf.memory.totalJSHeapSize),
    limitMB: toMB(perf.memory.jsHeapSizeLimit),
    supported: true,
  };
}
