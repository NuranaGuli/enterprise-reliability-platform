# ENTERPRISE-RELIABILITY-INSIGHTS

Engineering journey for Qwasar's *Enterprise Platform Reliability Engineering: Production Debugging & Monitoring Mastery* module, built on top of the existing CyberKey Game Store deployment (see `DEPLOYMENT-INSIGHTS.md` for the prior production/deployment pass). Same repo, same app — this pass is additive: a debugging toolkit, error boundaries, a global error handler, performance monitoring, a live monitoring dashboard, and a hydration/security/integration review.

## Platform framing: Gaming

CyberKey is a digital game-key marketplace, so the reliability priorities that map onto the assignment's "Gaming" category are: performance under load (players browsing/checking out), player data protection (session/JWT integrity), and player experience continuity (a rendering bug in one dashboard section shouldn't take the whole admin console down mid-order). Everything below is framed around those, not the Financial/Healthcare/etc. variants the assignment brief also lists.

## Exercise 1 — Debugging Toolkit (`lib/debug/`)

Built a small, dependency-free observability layer rather than reaching for a paid third-party SaaS for a student project — but shaped so swapping one in later is a localized change, not a rewrite:

- **`logger.ts`** — leveled logger (`debug`/`info`/`warn`/`error`). In production, `debug`/`info` are recorded to an in-memory ring buffer but not printed to the console (avoids leaking business context into a real player's browser console); `warn`/`error` always print. A `subscribe()` API lets the monitoring dashboard render new entries live instead of polling.
- **`performance.ts`** — `measureAsync`/`measureSync` wrap any operation (a fetch, a DB call, an expensive render computation) and record its duration; anything over 1000ms is logged as a warning automatically. `getMemorySnapshot()` reads `performance.memory` where the browser exposes it (Chromium-only, degrades gracefully elsewhere rather than throwing).
- **`networkDebug.ts`** — `debugFetch()`, a drop-in replacement for `fetch` that times every call, logs non-2xx responses as warnings, and routes network-level failures (unreachable server, CORS, DNS) into the error tracker. The dashboard's vault/order queries and the monitoring page's own health check all go through this instead of raw `fetch`.
- **`errorTracking.ts`** — the single funnel every error path reports through: React error boundaries, the global `window` handlers, and `debugFetch` failures. `reportError()` is the one function that would become `Sentry.captureException()` (or similar) in a non-student deployment — every call site in the app stays identical.

## Exercise 2 — Error Boundary Architecture

- **`components/debug/ErrorBoundary.tsx`** — a reusable *class* component (`getDerivedStateFromError` + `componentDidCatch`; error boundaries have no hook equivalent as of React 19 — those two lifecycle methods are the only way to catch render-phase errors in a subtree). Takes a `sectionName` for business-context logging and an optional custom `fallback` renderer.
- Wraps the dashboard's **Vault grid** and **Purchase Order log** independently. This is the "business workflow isolation" the assignment asks for in concrete terms: if a rendering bug hits the vault card layout, an admin can still see and act on pending orders, and vice versa — one broken section, not one broken page.
- **`lib/debug/globalErrorHandler.ts`** + **`GlobalErrorHandlerProvider`** (mounted once in `app/layout.tsx`) — React error boundaries structurally cannot catch errors thrown from event handlers, `setTimeout`/`setInterval` callbacks, or promise rejections nobody `.catch()`ed. Those need `window.addEventListener("error", ...)` and `"unhandledrejection"` separately, which is what this installs. Both funnel into the same `reportError()` as everything else.
- Next.js's own `app/error.tsx` / `app/global-error.tsx` (added in the deployment pass) still exist and still work — they catch route-segment-level failures Next.js's router itself surfaces. The new `ErrorBoundary` component is a finer-grained, section-level tool for isolating failures *within* a single successfully-rendered route.

## Exercise 3 — Performance Monitoring

- **`useRenderTracking(componentName, context)`** — logs render count and time-since-last-render per component, flagging a likely re-render loop (many renders within 16ms of each other) as a warning. Mounted on the dashboard's top-level component.
- Dashboard data fetches (`/api/vault`, `/api/orders`) go through `debugFetch`, so every request is timed and logged automatically without every call site remembering to do it by hand.
- **A real bug this caught while building it, not a hypothetical:** the first version of `useRenderTracking` mutated a `useRef` and called `performance.now()` directly in the render body. React 19's stricter lint rules (`react-hooks/refs`, `react-hooks/purity`) correctly flagged both — render can run more than once per commit under Strict Mode/concurrent rendering, so mutating a ref or calling an impure function during render can produce inconsistent results. Fixed by moving all of it into `useEffect`. Left as a case study rather than smoothing it out of this document, because it's exactly the kind of subtle correctness bug this whole module is about catching.
- Similarly, the monitoring dashboard's first draft called `setState` synchronously inside a bare `useEffect` body (`react-hooks/set-state-in-effect`). Fixed by initializing that state lazily (`useState(() => ...)`) instead of setting it as an effect side-effect on mount.

## Exercise 4 — Hydration, Security & Integration Review

**Hydration.** Audited the codebase for the classic sources of server/client mismatch: `Date.now()`/`Math.random()` rendered directly in JSX, and browser-only globals (`window`, `document`, `localStorage`) accessed outside an effect or a guard. Found none in application code — every component that touches `window` is already `"use client"` and does so inside `useEffect` (the new debug modules follow the same rule: `errorTracking.ts` checks `typeof window !== "undefined"` before reading `window.location.href`; `globalErrorHandler.ts` no-ops entirely on the server). The two `new Date().toISOString()` calls in the codebase are both inside the `/api/health` route handler — server-only response JSON, never rendered HTML, so no hydration exposure.

**Security.** Extends the security work from `DEPLOYMENT-INSIGHTS.md` rather than duplicating it:
- **Found and fixed:** `proxy.ts`'s route matcher only protected the exact path `/dashboard`, not anything nested under it (`/dashboard/:path*`). The new `/dashboard/monitoring` page would have been served with zero auth check if this had shipped as-is — a real gap the new page's existence surfaced, not a theoretical one. Matcher now includes both `/dashboard` and `/dashboard/:path*`.
- The monitoring dashboard intentionally exposes recent errors/logs/network activity only for the *current admin's own browser session* (see Known Limitations) — it does not aggregate or expose other users' data, so it doesn't introduce a new information-disclosure surface between accounts.
- `/api/health` is deliberately outside `proxy.ts`'s protected matcher (uptime monitors can't carry a session cookie) but returns no sensitive information — status, latency, and a generic error string on failure, never a stack trace or connection string.

