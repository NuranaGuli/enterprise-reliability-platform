import { reportError } from "./errorTracking";

let installed = false;

export function installGlobalErrorHandlers(): () => void {
  if (typeof window === "undefined") {

    return () => {};
  }

  if (installed) {
    return () => {};
  }
  installed = true;

  const handleError = (event: ErrorEvent) => {
    reportError(event.error ?? event.message, {
      source: "window.onerror",
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
    });
  };

  const handleRejection = (event: PromiseRejectionEvent) => {
    reportError(event.reason, {
      source: "unhandledrejection",
    });
  };

  window.addEventListener("error", handleError);
  window.addEventListener("unhandledrejection", handleRejection);

  return () => {
    window.removeEventListener("error", handleError);
    window.removeEventListener("unhandledrejection", handleRejection);
    installed = false;
  };
}
