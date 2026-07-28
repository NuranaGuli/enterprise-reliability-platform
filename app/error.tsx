"use client";

import { useEffect } from "react";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[CyberKey] Unhandled route error:", error);
  }, [error]);

  return (
    <div
      className="min-h-screen flex items-center justify-center px-4"
      style={{ background: "var(--gk-void)" }}
    >
      <div
        className="w-full max-w-md rounded-2xl p-8 text-center"
        style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-border)" }}
      >
        <div className="text-4xl mb-4">⚠️</div>
        <h1 className="text-lg font-bold text-white mb-2">
          Something went wrong
        </h1>
        <p className="text-sm mb-6" style={{ color: "var(--gk-muted)" }}>
          {error.message || "An unexpected error occurred while loading this page."}
        </p>
        <button
          onClick={reset}
          className="px-5 py-2.5 rounded-lg text-sm font-bold text-white"
          style={{ background: "var(--gk-accent)" }}
        >
          Try again
        </button>
      </div>
    </div>
  );
}