**Third-party integration health.** CyberKey's one real external dependency is Neon/Postgres via Prisma. `GET /api/health` runs the cheapest real query possible (`SELECT 1`) and reports latency or failure with a proper `503` on failure, so a monitoring dashboard, uptime checker, or a human hitting the URL gets an accurate answer to "is the database actually reachable" — not just "did the Node process start," which a naive `200 OK` health check would report even with the database fully down.

## Exercise 5 — Tying It Together

- **Dev vs. production debug modes:** the logger's console verbosity, `NODE_ENV`-gated React Query Devtools (from the deployment pass), and the monitoring dashboard itself are all available in both environments — nothing about the debugging tooling is stripped from production, since production is exactly where you need it most. What *does* change by environment is verbosity (debug/info logs stay silent in the production console, still recorded to the buffer) and where errors ultimately go (currently `console.error` everywhere; see limitations).
- **Documentation:** this file plus the reliability section added to `README.md`.

## Known Limitations

Documented honestly rather than glossed over:

- **Session-scoped, not global, monitoring.** The monitoring dashboard reads from in-memory module state in the *current browser's* JS runtime. It shows what happened in that admin's own session, not a cross-user aggregate view. A production version of this would need the debug modules to also POST to a backend store (or a real APM product) so one admin could see everything happening across all users — that's a real architectural change (adding a write path + a shared datastore), not a config toggle, so it's flagged here rather than faked with mock multi-user data.
- **No real error-tracking service wired in.** `reportError()` is shaped to make swapping in Sentry/DataDog/etc. a one-function change, but right now everything terminates at `console.error` plus the in-memory buffer. No student account for a paid monitoring service exists to wire up for real.
- **No automated test suite (Jest/RTL/Cypress/Playwright).** The toolkit doc references these industry-standard tools; none are installed here. Given the scope of this module already (debugging infra + error boundaries + monitoring dashboard + a security/hydration audit, on top of the prior deployment pass), adding a full test suite felt like a genuinely separate body of work rather than something to rush in at the end just to check a box — it's the most concrete "what I'd do with more time" item.
- **Memory monitoring is Chromium-only.** `performance.memory` isn't a standard API; Firefox/Safari visitors see `"n/a"` on that card rather than a number. Documented in the code comment rather than papered over with a fake fallback value.
