# PLATFORM-INSIGHTS — CyberKey Game Store/enterprise-deployment-platform
 
This document outlines the core technical decisions, data flow, and engineering rationales behind the CyberKey platform.
 
---
 
## 1. Project Overview & Data Layer
 
CyberKey is a digital storefront designed for video game license key distribution, featuring player onboarding, inventory ingestion, and an order processing pipeline.
 
* **Postgres via Prisma:** Data now lives in a real Postgres database hosted on Neon, accessed through Prisma 7 with the `@prisma/adapter-neon` driver adapter — Neon's serverless HTTP driver, so there's no persistent TCP pool to manage in a serverless-friendly deployment.
* **Schema:** `prisma/schema.prisma` defines `Player`, `GameProduct`, and `PurchaseOrder` with real foreign keys (`PurchaseOrder.gameId → GameProduct.id`, `PurchaseOrder.customerId → Player.id`) instead of loosely-typed string fields.
* **Prisma 7 Config Split:** Prisma 7 removed the `url` field from the `datasource` block in `schema.prisma` entirely — the connection string now lives in a separate `prisma.config.ts` at the project root, loaded via `dotenv/config`. The generator also no longer falls back to a bundled query engine binary by default; `PrismaClient` must always be constructed with an explicit `adapter` (see `lib/prisma.ts`), there's no connectionless fallback.
* **Idempotent Seeding:** `prisma/seed.ts` upserts the `admin`/`seller` player accounts by `playerEmail` on every run, independent of whether game/order data already exists. The original version short-circuited entirely if `gameProduct.count() > 0`, which meant a partially-seeded database (games present, accounts missing — e.g. from an interrupted first run) would silently skip re-creating the seed accounts. Upserting the accounts separately makes reruns safe.
* **Migration Note:** This replaces both the original in-memory prototype and an intermediate SQLite version. `lib/gameVault.ts` keeps the same function names it always had (`listGameProducts`, `createPurchaseOrder`, etc.) so the migration only touched the data layer and added `await` at call sites — no route or component logic changed.
---
 
## 2. Core Data Models (`lib/gameVault.ts`)
 
* **GameProduct** (Inventory Catalog): `id, title, retailPrice, availableKeys, genre, platform, ageRating, publisher`
* **PurchaseOrder** (Transaction Logs): `id, gameId, unitCount, deliveryState, customerId, grandTotal`
  * *State Pipeline:* Moves sequentially through `pending → processing → fulfilled → refunded`.
* **PlayerAccount** (Identity & Access): `id, playerEmail, hashedSecurityKey, accountTier`
  * *Privilege Tiers:* `admin` | `seller` | `player`
---
 
## 3. Authentication & Gatekeeping
 
* **Edge-Compatible JWT:** Session security uses the `jose` library because standard libraries like `jsonwebtoken` are incompatible with the Next.js Edge Runtime mühiti.
* **No Hardcoded Secret:** All four places that sign/verify JWTs used to fall back to `process.env.JWT_SECRET ?? "cyberkey_gg_secret"` — a fallback string committed to this public repo's history. Since the repo is public, anyone could have forged a valid session for any account if `JWT_SECRET` was ever unset in a real deployment. `lib/auth/jwtSecret.ts` now centralizes secret resolution and throws instead of silently signing with a known key; every call site wraps it so a missing secret returns a clean `500` instead of crashing.
* **Cookie Isolation Matrix:** Tokens are stored under the custom key `gk_token` using `httpOnly: true`, `secure` conditional on `NODE_ENV === "production"` (so it still works over plain `http://localhost` in dev), and `sameSite: "lax"` to mitigate CSRF while still allowing normal top-level navigation into the app.
* **Next.js 15 Async Headers:** Every authentication action explicitly triggers `await cookies()` upfront to prevent request context dropping during downstream async operations.
* **Centralized Route Protection:** Stateless token verification is handled centrally in `proxy.ts` for `/api/vault/*`, `/api/orders/*`, `/api/allocation/*`, and `/dashboard/*`. Open endpoints like `/api/auth/*` are explicitly bypassed. (This file used to be `middleware.ts` — Next.js 16.2.4+ silently stops running anything under that filename, no build error or warning, so it had to be renamed and the exported function renamed `middleware` → `proxy`. Easy to miss since the app still "works" for the logged-out happy path; only obvious once you check whether protected routes are actually protected.)
---
 
## 4. Decoupled Ingestion Layers (Actions vs. APIs)
 
* **Server Actions (`app/actions/`):** Processes `FormData` using native `"use server"` pipelines. This eliminates manual client-side fetch abstractions and leverages Progressive Enhancement.
* **API Routes (`app/api/`):** Exposes standard RESTful endpoints to provision clean integration points for external programmatic clients, automation scripts, and mobile platforms.
---
 
## 5. State Management & Synchronization
 
