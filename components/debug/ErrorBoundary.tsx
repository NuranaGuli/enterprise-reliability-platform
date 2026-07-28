"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { reportError } from "@/lib/debug/errorTracking";

interface ErrorBoundaryProps {
  children: ReactNode;

  sectionName: string;
  fallback?: (error: Error, reset: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    reportError(error, {
      source: "ErrorBoundary",
      section: this.props.sectionName,
      componentStack: errorInfo.componentStack,
    });
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    const { children, sectionName, fallback } = this.props;

    if (error) {
      if (fallback) {
        return fallback(error, this.reset);
      }

      return (
        <div
          className="rounded-xl p-6 text-center"
          style={{ background: "var(--gk-panel)", border: "1px solid var(--gk-red, #ef4444)" }}
        >
          <p className="text-sm font-bold text-white mb-1">
            ⚠️ {sectionName} is temporarily unavailable
          </p>
          <p className="text-xs mb-4" style={{ color: "var(--gk-muted)" }}>
            {error.message || "Something went wrong rendering this section."}
          </p>
          <button
            onClick={this.reset}
            className="px-4 py-2 rounded-lg text-xs font-bold text-white"
            style={{ background: "var(--gk-accent)" }}
          >
            Retry
          </button>
        </div>
      );
    }

    return children;
  }
}
