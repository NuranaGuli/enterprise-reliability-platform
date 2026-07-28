"use client";

import { useEffect, useRef } from "react";
import { logger } from "@/lib/debug/logger";

export function useRenderTracking(componentName: string, context?: Record<string, unknown>) {
  const renderCount = useRef(0);
  const lastRenderAt = useRef<number | null>(null);

  useEffect(() => {
    renderCount.current += 1;
    const now = performance.now();
    const sinceLastMs = lastRenderAt.current !== null ? now - lastRenderAt.current : null;
    lastRenderAt.current = now;

    logger.debug(`${componentName} rendered`, {
      renderCount: renderCount.current,
      sinceLastRenderMs: sinceLastMs !== null ? Math.round(sinceLastMs) : "first render",
      ...context,
    });

    if (sinceLastMs !== null && sinceLastMs < 16 && renderCount.current > 5) {
      logger.warn(`${componentName} may be re-rendering excessively`, {
        renderCount: renderCount.current,
        sinceLastRenderMs: Math.round(sinceLastMs),
      });
    }
  });
}
