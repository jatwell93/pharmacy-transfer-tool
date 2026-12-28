---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
# Codebase Structure

**Analysis Date:** 2026-12-28

## Directory Layout

```
pharmacy-transfer-tool/
├── apps/
│   ├── web/                    # React 19 SPA (Vite, Cloudflare Pages)
│   │   ├── src/
│   │   │   ├── pages/          # Route-level screens
│   │   │   ├── components/     # Shared UI, charts, PDF documents
│   │   │   ├── hooks/          # API and state hooks
│   │   │   ├── __tests__/      # Web tests (jsdom)
│   │   │   ├── App.tsx         # Route table
│   │   │   ├── main.tsx        # Entry: providers, router
│   │   │   └── index.css       # Design tokens as CSS variables
│   │   ├── public/             # Static assets (favicon)
│   │   └── wrangler.jsonc      # Pages/Worker config
│   └── worker/                 # Hono API (Cloudflare Workers)
│       ├── src/
│       │   ├── routes/         # HTTP handlers, one Hono app per file
│       │   ├── middleware/     # Clerk auth, org gate
│       │   ├── lib/            # Parser, plans, FRED client/crypto, utils
│       │   ├── db/             # Neon client, schema, migrations
│       │   ├── __tests__/      # Worker tests (Workers runtime)
│       │   ├── matcher.ts      # Pure matching algorithm
│       │   ├── ALGORITHM-SPEC.md
│       │   ├── index.ts        # Worker entry, route mounting
│       │   └── types.ts        # Env and context Variables
│       ├── wrangler.jsonc      # Worker config and non-secret vars
│       └── worker-configuration.d.ts
├── brand-identity/             # Logo, tokens, guidelines (design assets)
├── brand-identity-pharma-apps/ # Second copy of brand assets, with mockups
├── design-system/pharmiq/      # MASTER.md design-system notes
├── sample-data/                # Sample FRED-style CSVs for manual testing
├── .github/workflows/          # CI and software-factory workflows
├── .claude/                    # Project skills and settings
├── .githooks/                  # pre-commit and pre-push hooks
├── .planning/                  # GSD planning artifacts (not app code)
├── CLAUDE.md, AGENTS.md        # Agent and project instructions
├── DESIGN.md, PRODUCT.md       # Design and product notes
└── factory.config.yml          # Software-factory configuration
```

Git-ignored legacy trees (`stock_transfer_project/`, `dead-stock-tranfer-app/`) may still be on disk. They are the old Django and CRA code and are not part of the current system. Do not read them as current.

## Directory Purposes

**`apps/web/src/pages/`:**
- Purpose: One component per route.
- Contains: `Dashboard.tsx`, `UploadPage.tsx`, `MatchPage.tsx`, `BillingPage.tsx`, `OrgSetup.tsx`, `SignIn.tsx`.
- Key files: `apps/web/src/pages/MatchPage.tsx` (match run and results), `apps/web/src/pages/MatchPage.ee-gate.test.tsx` (enterprise gate test).

**`apps/web/src/components/`:**
- Purpose: Reusable UI and report documents.
- Contains: Store cards, upload modal, charts (`DeadStockChart.tsx`, `PostMatchChart.tsx`), scorecard, cost report, layout (`AppShell.tsx`, `NavItem.tsx`), route guard (`ProtectedRoute.tsx`), PDF documents (`TransferReportPDF.tsx`, `EthicalExchangePDF.tsx`), and `pdfTheme.ts`.
- Key files: `apps/web/src/components/ProtectedRoute.tsx`, `apps/web/src/components/UploadModal.tsx`.
- Note: Some tests sit next to the component (`DeadStockScorecard.test.tsx`, `UploadModal.test.tsx`, `EthicalExchangePDF.test.tsx`).

**`apps/web/src/hooks/`:**
- Purpose: Data access and client state. Each hook maps to one API resource.
- Contains: `useFetch.ts` (attaches Clerk token), `useStores.ts`, `useMatchRun.ts`, `useUsage.ts`, `useScorecard.ts`, `useDeadStockSummary.ts`.
- Key files: `apps/web/src/hooks/useFetch.ts`.

**`apps/web/src/__tests__/`:**
- Purpose: Page-level and shared web tests.
- Contains: `BillingPage.test.tsx`, `UpgradeModal.test.tsx`, `setup.ts` (jsdom setup).

