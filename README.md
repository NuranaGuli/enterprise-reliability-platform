# enterprise-reliability-platform

Production deployment pass on **CyberKey Game Store**, built for Qwasar's *Enterprise Reliability Platform: Production Excellence* module. The application itself (Next.js game-key marketplace with JWT auth, Prisma/Postgres, protected dashboard) already existed; this project's job was taking it from "runs locally" to "deployed, monitored, secured, and gated by an automated pipeline" on Vercel.

**Live demo:** https://enterprise-platform-git-main-nina17.vercel.app

## Platform choice: Vercel

Chose Vercel specifically (over a generic Node host) because the platform module asked for platform-native deployment patterns, not just "any hosting that works":

- Zero-config Next.js builds (App Router, Server Actions, and Edge/Node runtime routing all work out of the box)
- Native CDN + edge network, which is also what surfaced one of the real bugs documented below (a statically-cached route bypassing the app's own auth)
- Built-in, genuinely free-tier Analytics and Speed Insights that require nothing more than an npm package and a dashboard toggle
- First-class GitHub integration for preview deployments per branch/PR, on top of the custom CI/CD pipeline built here

## Tech Stack

**Frontend** — Next.js 16, React 19, TypeScript (strict), Tailwind CSS 4

**Backend** — Next.js API Routes + Server Actions, Prisma 7 (`@prisma/adapter-neon`), PostgreSQL (Neon Serverless), JWT (`jose` + `jsonwebtoken`), bcryptjs, Zod

**Platform & Ops** — Vercel (hosting, Analytics, Speed Insights), GitHub Actions (CI/CD), `vercel.json`

## Production Architecture

### Environment & secrets

- `.env.example` documents `DATABASE_URL` and `JWT_SECRET`. Neither has a hardcoded fallback anywhere in the codebase — `lib/auth/jwtSecret.ts` throws if `JWT_SECRET` is missing rather than silently signing tokens with a known default (see `DEPLOYMENT-INSIGHTS.md` for why that mattered).
- Production secrets live in Vercel's **Project Settings → Environment Variables**, encrypted at rest, never committed. CI/CD secrets (`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, and optionally `DATABASE_URL`/`JWT_SECRET`) live in **GitHub → Repo Settings → Secrets and variables → Actions**.

### Build & performance

- `next.config.ts`: `reactStrictMode`, `poweredByHeader: false`, `compress: true`.
- `app/dashboard/layout.tsx` forces the dashboard route to render dynamically (`export const dynamic = "force-dynamic"`) — without this, Next.js prerenders it as static and Vercel's edge CDN can serve a cached copy that never re-checks auth. See `DEPLOYMENT-INSIGHTS.md` for the full story; this was a real bug in an earlier deploy, not a precaution.
- React Query Devtools only mount in development, keeping them out of the production bundle.

### Error handling

`app/error.tsx` (route-segment boundary), `app/global-error.tsx` (root boundary), `app/not-found.tsx`, and `app/dashboard/loading.tsx` — a thrown error or bad URL shows a real page instead of the framework default, and navigation has a real loading state.

### Security

- HTTP headers set on every response via `next.config.ts`: CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS. CSP's `connect-src`/`script-src` explicitly allow Vercel's own Analytics/Speed Insights domains so the policy doesn't silently block the monitoring it's supposed to support.
- Session cookie (`gk_token`): `httpOnly`, `sameSite: "lax"`, `secure` in production.
- Route protection via `proxy.ts` (Next.js's request-interception layer — see naming note in `DEPLOYMENT-INSIGHTS.md`), verifying the JWT before any protected route handler runs.
- `npm audit` reviewed on every CI run; details and rationale for what was/wasn't fixed are in `DEPLOYMENT-INSIGHTS.md`.

### Monitoring

`@vercel/analytics` and `@vercel/speed-insights`, mounted in `app/layout.tsx`. Both are literal no-ops outside Vercel's infrastructure (no impact on `npm run dev`), and both need to be toggled **on** under the Vercel project's **Analytics** and **Speed Insights** tabs before they'll actually collect/display data — installing the package alone sends events but doesn't turn the dashboards on.

### CI/CD

`.github/workflows/ci-cd.yml` — four separate jobs instead of one combined step, so each concern gets its own pass/fail check:

```
code-quality  ──┐
                ├──▶ build ──▶ deploy (main branch only)
security-audit ─┘
```

| Job | What it does |
|---|---|
| `code-quality` | `npm run lint` + `npx tsc --noEmit` |
| `security-audit` | `npm audit --audit-level=critical` |
| `build` | `npm run build` (only after both jobs above pass) |
| `deploy` | Vercel CLI (`vercel pull` → `vercel build --prod` → `vercel deploy --prebuilt --prod`), only on push to `main`, only after `build` passes |

A failing job blocks everything downstream of it — a lint error never reaches `build`, and a failed `build` never reaches `deploy`. This is a real deploy triggered from the pipeline itself, not just Vercel's own Git integration building independently in parallel.

## Reliability Engineering & Monitoring

Built for Qwasar's *Enterprise Platform Reliability Engineering: Production Debugging & Monitoring Mastery* module, layered on top of the existing deployment work above rather than a separate project — same repo, same app, additive changes only.

**Debug toolkit** (`lib/debug/`) — a small, dependency-free observability layer instead of reaching for a paid third-party service for a student project:
- `logger.ts` — leveled logger (`debug`/`info`/`warn`/`error`) with an in-memory ring buffer and a subscribe API, so any UI can render a live log stream.
- `performance.ts` — `measureAsync`/`measureSync` wrap any operation and auto-flag anything over 1s as slow; `getMemorySnapshot()` reads the JS heap where the browser exposes it.
- `networkDebug.ts` — `debugFetch()`, a drop-in `fetch` replacement that times every request, logs non-2xx responses, and reports network failures to the error tracker.
- `errorTracking.ts` — the single funnel every error path (React error boundaries, global window handlers, network failures) reports through. Shaped so swapping in Sentry/DataDog later is a one-function change, not a rewrite.

**Error boundaries** — `components/debug/ErrorBoundary.tsx` is a reusable class component (`getDerivedStateFromError`/`componentDidCatch`) with a per-section fallback, wrapping the dashboard's Vault grid and Orders table independently — a rendering bug in one doesn't take down the other. `lib/debug/globalErrorHandler.ts` + `GlobalErrorHandlerProvider` catch what React error boundaries structurally can't: errors from event handlers, timers, and unhandled promise rejections, via `window.addEventListener("error"/"unhandledrejection")`.

**Performance monitoring** — `useRenderTracking()` logs render counts/timing per component and flags likely re-render loops; dashboard data fetches go through `debugFetch` so every request is timed automatically.

**Monitoring dashboard** — `/dashboard/monitoring`: live log stream, recent errors, network activity, memory usage, and third-party (database) health, polling the in-memory debug state client-side. Scoped to the current browser session — see `ENTERPRISE-RELIABILITY-INSIGHTS.md` for why that's a documented limitation rather than something faked with mock multi-user data.

**Third-party integration health** — `GET /api/health` runs `SELECT 1` against Neon/Postgres and reports latency or failure. Deliberately outside `proxy.ts`'s protected matcher, since uptime monitors and load balancer health checks can't carry a session cookie.

Full engineering writeup — debugging approach, the security/hydration review, and honest limitations — is in `ENTERPRISE-RELIABILITY-INSIGHTS.md`.

## Installation

```bash
git https://github.com/NuranaGuli/enterprise-reliability-platform.git
cd enterprise-reliability-platform
npm install
```

`npm install` runs `prisma generate` automatically via `postinstall`.

Create `.env`:

```env
DATABASE_URL="your_postgresql_connection_string"
JWT_SECRET="your_secret_key"
```

`JWT_SECRET` is required — generate one with `openssl rand -base64 32`.

```bash
npm run db:push
npm run db:seed
npm run dev
```

Runs on [http://localhost:3000](http://localhost:3000). Pre-seeded admin: `admin@cyberkey.gg` / `Admin123`.

## Deploying

1. Push to GitHub, import on [vercel.com/new](https://vercel.com/new) (`vercel.json` declares the framework/build/install commands).
2. Add `DATABASE_URL` and `JWT_SECRET` under Vercel → Settings → Environment Variables.
3. Add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` as GitHub Actions repo secrets (see `DEPLOYMENT-INSIGHTS.md` for exactly where to find each one).
4. Push to `main` — the CI/CD pipeline lints, type-checks, audits, builds, and deploys automatically.
5. Enable **Analytics** and **Speed Insights** under the Vercel project dashboard.
6. If a reviewer/visitor gets redirected to a Vercel login page instead of the app, check **Settings → Deployment Protection** — that's a platform-level gate, separate from this app's own auth.

## What to Submit (per assignment briefs)

- This project folder, complete with all config files (`package.json`, `vercel.json`, `.github/workflows/ci.yml`, `next.config.ts`, `.env.example`).
- `README.md` (this file) — setup, platform rationale, architecture.
- `DEPLOYMENT-INSIGHTS.md` — the deployment engineering journey, real bugs found, and reasoning behind each decision.
- `ENTERPRISE-RELIABILITY-INSIGHTS.md` — the debugging/monitoring engineering journey for the reliability module.

