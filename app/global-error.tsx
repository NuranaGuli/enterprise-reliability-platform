"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[CyberKey] Root layout crashed:", error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ background: "#09090f", color: "#e8e8f0", fontFamily: "sans-serif" }}>
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            style={{
              maxWidth: "28rem",
              width: "100%",
              borderRadius: "1rem",
              padding: "2rem",
              textAlign: "center",
              background: "#1a1a26",
              border: "1px solid #2a2a3d",
            }}
          >
            <div style={{ fontSize: "2.25rem", marginBottom: "1rem" }}>💥</div>
            <h1 style={{ fontSize: "1.125rem", fontWeight: 700, marginBottom: "0.5rem" }}>
              CyberKey hit a critical error
            </h1>
            <p style={{ fontSize: "0.875rem", color: "#6b6b8a", marginBottom: "1.5rem" }}>
              The application failed to load. Try refreshing the page.
            </p>
            <button
              onClick={reset}
              style={{
                padding: "0.625rem 1.25rem",
                borderRadius: "0.5rem",
                fontSize: "0.875rem",
                fontWeight: 700,
                color: "#fff",
                background: "#7c3aed",
                border: "none",
                cursor: "pointer",
              }}
            >
              Reload
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