**`apps/worker/src/routes/`:**
- Purpose: HTTP surface. One file per route group.
- Contains: `health.ts`, `upload.ts`, `match.ts`, `billing.ts`, `dead-stock-summary.ts`, `scorecard.ts`, `webhook.ts`.
- Key files: `apps/worker/src/routes/match.ts` (usage metering and match), `apps/worker/src/routes/webhook.ts` (Stripe, public).

**`apps/worker/src/middleware/`:**
- Purpose: Auth stages applied to `/api/*`.
- Contains: `auth.ts` (`clerkAuth`, `requireOrg`).

**`apps/worker/src/lib/`:**
- Purpose: Stateless helpers and integrations.
- Contains: `parser.ts` (CSV and XLSX reading, column mapping), `plans.ts` (`PLAN_LIMITS`), `fred-client.ts` and `fred-crypto.ts` (FRED integration, in progress), `utils.ts` (`toBool`, `requireProTier`).

**`apps/worker/src/db/`:**
- Purpose: Database access and schema.
- Contains: `client.ts` (`withOrgContext`), `schema.sql` (base schema with RLS), `migrations/` (numbered SQL: `001-add-store-number.sql`, `002-v1.1-schema.sql`, `003-snapshot-reporting-period.sql`, `004-fred-integration.sql`).

**`apps/worker/src/__tests__/`:**
- Purpose: Worker unit and route tests (run under Vitest in the Workers pool).
- Contains: One test file per route or module: `auth.test.ts`, `billing.test.ts`, `match.test.ts`, `matcher.test.ts`, `parser.test.ts`, `upload.test.ts`, `webhook.test.ts`, `fred-client.test.ts`, `fred-crypto.test.ts`, and others.

**`.github/workflows/`:**
- Purpose: CI (`ci.yml` runs tests, typecheck, and the web build) and software-factory automation (`factory*.yml`, `no-go-guard.yml`, `reviews-settled.yml`, `ocr-review.yml`).

**`brand-identity/`, `brand-identity-pharma-apps/`, `design-system/`:**
- Purpose: Brand and design-system sources. `DESIGN.md` at the root and the CSS variables in `apps/web/src/index.css` are the working references. Not imported by the apps.

## Key File Locations

**Entry Points:**
- `apps/worker/src/index.ts`: Worker app, mounts all routes.
- `apps/web/src/main.tsx`: Web entry, providers.
- `apps/web/src/App.tsx`: Web route table.

**Configuration:**
- `apps/web/vite.config.ts`, `apps/web/vitest.config.ts`: Web build and tests.
- `apps/web/tsconfig.app.json`: Web TypeScript (strict, fails on unused locals and parameters).
- `apps/worker/wrangler.jsonc`: Worker bindings and vars. `FRED_API_BASE_URL` lives here.
- `apps/worker/src/types.ts`: `Env` binding types.
- `apps/worker/.dev.vars.example`, `apps/web/.env.example`: Local config templates. Real `.dev.vars` and `.env` files stay uncommitted.
- `factory.config.yml`: Software-factory configuration.

**Core Logic:**
- `apps/worker/src/matcher.ts`: Matching algorithm.
- `apps/worker/src/routes/match.ts`: Match run orchestration and quota.
- `apps/worker/src/lib/parser.ts`: FRED file parsing.
- `apps/worker/src/lib/plans.ts`: Tier limits.

**Database:**
- `apps/worker/src/db/schema.sql`: Base schema, RLS policies.
- `apps/worker/src/db/migrations/`: Hand-applied migrations.

**Testing:**
- `apps/worker/src/__tests__/`: Worker tests.
- `apps/web/src/__tests__/`, and `*.test.tsx` beside components and pages: Web tests.
- `sample-data/`: Sample inputs for manual runs.

## Naming Conventions

