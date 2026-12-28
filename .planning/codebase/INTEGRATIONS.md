---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
# External Integrations

**Analysis Date:** 2026-12-28

## APIs & External Services

**FRED Office (pharmacy management system):**
- Purpose: Source of ROU (Rate of Usage) and dead-stock data. Today the app ingests FRED Office CSV/XLSX exports uploaded by the user. A FRED API integration is in progress.
- Export ingestion: `apps/worker/src/lib/parser.ts` (CSV and XLSX via SheetJS), routed through `apps/worker/src/routes/upload.ts`
- FRED API client: `apps/worker/src/lib/fred-client.ts`. `getStore()` calls `GET {FRED_API_BASE_URL}/fred-office/store` with a 10 second timeout (`FRED_REQUEST_TIMEOUT_MS`). Redirects are not followed. Non-OK responses map to fixed-message `FredApiError` codes (`unauthorized`, `rate_limited`, `upstream`, `timeout`, `network`, `invalid_base_url`, `bad_response`, `unexpected_response`, `no_stores`).
- Base URL: `FRED_API_BASE_URL` in `apps/worker/wrangler.jsonc`, currently `https://api-qat.fred.com.au/apis/v1.2`. `assertFredBaseUrl()` in `fred-client.ts` allows only `https` hosts `fred.com.au` or `*.fred.com.au`, with no credentials, port, query or hash. Per-org `fred_connections.base_url` is audit-only and must not be used for requests.
- SDK/Client: hand-written `fetch` client (no SDK)
- Auth: per-organisation FRED API key, sent as a request header by `fred-client.ts`. Keys are encrypted at rest with AES-256-GCM using `FRED_ENCRYPTION_KEY` (`apps/worker/src/lib/fred-crypto.ts`, 64 hex characters). Stored in the `fred_connections` table (`apps/worker/src/db/migrations/004-fred-integration.sql`).
- Async sync jobs: `fred_sync_jobs` table (same migration) tracks polled jobs.

