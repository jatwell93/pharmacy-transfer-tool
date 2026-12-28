---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
<!-- refreshed: 2026-12-28 -->
# Architecture

**Analysis Date:** 2026-12-28

## System Overview

```text
┌─────────────────────────────────────────────────────────────┐
│            Browser: React SPA (Vite, Clerk, React Router)    │
│                    `apps/web/src`                            │
├──────────────────┬──────────────────┬───────────────────────┤
│  Pages           │  Hooks           │  PDF components       │
│ `pages/*.tsx`    │ `hooks/*.ts`     │ `components/*PDF.tsx` │
└────────┬─────────┴────────┬─────────┴──────────┬────────────┘
         │  fetch + Clerk Bearer token (`useFetch`)│
         ▼                  ▼                     ▼
┌─────────────────────────────────────────────────────────────┐
│        Cloudflare Worker: Hono app (`apps/worker/src/index.ts`) │
│  CORS → stripe webhook (public) → clerkAuth → requireOrg     │
├──────────────────┬──────────────────┬───────────────────────┤
│ routes/*.ts      │ matcher.ts       │ lib/parser.ts,        │
│ (HTTP handlers)  │ (pure algorithm) │ lib/plans.ts, fred-*  │
└────────┬─────────┴────────┬─────────┴──────────┬────────────┘
         │                  │                     │
         ▼                  ▼                     ▼
┌─────────────────────────────────────────────────────────────┐
│  `db/client.ts` withOrgContext / direct neon() transactions   │
└─────────────────────────────┬───────────────────────────────┘
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  NEON Postgres (RLS forced per org) — `db/schema.sql`,       │
│  `db/migrations/*.sql`                                        │
└─────────────────────────────────────────────────────────────┘

External: Clerk (JWT verification, sessions), Stripe (checkout,
portal, webhooks), FRED Office API (QAT, in progress).
```

## Repository Shape

The repo is two independent npm apps with no root `package.json`. Each app has its own dependencies, build, and tests. They share no code at build time. The contract between them is the HTTP API documented below.

- `apps/web` - React 19 SPA deployed to Cloudflare Pages.
- `apps/worker` - Hono API deployed to Cloudflare Workers.

## Pattern Overview

**Overall:** Two-tier client/API split. A thin-ish React SPA talks to a stateless Hono API on Cloudflare Workers, which owns all business logic and all database access. Multi-tenancy is enforced at the request boundary (Clerk org id) and again at the database layer (Postgres row-level security).

**Key Characteristics:**
- No server-side rendering and no shared package between the apps. The web app's only coupling to the API is `VITE_WORKER_URL` plus the response shapes it reads.
- The worker is stateless per request. It builds a fresh Neon HTTP client for each call. There is no connection pool and no in-memory cache across requests.
- Auth is two-stage middleware applied to `/api/*`. The org id always comes from the verified token, never from the request body or query.
- Business logic is pure where it matters. `apps/worker/src/matcher.ts` has no I/O and is driven by `apps/worker/src/routes/match.ts`, which does the DB reads and writes around it.
- Database migrations are hand-applied SQL files. Nothing runs them on deploy.

## Layers

**Web presentation (`apps/web/src`):**
- Purpose: Render dashboards, upload flow, match results, billing, and PDF exports.
- Location: `apps/web/src/pages/`, `apps/web/src/components/`
- Contains: React function components, Tailwind styling, Recharts charts, `@react-pdf/renderer` documents.
- Depends on: `apps/web/src/hooks/` for all server state, Clerk for session and org.
- Used by: `apps/web/src/main.tsx` through `App.tsx` routes.

**Web data access (`apps/web/src/hooks`):**
- Purpose: Wrap API calls and local state for each page.
- Location: `apps/web/src/hooks/`
- Contains: `useFetch.ts` (token-attaching fetch), plus per-resource hooks such as `useStores.ts`, `useMatchRun.ts`, `useUsage.ts`, `useScorecard.ts`, `useDeadStockSummary.ts`.
- Depends on: `useFetch`, `@clerk/react`.
- Used by: Pages and components.

**Worker HTTP layer (`apps/worker/src/routes`):**
- Purpose: Parse and validate request input, call the DB and pure logic, shape JSON responses.
- Location: `apps/worker/src/routes/`
- Contains: One Hono sub-app per file (`upload.ts`, `match.ts`, `billing.ts`, `dead-stock-summary.ts`, `scorecard.ts`, `health.ts`, `webhook.ts`).
- Depends on: `db/client.ts`, `matcher.ts`, `lib/*`, `middleware/auth.ts`.
- Used by: `apps/worker/src/index.ts`, which mounts each one.

**Worker domain logic (`apps/worker/src/matcher.ts`, `apps/worker/src/lib`):**
- Purpose: Matching algorithm, file parsing, plan limits, FRED client and crypto.
- Location: `apps/worker/src/matcher.ts`, `apps/worker/src/lib/parser.ts`, `apps/worker/src/lib/plans.ts`, `apps/worker/src/lib/fred-client.ts`, `apps/worker/src/lib/fred-crypto.ts`, `apps/worker/src/lib/utils.ts`
- Contains: Pure functions and types. `matchTransfers()` in `matcher.ts` is the core. `ALGORITHM-SPEC.md` in the same directory is its reference.
- Depends on: Nothing I/O-bound (matcher, plans). `parser.ts` uses SheetJS for XLSX. `fred-crypto.ts` uses WebCrypto.
- Used by: Routes.

**Data access (`apps/worker/src/db`):**
- Purpose: Tenant-scoped transactions against Neon.
- Location: `apps/worker/src/db/client.ts`, `apps/worker/src/db/schema.sql`, `apps/worker/src/db/migrations/`
- Contains: `withOrgContext()` helper, schema, numbered migrations 001 to 004.
- Depends on: `@neondatabase/serverless`.
- Used by: Routes.

## Data Flow

### Primary Request Path: Match Run

1. The React page `apps/web/src/pages/MatchPage.tsx` calls `useMatchRun` (`apps/web/src/hooks/useMatchRun.ts`), which posts `{ monthsCoverTarget, storeFilter? }` through `useFetch` with a Clerk Bearer token.
2. `apps/worker/src/index.ts` applies CORS, then `clerkAuth` and `requireOrg` from `apps/worker/src/middleware/auth.ts` to `/api/*`. The verified `orgId` is stored with `c.set('orgId', ...)`.
3. `apps/worker/src/routes/match.ts` (`POST /api/match`) validates `monthsCoverTarget` (1 to 24). It reads `plan_tier` from `subscriptions` via a direct `neon()` transaction that sets the JWT claims.
4. For non-enterprise plans, the route gates on distinct store count from `rou_data` through `withOrgContext()` in `apps/worker/src/db/client.ts`, then enforces the match-run quota with an atomic counter update on `usage_meters`.
5. The route loads dead-stock and ROU rows for the org and runs `matchTransfers()` from `apps/worker/src/matcher.ts` once per dead-stock store. Results and warnings are merged and deduplicated.
6. The response `{ results, warnings }` returns to the hook, and the page renders `DeadStockChart`, `PostMatchChart`, and `CostReport`. `TransferReportPDF.tsx` or `EthicalExchangePDF.tsx` render on demand.

### Upload Flow

1. `apps/web/src/components/UploadModal.tsx` (via `UploadPage.tsx`) posts a FRED Office CSV or XLSX export to `POST /api/upload`.
2. `apps/worker/src/routes/upload.ts` calls `parseRouFile()` or `parseDeadStockFile()` from `apps/worker/src/lib/parser.ts`. It finds the header row and maps columns through `HEADER_ALIASES`.
3. Rows are written inside `withOrgContext()` to `stores`, `rou_data`, `dead_stock`, and `dead_stock_snapshots`.
4. `GET /api/stores` and `GET /api/snapshot-exists` serve the store cards and upload status.

### Billing Flow

1. `apps/web/src/pages/BillingPage.tsx` calls `POST /api/billing/create-checkout`, which creates a Stripe Checkout Session in `apps/worker/src/routes/billing.ts`.
2. Stripe calls `POST /stripe/webhook` (`apps/worker/src/routes/webhook.ts`). This route is mounted before the auth middleware, verifies the Stripe signature with `constructEventAsync`, and dedupes via `processed_webhook_events`.
3. `checkout.session.completed` and `customer.subscription.updated/deleted` write `subscriptions.plan_tier`. The match route reads that tier on each run.

**State Management:**
- Server state lives in NEON Postgres. The worker holds none between requests.
- Client state is local to hooks. Clerk owns the session and active organisation.

## Key Abstractions

**Org-scoped transaction (`withOrgContext`):**
- Purpose: Run tenant queries so RLS sees the org id.
- Examples: `apps/worker/src/db/client.ts`, used by `apps/worker/src/routes/upload.ts`, `scorecard.ts`, `dead-stock-summary.ts`, `match.ts`.
- Pattern: Calls `sql.transaction()` with `set_config('request.jwt.claims', ...)` first, then the caller's query. The callback must be synchronous. Non-tenant paths (`match.ts` plan read, `webhook.ts`) call `neon()` directly, as their file comments explain.

**Plan limits:**
- Purpose: Single source of truth for tier caps.
- Examples: `apps/worker/src/lib/plans.ts` (`PLAN_LIMITS`, keyed by `free`, `pro`, `enterprise`).
- Pattern: Enterprise uses `Infinity` limits and bypasses checks. The legacy `paid` value maps to `pro`.

**Match result model:**
- Purpose: Typed shape shared by matcher, route, and UI.
- Examples: `DeadStockItem`, `RouItem`, `MatchResult`, `DestinationMatch`, `UnmatchedItem` in `apps/worker/src/matcher.ts`. Web mirrors them in `apps/web/src/hooks/useMatchRun.ts`.
- Pattern: Hand-duplicated types. There is no shared package, so changes must be made in both places.

**Auth context:**
- Purpose: Carry the verified org id through handlers.
- Examples: `apps/worker/src/middleware/auth.ts`, `apps/worker/src/types.ts` (`Variables.orgId`).
- Pattern: Read with `c.get('orgId')`. Never accept an org id from input.

## Entry Points

**Worker:**
- Location: `apps/worker/src/index.ts` (exports the Hono app as default; Wrangler serves it).
- Triggers: HTTPS requests from the web app and from Stripe.
- Responsibilities: Global CORS, webhook routing, `/api/*` auth, route mounting.

**Web:**
- Location: `apps/web/src/main.tsx` (renders `ClerkProvider`, `BrowserRouter`, `App`).
- Triggers: Browser load.
- Responsibilities: Provider setup, Clerk appearance, route table.

**Web routes (`apps/web/src/App.tsx`):**
- `/sign-in` - `SignIn.tsx`, public.
- `/org-setup` - `OrgSetup.tsx`, signed in, no org required.
- `/`, `/upload`, `/match`, `/billing` - signed in with an active org, via `ProtectedRoute` in `apps/web/src/components/ProtectedRoute.tsx`.
- `*` redirects to `/`.

## Architectural Constraints

- **Threading:** Single-threaded per Worker isolate. No worker threads or background jobs. Long work runs inside the request.
- **Global state:** `apps/worker/src/routes/webhook.ts` creates a module-scope `Stripe.createSubtleCryptoProvider()`. `apps/worker/src/index.ts` creates the root Hono app at module scope. No mutable shared state.
- **Circular imports:** None observed between `routes/`, `lib/`, and `db/`. `lib/utils.ts` imports the `orgId` type from Hono context, not from routes.
- **Middleware order:** `index.ts` must mount `webhookRoute` before `app.use('/api/*', clerkAuth, requireOrg)`. Reversing this breaks Stripe webhooks with 401.
- **Transactions:** Neon HTTP transactions are non-interactive. Callbacks passed to `sql.transaction()` must be synchronous and return an array of query objects.
- **Migrations:** Applied manually from `apps/worker/src/db/migrations/`. Code and schema can drift if a migration is skipped.
- **FRED integration:** `lib/fred-client.ts` and `lib/fred-crypto.ts` are in progress. `FRED_API_BASE_URL` points at the QAT environment in `apps/worker/wrangler.jsonc`.

## Anti-Patterns

### Using `withOrgContext` with an async callback

**What happens:** A caller passes an `async` function or awaits inside the `fn` callback given to `withOrgContext` in `apps/worker/src/db/client.ts`.
**Why it's wrong:** Neon's HTTP transaction API builds the query array synchronously. An async callback yields a promise where it expects query objects, and the transaction fails or silently runs the wrong queries.
**Do this instead:** Build the query inside the callback with `tx\`...\`` and return it directly, as `apps/worker/src/routes/match.ts` does around line 78.

### Reading the org id from the request body

**What happens:** A handler reads `orgId` from `c.req.json()` or a query string.
**Why it's wrong:** Any caller could scope the request to another tenant. RLS only protects if the claim is correct.
**Do this instead:** Use `c.get('orgId')` set by `apps/worker/src/middleware/auth.ts`.

### Using the owner role for the worker connection

**What happens:** `DATABASE_URL` points at `neondb_owner`.
**Why it's wrong:** The owner bypasses row-level security, so tenant isolation falls back to application code only.
**Do this instead:** Connect as `pharmiq_app`, as described in `CLAUDE.md` and `SETUP.md`.

### Duplicating types across apps without a contract

**What happens:** Result types are re-declared in `apps/web/src/hooks/useMatchRun.ts` and `apps/worker/src/matcher.ts`.
**Why it's wrong:** A field rename on one side compiles fine on the other and fails only at runtime.
**Do this instead:** When changing a response shape, update both files in the same change and cover it in the matching tests (`apps/worker/src/__tests__/match.test.ts`, `apps/web/src/__tests__/`).

## Error Handling

**Strategy:** Return JSON errors from route handlers. Auth middleware returns 401 or 403 before handlers run. Handlers wrap DB work in `try/catch` and map failures to 500 JSON.

**Patterns:**
- Errors use the shape `{ error }`, plus `field` when one form field is at fault. Example: `apps/worker/src/routes/match.ts` returns 400 for an invalid `monthsCoverTarget`.
- Auth failures: `clerkAuth` returns 401 with `{ error: 'Authentication error' }`. `requireOrg` returns 403 with `{ error: 'Active Clerk organisation required' }`.
- Stripe webhook failures return a non-2xx status so Stripe retries. Duplicate events are acknowledged after the dedupe insert.
- Web hooks surface errors through their return state. Pages render messages from there.

## Cross-Cutting Concerns

**Logging:** `console.error` in the worker (for example `apps/worker/src/middleware/auth.ts`). No structured logger is wired up.

**Validation:** Hand-written checks inside each route (for example the 1 to 24 range in `match.ts`). File parsing validates headers through `findHeaderRow` and `buildColumnMap` in `apps/worker/src/lib/parser.ts`.

**Authentication:** Clerk JWT verified by `@hono/clerk-auth` in `apps/worker/src/middleware/auth.ts`. `authorizedParties` comes from `ALLOWED_ORIGIN`, with localhost ports added in dev.

**Authorization (plan tier):** Enforced in the worker by `apps/worker/src/routes/match.ts` and `apps/worker/src/lib/utils.ts` (`requireProTier`). The web UI reflects the tier but does not enforce it.

---

*Architecture analysis: 2026-12-28*