* **Client State:** Global state engines (e.g., Redux, Zustand) are omitted. Identity tracking is managed via a lightweight `PlayerSessionContext`.
* **Server State Synchronization:** Managed through `@tanstack/react-query`. The system uses short-polling (`refetchInterval: 8000`) inside the dashboard to keep data reactive without persistent socket overhead.
* **Cache Controls:** Configured with `staleTime: 30000` to prevent redundant network fetches when switching tabs or window focus.
* **Session Rehydration Bug (fixed):** `hydratePlayerSession()` originally returned `void`. The dashboard's mount effect called it, then checked `session.currentPlayer` inside the `.then()` callback to decide whether to redirect to `/login` — but `session` there was the value closed over from the render that scheduled the effect, not a live reference, so it always read the pre-hydration `null` even after `setCurrentPlayer` had already run. Every page refresh looked "logged out" even though the `gk_token` cookie and `/api/auth/me` were both valid. Fix: `hydratePlayerSession()` now returns a `boolean`, and the dashboard checks that return value directly instead of the stale closed-over context state.
---
 
## 6. Defensive Validation Strategy (`lib/validations/`)
 
All read/write boundaries are secured with strict Zod runtime schemas. When structural validation fails, the backend enforces a flattening mechanism:
 
```typescript
const fieldErrors = validatedFields.error.flatten().fieldErrors;
const allViolations = Object.values(fieldErrors).flat().filter(Boolean) as string[];
 
Engineering Rationale: Zod’s raw error stacks return deeply nested arrays. Flattening reduces anomalies into a predictable flat string[] array. This eliminates server-side crashes from missing properties and maps cleanly into the client-side error handler (outcome.violations?.[0]).
 
```
 
## 7. Next.js 15 & React 19 Paradigms
Async Context Mapping: Folder-level dynamic parameters ([id]/route.ts) are evaluated asynchronously (const { id } = await params;) per Next.js 15 structural standards.
 
Non-Blocking UI Transactions: Mutations on the frontend use React 19’s useTransition hook. Wrapping network submissions in startTransition maintains layout interactivity and keeps loading states fluid during backend latency.
 
## 8. Styling Framework Tokenization
The frontend implements Tailwind CSS v4 but extracts core theme configurations into CSS Custom Properties in globals.css (--gk-void, --gk-accent, --gk-panel).
 
Engineering Rationale: This keeps the layout easily themeable at the root CSS engine level without relying on bloated theme configuration files, making it simple to inject tokens directly via dynamic style variables (style={{ color: "var(--gk-accent)" }}).
 
---
 
## 9. Production, Deployment & Monitoring
 
Moving from "runs locally" to "Enterprise Platform Deployment: Production Excellence" required a separate pass over the app with a production/security lens rather than a features lens. Full writeup, including two real bugs this turned up, is in `DEPLOYMENT-INSIGHTS.md` — summary of the architectural additions:
 
* **Error Boundaries:** `app/error.tsx` (route-segment), `app/global-error.tsx` (root layout), and `app/not-found.tsx` replace Next's default crash/404 screens with something on-brand. `app/dashboard/loading.tsx` gives the dashboard a real loading state instead of a blank screen during navigation.
* **Security Headers:** `next.config.ts` sets CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and HSTS on every response via the `headers()` config function. The CSP still needs `'unsafe-inline'` for `script-src`/`style-src` — Next's App Router streams hydration data through an inline `<script>`, and this app uses inline `style={{}}` extensively for its design tokens — a nonce-based policy is a reasonable next step but touches enough surface area it's out of scope for this pass.
* **CI/CD:** `.github/workflows/ci.yml` runs `npm ci → npm run lint → npm run build` on every push/PR to `main`. `prisma generate` (via `postinstall`) only needs a schema-shaped `DATABASE_URL`, not a live connection, so CI doesn't need real database access just to prove the app builds.
* **Deployment:** `vercel.json` makes the framework and build/install commands explicit rather than relying entirely on Vercel's zero-config detection. `DATABASE_URL` and `JWT_SECRET` are set as encrypted Environment Variables in the Vercel project, never committed.
* **Monitoring:** `@vercel/analytics` and `@vercel/speed-insights`, mounted in `app/layout.tsx`. Both are no-ops outside Vercel's infrastructure, so local dev is unaffected.
* **Dependency Audit:** `npm audit` surfaced three actually-reachable high-severity Next.js CVEs (SSRF via rewrites, image-optimization DoS, internal Server Function endpoint disclosure), fixed via a `16.2.5 → 16.2.11` patch bump — which itself turned up the `middleware.ts` → `proxy.ts` rename requirement documented in Section 3. Two lower-priority findings (`sharp`, only reachable through the unused `next/image` optimization API; `valibot`, transitive through Prisma's internal tooling) were left rather than forcing breaking downgrades.
* **Lint Fix:** `npm run lint` used to crash outright (`TypeError: Converting circular structure to JSON`) from `eslint-config-next`'s `FlatCompat` layer being incompatible with ESLint 9.39+. Fixed by switching `eslint.config.mjs` to `eslint-config-next`'s native flat-config exports (`eslint-config-next/core-web-vitals`, `/typescript`) instead of wrapping the old `.eslintrc`-style config through `FlatCompat`. Lint now runs cleanly.