**Clerk (identity and organisations):**
- Purpose: Sign-in, sessions, and organisation (tenant) membership
- Web: `@clerk/react` in `apps/web/src/main.tsx` (`ClerkProvider` with `VITE_CLERK_PUBLISHABLE_KEY`), `apps/web/src/components/ProtectedRoute.tsx`, `apps/web/src/components/AppShell.tsx`, `apps/web/src/components/CostReport.tsx`
- Worker: `@hono/clerk-auth` `clerkMiddleware` in `apps/worker/src/middleware/auth.ts`; `@clerk/backend` for verification
- Auth: Clerk JWT in the `Authorization` header, added by `apps/web/src/hooks/useFetch.ts`
- Env: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` (worker secrets); `VITE_CLERK_PUBLISHABLE_KEY` (web build)

**Stripe (billing):**
- Purpose: Subscriptions, Checkout, Customer Portal, and webhook events
- SDK: `stripe` `^22.0.0`, constructed with `Stripe.createFetchHttpClient()` in `apps/worker/src/routes/billing.ts` (3 places) and `apps/worker/src/routes/webhook.ts`
- Routes: `POST /api/billing/create-checkout`, `GET /api/billing/checkout-session/:sessionId`, `POST /api/billing/create-portal-session` (all in `apps/worker/src/routes/billing.ts`)
- Redirect URLs are built from `ALLOWED_ORIGIN` (`/billing?checkout=success&session_id=...`, `/billing`)
- Env: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `STRIPE_PRICE_ID_PRO`, `STRIPE_PRICE_ID_ENTERPRISE` (worker secrets)

## Data Storage

**Databases:**
- Neon Postgres (serverless Postgres)
  - Connection: `DATABASE_URL` worker secret. It must use the `pharmiq_app` role. `neondb_owner` bypasses row-level security and must not be used at runtime.
  - Client: `@neondatabase/serverless`. `withOrgContext()` in `apps/worker/src/db/client.ts` runs queries inside `sql.transaction()` and sets `request.jwt.claims` with `org_id` through `set_config` for RLS. `apps/worker/src/routes/match.ts` and `apps/worker/src/routes/webhook.ts` call `neon()` directly, as their comments explain.
  - Schema: `apps/worker/src/db/schema.sql` (base, with `pharmiq_app` role creation and grants) and `apps/worker/src/db/migrations/` (`002-v1.1-schema.sql`, `003-snapshot-reporting-period.sql`, `004-fred-integration.sql`, and others). Migrations are applied by hand in the Neon SQL editor as `neondb_owner`. Nothing runs them on deploy.
  - Tenant tables carry `org_id` with forced RLS policies. Tables include `orgs`, `stores`, `rou_data`, `dead_stock`, `dead_stock_snapshots`, `usage_meters`, `subscriptions`, `processed_webhook_events`, `fred_connections`, `fred_sync_jobs`.

**File Storage:**
- Local filesystem only (in the browser). Uploaded FRED exports are read in the worker request and parsed; no object storage service is used.

**Caching:**
- None detected

## Authentication & Identity

**Auth Provider:**
- Clerk (see above)
  - Implementation: Clerk session token verified by the worker. `requireOrg` returns 403 when there is no active organisation. `azp` is validated against `ALLOWED_ORIGIN` (plus localhost origins in dev) through `authorizedParties` in `apps/worker/src/middleware/auth.ts`.
  - Tenant scoping: `orgId` is put on the Hono context by the middleware. Routes read it with `c.get('orgId')`.

## Monitoring & Observability

**Error Tracking:**
- None detected (no Sentry or similar SDK in either `package.json`)

**Logs:**
- `console.error` in the worker (for example `[auth] clerkMiddleware threw` in `apps/worker/src/middleware/auth.ts`)
- Cloudflare Workers observability, enabled in `apps/worker/wrangler.jsonc` (`"observability": { "enabled": true }`)

## CI/CD & Deployment

**Hosting:**
- Cloudflare Workers for the API (`apps/worker`, deploy with `wrangler deploy`)
- Cloudflare static assets for the web SPA (`apps/web/wrangler.jsonc`, `dist/`)
- Neon for the database

**CI Pipeline:**
- GitHub Actions. `.github/workflows/ci.yml` runs typecheck, tests and the web build on Node 22.
- Software-factory workflows (`.github/workflows/change-ids.yml`, `factory.yml`, `factory-ci-relay.yml`, `factory-digest.yml`) call `jatwell93/software-factory` reusable workflows pinned to a commit SHA. They use the `CLAUDE_CODE_OAUTH_TOKEN` repository secret. The name is noted here, and its value is not recorded.

## Environment Configuration

**Required env vars (names only):**
- Worker secrets: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `DATABASE_URL`, `ALLOWED_ORIGIN`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `FRED_ENCRYPTION_KEY`; optional `STRIPE_PRICE_ID_PRO`, `STRIPE_PRICE_ID_ENTERPRISE`
- Worker plain var: `FRED_API_BASE_URL` (in `apps/worker/wrangler.jsonc`)
- Web build: `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_WORKER_URL`

**Secrets location:**
- Production worker secrets: Cloudflare, set with `wrangler secret put`. They must never be placed in `wrangler.jsonc`. `FRED_ENCRYPTION_KEY` must never be added to `vars`.
- Local development: `apps/worker/.dev.vars` (gitignored). Template: `apps/worker/.dev.vars.example`.
- Web local config: `apps/web/.env` (gitignored). Template: `apps/web/.env.example`.
- GitHub Actions: repository secret `CLAUDE_CODE_OAUTH_TOKEN`.

## Webhooks & Callbacks

**Incoming:**
- `POST /stripe/webhook` in `apps/worker/src/routes/webhook.ts`. It is mounted before the Clerk middleware in `apps/worker/src/index.ts` because Stripe sends no Clerk token. The Stripe signature is verified with `STRIPE_WEBHOOK_SECRET`. Event IDs are de-duplicated in `processed_webhook_events`, using a direct `neon()` insert.
- GitHub webhook events drive the software-factory workflows under `.github/workflows/` (PR, review and comment events). These are not application endpoints.

**Outgoing:**
- Stripe API calls (checkout, portal, session retrieval) from `apps/worker/src/routes/billing.ts`
- FRED Office API calls from `apps/worker/src/lib/fred-client.ts` (`GET /fred-office/store`)
- Clerk backend calls for token verification (`@clerk/backend`, `@hono/clerk-auth`)
- Neon database connections from the worker (`@neondatabase/serverless`)

---

*Integration audit: 2026-12-28*
