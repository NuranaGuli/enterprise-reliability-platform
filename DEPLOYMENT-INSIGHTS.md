# DEPLOYMENT-INSIGHTS
 
Notes from taking CyberKey Game Store from "works on my machine" to something actually production-ready and deployed, for the Qwasar Enterprise Platform Deployment: Production Excellence requirements. Most of the interesting bugs here didn't show up until the app was actually deployed and poked at from outside — which is kind of the point of this assignment.
 
## What changed and why
 
### 1. Real bugs this pass turned up
 
Going through the app with a "would this survive production" lens, and then actually deploying it, surfaced several things that weren't obviously broken in local dev:
 
- **Hardcoded JWT fallback secret.** Four different files did `process.env.JWT_SECRET ?? "cyberkey_gg_secret"`. That fallback string has been sitting in this public repo's git history since the auth work. If `JWT_SECRET` was ever unset in a real deployment, anyone reading the source could forge a valid session cookie for any account — including admin. Centralized secret resolution into `lib/auth/jwtSecret.ts`, which throws instead of silently signing with a known key. Every call site (`proxy.ts`, `authActions.ts`, `login/route.ts`, `me/route.ts`) wraps the call so a missing secret returns a clean `500` instead of an unhandled crash.
- **`middleware.ts` silently stopped running — at the version already in use, not just after a later bump.** While patching a couple of `npm audit` findings I bumped Next.js from `16.2.5` to `16.2.11` locally, and initially assumed the `middleware.ts → proxy.ts` requirement only applied from that patch onward. It turned out the deployed project was *already* on `16.2.5`, and Next.js 16.2.4+ stops looking for `middleware.ts` entirely — no build error, no warning, it just doesn't run. The file has to be renamed `proxy.ts` with the exported function renamed `middleware` → `proxy`. This is the kind of thing that's very easy to ship without noticing, because the app still "works" for the unauthenticated happy path; it's only obvious once you specifically check whether a protected route is actually protected.
- **`/dashboard` was statically cached at the CDN layer, bypassing the proxy entirely.** After fixing the `proxy.ts` rename, testing directly in the browser still showed the dashboard for a logged-out visitor. The build output showed `/dashboard` as `○ (Static)` — Next.js had decided the page was eligible for full static prerendering. Vercel's CDN was serving that cached HTML straight from the edge on repeat requests (`x-vercel-cache: HIT`, `age: 391`), never re-invoking `proxy.ts` for the cache hit. Appending a cache-busting query string didn't help either, since the matcher/cache key is based on pathname. Fix: `app/dashboard/layout.tsx` now exports `export const dynamic = "force-dynamic"`, which flips the route to `ƒ (Dynamic)` in the build output — confirmed by re-checking the response headers post-fix (`x-vercel-cache: MISS`).
- **Vercel's own Deployment Protection made manual testing misleading.** Even after both fixes above, testing directly in a personal browser still showed the dashboard without a redirect. It turned out `-git-main-<team>.vercel.app`-style URLs have Vercel's own "Deployment Protection" (Vercel Authentication) layer in front of the app by default — a platform-level SSO gate, completely separate from this app's `gk_token`/JWT auth. Since the browser doing the testing was logged into Vercel as the project owner, Vercel silently authenticated and passed the request straight through to the app *before* the app's own proxy ever got a chance to check the session cookie — so the dashboard appeared to load "without login," but that was Vercel's gate transparently succeeding, not the app's auth failing. Confirmed the app-level proxy was actually correct the whole time by testing with a plain HTTP client with no Vercel session (`Invoke-WebRequest`), which got redirected to Vercel's own SSO page (`302 → vercel.com/sso-api`) rather than reaching the app at all — and, after disabling Deployment Protection, got the expected `307 → /login` from the app's own proxy.
  **Takeaway:** when a deployed app appears to have broken auth but the code and build output both look correct, check whether there's a *platform-level* gate (hosting provider auth, CDN cache, a WAF rule) sitting in front of it before assuming the application code is wrong. In this case there were three independent layers between "visit the URL" and "see the dashboard" — Vercel's Deployment Protection, the CDN cache, and the app's own JWT check — and each one could mask problems with (or the correctness of) the others.
- **Order creation returned a bare `500`.** `PurchaseOrder.gameId`/`customerId` are real foreign keys, but `OrderExecutionForm` was still a free-text input with a placeholder showing the old pre-migration ID format (`"gp1"`). Typing anything that wasn't a real UUID triggered a Prisma foreign-key constraint violation that the route didn't catch, surfacing as an opaque `500`. Fixed on both ends: the API route now catches `Prisma.PrismaClientKnownRequestError` (`P2003`) and returns a `404` naming the bad reference, and the form itself was replaced with a `<select>` populated from the real game list plus a customer ID pre-filled from the current session — so the invalid-reference case is now hard to hit from the UI at all.
- **Zod v4's `ZodError.errors` → `.issues` rename.** `authActions.ts` still referenced `validatedFields.error.errors`, which doesn't exist on Zod v4's error type at runtime the way it did on v3. This broke registration with an unhandled error inside the Server Action. Fixed every `.error.errors` reference to `.error.issues`.
### 2. Production readiness
 
- `app/error.tsx` / `app/global-error.tsx` / `app/not-found.tsx` — before this pass there was no error boundary anywhere, so any unhandled render error showed Next's default screen.
- `app/dashboard/loading.tsx` — a real loading state instead of a blank screen during navigation.
- `next.config.ts` — `reactStrictMode: true`, `poweredByHeader: false`, `compress: true`.
- React Query Devtools now only mount in development so they're not shipped in the production bundle.
- `.env.example` expanded with a note on generating a strong `JWT_SECRET` (`openssl rand -base64 32`).
### 3. Deployment (Vercel)
 
