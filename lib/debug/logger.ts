export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  [key: string]: unknown;
}

export interface LogEntry {
  level: LogLevel;
  message: string;
  context?: LogContext;
  timestamp: string;
}

const LOG_LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const isProd = process.env.NODE_ENV === "production";

const MIN_CONSOLE_LEVEL: LogLevel = isProd ? "warn" : "debug";

const RING_BUFFER_SIZE = 200;
const ringBuffer: LogEntry[] = [];

type LogSubscriber = (entry: LogEntry) => void;
const subscribers = new Set<LogSubscriber>();

function record(entry: LogEntry) {
  ringBuffer.push(entry);
  if (ringBuffer.length > RING_BUFFER_SIZE) {
    ringBuffer.shift();
  }
  subscribers.forEach((sub) => sub(entry));
}

function shouldPrint(level: LogLevel): boolean {
  return LOG_LEVEL_ORDER[level] >= LOG_LEVEL_ORDER[MIN_CONSOLE_LEVEL];
}

function emit(level: LogLevel, message: string, context?: LogContext) {
  const entry: LogEntry = {
    level,
    message,
    context,
    timestamp: new Date().toISOString(),
  };

  record(entry);

  if (!shouldPrint(level)) return;

  const prefix = `[CyberKey:${level.toUpperCase()}]`;
  const consoleMethod =
    level === "error" ? console.error : level === "warn" ? console.warn : console.log;

  if (context) {
    consoleMethod(prefix, message, context);
  } else {
    consoleMethod(prefix, message);
  }
}

export const logger = {
  debug: (message: string, context?: LogContext) => emit("debug", message, context),
  info: (message: string, context?: LogContext) => emit("info", message, context),
  warn: (message: string, context?: LogContext) => emit("warn", message, context),
  error: (message: string, context?: LogContext) => emit("error", message, context),

  /** Returns a snapshot of the most recent log entries — used by the monitoring dashboard. */
  getRecent(limit = RING_BUFFER_SIZE): LogEntry[] {
    return ringBuffer.slice(-limit);
  },

  
  subscribe(fn: LogSubscriber): () => void {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  },

  clear() {
    ringBuffer.length = 0;
  },
};