**Files:**
- React components: PascalCase `.tsx` matching the export, for example `StoreCard.tsx`, `UploadModal.tsx`.
- Hooks: `useX.ts` camelCase, for example `useMatchRun.ts`.
- Worker routes: kebab-case `.ts` in `routes/`, for example `dead-stock-summary.ts`.
- Worker modules and libs: camelCase `.ts`, for example `matcher.ts`, `fred-client.ts`. Note that `fred-client.ts` mixes kebab-case, so new files in `lib/` should follow whichever is nearest.
- Migrations: three-digit prefix with kebab-case description, for example `004-fred-integration.sql`.
- Tests: `*.test.ts` or `*.test.tsx`, placed in `__tests__/` for the worker and in either place for the web.
- Pure-logic specs: uppercase `.md` next to the code, for example `ALGORITHM-SPEC.md`.

**Directories:**
- Lowercase, single word or kebab-case: `routes`, `middleware`, `dead-stock-summary` is a file, not a directory.

**Functions and identifiers:**
- Camel-case functions. Hono route variables are named `<name>Route` (`matchRoute`, `billingRoute`).

## Where to Add New Code

**New API endpoint:**
- Handler: new or existing file in `apps/worker/src/routes/` (kebab-case). Create a `new Hono<{ Bindings: Env; Variables: Variables }>()` and export it as default.
- Mount: add `app.route('/api', yourRoute)` in `apps/worker/src/index.ts`. Keep it after the `app.use('/api/*', ...)` line.
- Tenant queries: wrap with `withOrgContext` from `apps/worker/src/db/client.ts`.
- Tests: `apps/worker/src/__tests__/<name>.test.ts`.

**New database table:**
- Add `CREATE TABLE` plus `ENABLE` and `FORCE ROW LEVEL SECURITY` and an `org_id` column. Put it in a new numbered file in `apps/worker/src/db/migrations/` (next free number, for example `005-...sql`). Grant access to `pharmiq_app`. Apply by hand. Mirror into `apps/worker/src/db/schema.sql` if it is the base schema.

**New matching or parsing logic:**
- Pure algorithm changes: `apps/worker/src/matcher.ts`, and update `apps/worker/src/ALGORITHM-SPEC.md` in the same change.
- New FRED Office file format or header alias: `apps/worker/src/lib/parser.ts` (`HEADER_ALIASES`, `parseRouFile`, `parseDeadStockFile`).
- Tests: `apps/worker/src/__tests__/matcher.test.ts` or `parser.test.ts`.

**New tier limit:**
- `apps/worker/src/lib/plans.ts` (`PLAN_LIMITS`).

**New page:**
- Component: `apps/web/src/pages/<Name>.tsx` (PascalCase, default export).
- Route: add to `apps/web/src/App.tsx` inside `ProtectedRoute`. Use `requireOrg={true}` unless the page must work before an org exists.
- Data: new hook in `apps/web/src/hooks/useX.ts` that calls `useFetch`.

**New component:**
- Shared UI: `apps/web/src/components/<Name>.tsx`.
- Styling: use the CSS variables from `apps/web/src/index.css` (for example `var(--ink)`, `var(--chart-1)`). See `DESIGN.md`.
- PDF document: `apps/web/src/components/<Name>PDF.tsx`, loaded on demand, using `pdfTheme.ts` for font and colours.

**New hook:**
- Implementation: `apps/web/src/hooks/useX.ts`. Make API calls with `useFetch`, not raw `fetch`.

**Shared utilities:**
- Worker: `apps/worker/src/lib/utils.ts`.
- Web: there is no shared utils folder yet. Put helpers next to their only caller, or in `apps/web/src/components/pdfTheme.ts` for PDF-only values.

## Special Directories

**`apps/web/node_modules/`, `apps/worker/node_modules/`:**
- Purpose: Installed dependencies.
- Generated: Yes.
- Committed: No.

**`apps/worker/worker-configuration.d.ts`:**
- Purpose: Generated Cloudflare binding types.
- Generated: Yes (by Wrangler).
- Committed: Yes.

**`.planning/`:**
- Purpose: GSD planning artifacts, including `.planning/codebase/` (these documents).
- Generated: Partly (by GSD commands).
- Committed: Yes.

**`brand-identity/`, `brand-identity-pharma-apps/`:**
- Purpose: Design sources. Two copies exist; treat `brand-identity/` as the primary.
- Generated: No.
- Committed: Yes.

**`.claude/`, `.githooks/`:**
- Purpose: Agent skills and settings; git hooks (`pre-commit`, `pre-push`).
- Committed: Yes.

---

*Structure analysis: 2026-12-28*