- `vercel.json` — declares `framework: nextjs` plus explicit build/install commands. Not strictly required for zero-config Next.js on Vercel, but makes deploy intent explicit and gives a place to add redirects/regions later without guessing.
- Security headers live in `next.config.ts`, not duplicated into `vercel.json`, so there's one source of truth.
- `app/dashboard/layout.tsx`'s `force-dynamic` export (see bug list above) is arguably as much a deployment concern as a code concern — the bug only manifests once there's a real CDN in front of the app, not in local `npm run dev`.
### 4. CI/CD

Restructured from a single combined job into four separate jobs, each reported as its own check on the commit/PR, and — the actual gap the reviewer flagged — a job that deploys to Vercel from CI instead of relying solely on Vercel's own Git integration:

1. **`code-quality`** — `npm run lint` and `npx tsc --noEmit` as two distinct steps, so a type error and a lint error show up differently instead of both just being "the build failed."
2. **`security-audit`** — `npm audit --audit-level=critical`, running in parallel with `code-quality` since neither depends on the other.
3. **`build`** — `needs: [code-quality, security-audit]`, only runs once both prior jobs pass.
4. **`deploy`** — `needs: build`, only on `push` to `main` (not on PRs), uses the Vercel CLI directly (`vercel pull` -> `vercel build --prod` -> `vercel deploy --prebuilt --prod`) authenticated with a `VERCEL_TOKEN` repo secret, so the deployment that goes live is built from the exact commit that passed every prior gate.

Required repo secrets for the `deploy` job: `VERCEL_TOKEN` (Vercel -> Account Settings -> Tokens), `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` (found in `.vercel/project.json` after running `vercel link` locally once, or in Project Settings -> General on Vercel).

`prisma generate` (via `postinstall`) only needs a schema-shaped `DATABASE_URL`, not a live connection, so `code-quality`, `security-audit`, and `build` all use a placeholder unless real `DATABASE_URL`/`JWT_SECRET` secrets are configured.

### 5. Monitoring
 
- `@vercel/analytics` and `@vercel/speed-insights`, dropped into `app/layout.tsx`. Both are the free tiers and are literal no-ops when not running on Vercel's infrastructure, so `npm run dev` is unaffected, and both start reporting automatically once deployed.
### 6. Security
 
- Security headers: CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS.
- The CSP isn't the strictest possible version — `script-src`/`style-src` both need `'unsafe-inline'` because the App Router streams hydration data through an inline `<script>` and this app uses inline `style={{...}}` extensively for its design tokens. A nonce-based policy is a reasonable next step but touches enough of the app that it felt out of scope here.
- `sameSite: "lax"` added to the session cookie (previously unset) as basic CSRF hardening.
- `npm audit`: patched Next.js locally (`16.2.5 -> 16.2.12`) to pick up every fix available without a breaking major-version change — this resolved several real, reachable Next.js CVEs (SSRF via rewrites, Server Action DoS, cache confusion, internal Server Function endpoint disclosure, among others). What's left after that (`postcss`, `sharp`, `valibot`) all require `npm audit fix --force`, which the tool itself reports would downgrade `next` to a `9.x` release — clearly not a real fix, just the resolver's least-bad breaking option. None of the three are practically exploitable here: `sharp` is only invoked through `next/image`'s optimization API, which this app never imports; `postcss` is a build-time-only transitive dependency, never shipped to or reachable by an end user; `valibot` is moderate-severity and transitive through Prisma's own internal tooling. The `security-audit` CI job runs at `--audit-level=critical` (there are currently no critical findings) rather than `high`, specifically so these three tracked-but-unfixable-without-breaking issues don't turn every CI run red for no actionable reason — the alternative (ignoring `npm audit` results entirely, or leaving the whole pipeline permanently failing) both seemed worse than documenting the decision here.
- Vercel's own Deployment Protection is a separate, platform-level control from anything in this codebase — see the bug writeup above for how it interacted with (and initially obscured the correctness of) the app's own auth during testing.
### 7. Verification
 
Ran, in order: `npm install` → `npx tsc --noEmit` → `npm run lint` → `npm run build`, then deployed and re-verified against the live URL with both a browser and a plain HTTP client (to rule out browser-side state/caching from giving a false read). All clean except one harmless `react-hooks/exhaustive-deps` warning on the dashboard's session-hydration effect (intentionally empty dependency array — meant to run once on mount).
 
## Evidence

Screenshots confirming each monitoring/CI-CD piece is actually live (not just present in code):

- **CI/CD pipeline, all jobs green:** `screenshots/ci-cd-success.png` — GitHub Actions run showing `code-quality`, `security-audit`, `build`, and `deploy` all passing on a push to `main`.
- **Vercel Analytics dashboard:** `screenshots/vercel-analytics.png` — Project -> Analytics tab, showing real page-view data after visiting the deployed app a few times.
- **Vercel Speed Insights dashboard:** `screenshots/vercel-speed-insights.png` — Project -> Speed Insights tab, showing Core Web Vitals collected from real visits.

*(Enable both under Project -> Analytics and Project -> Speed Insights in the Vercel dashboard if they don't show data yet — installing the npm packages sends the events, but the dashboards need to be toggled on to actually store/display them.)*

## What I'd still want to do with more time
 
- Nonce-based CSP instead of `'unsafe-inline'` for script/style.
- Rate limiting on `/api/auth/login` and `/api/auth/register` (currently unlimited attempts).
- Actual error-tracking service wired into `app/error.tsx`/`app/global-error.tsx` instead of just `console.error` — right now errors are only visible in Vercel's function logs.
- A proper custom production domain instead of the `-git-main-` branch alias, to sidestep the Deployment Protection confusion entirely for public reviewers.
 