"use client";

import { useEffect } from "react";
import { installGlobalErrorHandlers } from "@/lib/debug/globalErrorHandler";


export default function GlobalErrorHandlerProvider() {
  useEffect(() => {
    const cleanup = installGlobalErrorHandlers();
    return cleanup;
  }, []);

  return null;
}
