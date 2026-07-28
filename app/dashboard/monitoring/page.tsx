"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import GlobalNav from "@/components/GlobalNav";
import { logger, type LogEntry } from "@/lib/debug/logger";
import { getRecentErrors, subscribeToErrors, type ErrorReport } from "@/lib/debug/errorTracking";
import { getRecentPerformanceRecords, getMemorySnapshot, type PerformanceRecord, type MemorySnapshot } from "@/lib/debug/performance";
import { getRecentNetworkRequests, debugFetch, type NetworkLogEntry } from "@/lib/debug/networkDebug";

const LEVEL_COLOR: Record<LogEntry["level"], string> = {
  debug: "#6b6b8a",
  info: "#60a5fa",
  warn: "#fbbf24",
  error: "#f87171",
};

interface HealthStatus {
  status: "healthy" | "unhealthy" | "checking";
  latencyMs?: number;
  error?: string;
}


export default function MonitoringDashboard() {
  const [logs, setLogs] = useState<LogEntry[]>(() => logger.getRecent());
  const [errors, setErrors] = useState<ErrorReport[]>(() => getRecentErrors());
  const [perfRecords, setPerfRecords] = useState<PerformanceRecord[]>([]);
  const [networkRequests, setNetworkRequests] = useState<NetworkLogEntry[]>([]);
  const [memory, setMemory] = useState<MemorySnapshot | null>(null);
  const [health, setHealth] = useState<HealthStatus>({ status: "checking" });

  useEffect(() => {
    const unsubLogs = logger.subscribe(() => setLogs(logger.getRecent()));
    const unsubErrors = subscribeToErrors(() => setErrors(getRecentErrors()));

    const interval = setInterval(() => {
      setPerfRecords(getRecentPerformanceRecords());
      setNetworkRequests(getRecentNetworkRequests());
      setMemory(getMemorySnapshot());
    }, 2000);

    const checkHealth = async () => {
      try {
        const res = await debugFetch("/api/health", { label: "health:check" });
        const body = await res.json();
        setHealth({
          status: body.status,
          latencyMs: body.checks?.database?.latencyMs,
          error: body.checks?.database?.error,
        });
      } catch {
        setHealth({ status: "unhealthy", error: "Health endpoint unreachable" });
      }
    };
    checkHealth();
    const healthInterval = setInterval(checkHealth, 15000);

    return () => {
      unsubLogs();
      unsubErrors();
      clearInterval(interval);
      clearInterval(healthInterval);
    };
  }, []);

  const errorCount = errors.length;
  const slowOps = perfRecords.filter((r) => r.slow).length;
  const failedRequests = networkRequests.filter((r) => !r.ok).length;

  return (
    <div className="min-h-screen" style={{ background: "var(--gk-void)" }}>
      <GlobalNav />

      <main className="max-w-7xl mx-auto px-6 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-2xl font-black text-white"> Reliability Monitoring</h1>
            <p className="text-sm mt-1" style={{ color: "var(--gk-muted)" }}>
              Live debugging, error tracking, and performance metrics for this session
            </p>
          </div>
          <Link
            href="/dashboard"
            className="px-4 py-2 rounded-lg text-sm font-semibold"
            style={{ border: "1px solid var(--gk-border)", color: "var(--gk-muted)" }}
          >
            ← Back to Dashboard
          </Link>
        </div>

        {/* Health / KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
          <div
            className="rounded-xl p-5"
            style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
          >
            <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--gk-muted)" }}>
              Database (Neon)
            </p>
            <p
              className="text-lg font-black"
              style={{
                color:
                  health.status === "healthy"
                    ? "#4ade80"
                    : health.status === "unhealthy"
                    ? "#f87171"
                    : "var(--gk-muted)",
              }}
            >
              {health.status === "checking" ? "Checking…" : health.status === "healthy" ? "● Healthy" : "● Down"}
            </p>
            {health.latencyMs !== undefined && (
              <p className="text-xs mt-1" style={{ color: "var(--gk-muted)" }}>
                {health.latencyMs}ms latency
              </p>
            )}
          </div>

          <div
            className="rounded-xl p-5"
            style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
          >
            <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--gk-muted)" }}>
              Errors (session)
            </p>
            <p className="text-lg font-black" style={{ color: errorCount > 0 ? "#f87171" : "#4ade80" }}>
              {errorCount}
            </p>
          </div>

          <div
            className="rounded-xl p-5"
            style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
          >
            <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--gk-muted)" }}>
              Slow Operations
            </p>
            <p className="text-lg font-black" style={{ color: slowOps > 0 ? "#fbbf24" : "#4ade80" }}>
              {slowOps} <span className="text-xs font-normal" style={{ color: "var(--gk-muted)" }}>/ {perfRecords.length}</span>
            </p>
          </div>

          <div
            className="rounded-xl p-5"
            style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
          >
            <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--gk-muted)" }}>
              Memory (JS heap)
            </p>
            <p className="text-lg font-black text-white">
              {memory?.supported ? `${memory.usedMB} MB` : "n/a"}
            </p>
            <p className="text-xs mt-1" style={{ color: "var(--gk-muted)" }}>
              {memory?.supported ? `of ${memory.limitMB} MB limit` : "Chromium-only API"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-10">
          {/* Recent errors */}
          <section>
            <h2 className="text-lg font-bold text-white mb-4">Recent Errors</h2>
            <div
              className="rounded-xl p-4 max-h-80 overflow-y-auto"
              style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
            >
              {errors.length === 0 ? (
                <p className="text-sm text-center py-6" style={{ color: "var(--gk-muted)" }}>
                  No errors reported this session. 
                </p>
              ) : (
                <div className="space-y-2">
                  {[...errors].reverse().map((err, i) => (
                    <div key={i} className="text-xs p-2 rounded-lg" style={{ background: "var(--gk-void)" }}>
                      <p className="font-bold" style={{ color: "#f87171" }}>{err.message}</p>
                      <p style={{ color: "var(--gk-muted)" }}>
                        {new Date(err.timestamp).toLocaleTimeString()}
                        {err.context?.source ? ` · ${String(err.context.source)}` : ""}
                        {err.context?.section ? ` · ${String(err.context.section)}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Network requests */}
          <section>
            <h2 className="text-lg font-bold text-white mb-4">
              🌐 Network Activity {failedRequests > 0 && <span style={{ color: "#f87171" }}>({failedRequests} failed)</span>}
            </h2>
            <div
              className="rounded-xl p-4 max-h-80 overflow-y-auto"
              style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
            >
              {networkRequests.length === 0 ? (
                <p className="text-sm text-center py-6" style={{ color: "var(--gk-muted)" }}>
                  No requests recorded yet.
                </p>
              ) : (
                <div className="space-y-1">
                  {[...networkRequests].reverse().map((req, i) => (
                    <div key={i} className="flex items-center justify-between text-xs p-2 rounded-lg" style={{ background: "var(--gk-void)" }}>
                      <span className="font-mono" style={{ color: req.ok ? "var(--gk-muted)" : "#f87171" }}>
                        {req.method} {req.url}
                      </span>
                      <span style={{ color: req.ok ? "#4ade80" : "#f87171" }}>
                        {req.status ?? "ERR"} · {req.durationMs}ms
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Log stream */}
        <section>
          <h2 className="text-lg font-bold text-white mb-4">Debug Log Stream</h2>
          <div
            className="rounded-xl p-4 max-h-96 overflow-y-auto font-mono text-xs"
            style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
          >
            {logs.length === 0 ? (
              <p className="text-center py-6" style={{ color: "var(--gk-muted)" }}>No log entries yet.</p>
            ) : (
              [...logs].reverse().map((entry, i) => (
                <div key={i} className="py-1" style={{ borderBottom: "1px solid rgba(42,42,61,0.4)" }}>
                  <span style={{ color: "var(--gk-muted)" }}>
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>{" "}
                  <span className="font-bold" style={{ color: LEVEL_COLOR[entry.level] }}>
                    [{entry.level.toUpperCase()}]
                  </span>{" "}
                  <span className="text-white">{entry.message}</span>
                  {entry.context && (
                    <span style={{ color: "var(--gk-muted)" }}> {JSON.stringify(entry.context)}</span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
