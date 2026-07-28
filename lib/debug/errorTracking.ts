import { logger } from "./logger";

export interface ErrorReport {
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
  timestamp: string;
  url?: string;
}

const RECENT_LIMIT = 100;
const recentErrors: ErrorReport[] = [];

type ErrorSubscriber = (report: ErrorReport) => void;
const subscribers = new Set<ErrorSubscriber>();

export function reportError(error: unknown, context?: Record<string, unknown>): ErrorReport {
  const err = error instanceof Error ? error : new Error(String(error));

  const report: ErrorReport = {
    message: err.message,
    stack: err.stack,
    context,
    timestamp: new Date().toISOString(),
    url: typeof window !== "undefined" ? window.location.href : undefined,
  };

  recentErrors.push(report);
  if (recentErrors.length > RECENT_LIMIT) {
    recentErrors.shift();
  }

  subscribers.forEach((sub) => sub(report));

  logger.error(report.message, { ...context, stack: err.stack });



  return report;
}

export function getRecentErrors(limit = RECENT_LIMIT): ErrorReport[] {
  return recentErrors.slice(-limit);
}

export function subscribeToErrors(fn: ErrorSubscriber): () => void {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

export function clearErrors() {
  recentErrors.length = 0;
}
