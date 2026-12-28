---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
# Technology Stack

**Analysis Date:** 2026-12-28

## Languages

**Primary:**
- TypeScript (strict) - All application code in `apps/web/src/` (React frontend) and `apps/worker/src/` (Hono API on Cloudflare Workers)

**Secondary:**
- SQL - Base schema `apps/worker/src/db/schema.sql` and numbered migrations in `apps/worker/src/db/migrations/` (e.g. `002-v1.1-schema.sql`, `004-fred-integration.sql`)
- CSS (Tailwind 4 utilities plus CSS variables) - `apps/web/src/index.css`
- SVG - Brand assets imported by `apps/web/src/components/AppShell.tsx` from `brand-identity/logo/`

## Runtime

**Environment:**
- Node.js 22 - Pinned in CI (`.github/workflows/ci.yml`, `node-version: '22'`). No `.nvmrc` at the root or in either app.
- Cloudflare Workers runtime for the API - `apps/worker/wrangler.jsonc` sets `compatibility_date` `2026-03-01` and `compatibility_flags: ["nodejs_compat_v2"]`. Observability is enabled.
- Browser for the web app (Vite build output in `apps/web/dist`).

**Package Manager:**
- npm (no workspaces; no root `package.json`)
- Each app is installed on its own: `npm ci --prefix apps/web` and `npm ci --prefix apps/worker`
- Lockfiles: present for both apps (`apps/web/package-lock.json`, `apps/worker/package-lock.json`); CI caches on both.

## Frameworks

**Core (web, `apps/web`):**
- React 19 (`react`, `react-dom` `^19.3.1`) - UI; entry `apps/web/src/main.tsx`
- React Router 7 (`react-router` `^7.0.0`) - Routing; routes declared in `apps/web/src/App.tsx`
- Clerk React (`@clerk/react` `^6.22.4`) - Auth UI and session hooks
- Recharts (`recharts` `^3.11.3`) - Charts (`DeadStockChart.tsx`, `PostMatchChart.tsx`)
- `@react-pdf/renderer` `^4.9.2` - PDF export (`TransferReportPDF.tsx`, `EthicalExchangePDF.tsx`), loaded on demand
- Lucide React (`lucide-react` `^0.462.0`) - Icons
- Fontsource (`@fontsource/atkinson-hyperlegible-next`, `@fontsource/source-code-pro`) - Self-hosted fonts

**Core (worker, `apps/worker`):**
- Hono (`hono` `^4.12.9`) - HTTP router and middleware (`cors`, `factory`); entry `apps/worker/src/index.ts`
- `@hono/clerk-auth` `^3.1.2` - `clerkMiddleware` and `getAuth` in `apps/worker/src/middleware/auth.ts`
- `@clerk/backend` `^3.41.0` - Clerk token verification backend
- `@neondatabase/serverless` `^1.2.2` - Postgres over HTTP/WebSocket (`neon()` and transactions)
- Stripe SDK (`stripe` `^22.0.0`) - Billing and webhooks; uses `Stripe.createFetchHttpClient()` for Workers compatibility
- SheetJS (`xlsx` pinned to `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`) - Parsing XLSX exports in `apps/worker/src/lib/parser.ts`. Installed from the SheetJS CDN tarball, not the npm registry.

**Testing:**
- Vitest - Web `vitest` `^4.1.5`, run in jsdom (`@testing-library/react` `^16.3.3`, `@testing-library/jest-dom` `^6.9.1`, `jsdom` `^29.0.2`). Worker `vitest` `^4.1.2` with `@cloudflare/vitest-pool-workers` `^0.23.0`, so tests run in the Workers runtime.

**Build/Dev:**
- Vite `^6.0.0` with `@vitejs/plugin-react` `^4.7.0` - Web dev server and build (`npm run build --prefix apps/web` runs `vite build`)
- Tailwind CSS 4 (`tailwindcss` `^4.0.0`, `@tailwindcss/vite` `^4.3.5`) - Styling; colours via CSS variables in `apps/web/src/index.css`
- Wrangler `^4.177.0` - Worker dev (`wrangler dev`), deploy (`wrangler deploy`) and type generation (`wrangler types`). Scripts are in `apps/worker/package.json`.
- TypeScript - Web `^5.6.0` (typecheck: `tsc -b --noEmit`, config `apps/web/tsconfig.json`, `tsconfig.app.json`, `tsconfig.node.json`); worker `^6.0.2` (typecheck: `tsc --noEmit`)
- `@cloudflare/workers-types` `^5.20261223.1` and `@types/node` `^22.0.0` - Type definitions for the worker

## Key Dependencies

**Critical:**
- `hono` - The whole API surface; every route in `apps/worker/src/routes/` mounts on it
- `@neondatabase/serverless` - The only database client. `apps/worker/src/db/client.ts` (`withOrgContext`) and `apps/worker/src/routes/match.ts`, `apps/worker/src/routes/webhook.ts` call `neon()` directly
- `@clerk/react` and `@hono/clerk-auth` / `@clerk/backend` - Authentication on both sides
- `stripe` - Subscriptions, checkout, customer portal and webhook signature verification
- `xlsx` (SheetJS 0.20.3) - Required for FRED Office XLSX exports
- `@react-pdf/renderer` - Client-side PDF generation for reports

**Infrastructure:**
- `wrangler` - Build, dev and deploy of the worker. The web app's `apps/web/wrangler.jsonc` declares a static asset site (`assets.directory: ./dist`, `not_found_handling: single-page-application`), so the SPA is served as Cloudflare static assets.
- `vitest` with `@cloudflare/vitest-pool-workers` - Worker test runtime

## Configuration

**Environment (names only; values are never stored in the repo):**
- Web build-time variables (read via `import.meta.env` in `apps/web/src/main.tsx` and `apps/web/src/hooks/useFetch.ts`):
  - `VITE_CLERK_PUBLISHABLE_KEY` - Clerk publishable key
  - `VITE_WORKER_URL` - Base URL of the worker API
  - Template: `apps/web/.env.example`
- Worker bindings are typed in `apps/worker/src/types.ts` (`Env`):
  - Secrets set with `wrangler secret put`: `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `DATABASE_URL`, `ALLOWED_ORIGIN`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `STRIPE_PRICE_ID_PRO`, `STRIPE_PRICE_ID_ENTERPRISE`, `FRED_ENCRYPTION_KEY`
  - Plain vars in `apps/worker/wrangler.jsonc`: `FRED_API_BASE_URL` (currently `https://api-qat.fred.com.au/apis/v1.2`, the FRED QAT environment; the file comment says to read it before changing)
  - Local values: `apps/worker/.dev.vars` (gitignored), template `apps/worker/.dev.vars.example`
- `ALLOWED_ORIGIN` serves as the CORS origin, the Clerk `authorizedParties` source, and the base for Stripe success/cancel/return URLs (`apps/worker/src/routes/billing.ts`).

**Build:**
- `apps/web/vite.config.ts` - Vite plugins (React, Tailwind)
- `apps/worker/wrangler.jsonc` - Worker name `pharmiq-stock-transfer-worker`, entry `src/index.ts`
- `apps/web/wrangler.jsonc` - Static asset config for the web build
- `apps/web/tsconfig*.json`, `apps/worker/tsconfig*.json` - TypeScript configs (strict)

**CI:**
- `.github/workflows/ci.yml` - On pull requests and pushes to `main`: `npm ci`, typecheck and tests for `apps/worker`; `npm ci`, typecheck, tests and `vite build` for `apps/web`. Node 22, npm cache keyed on both lockfiles.
- Other workflows under `.github/workflows/` (`change-ids.yml`, `factory-ci-relay.yml`, `factory-digest.yml`, `factory.yml`) are generated by the software-factory tool and pin a reusable workflow by commit SHA.

## Platform Requirements

**Development:**
- Node.js 22 and npm
- Install each app separately (`npm ci --prefix apps/web`, `npm ci --prefix apps/worker`)
- Local `apps/worker/.dev.vars` and `apps/web/.env.local`-style values from the `.example` templates
- Postgres access through a Neon connection string that uses the `pharmiq_app` role (DDL is run by hand as `neondb_owner` in the Neon SQL editor)

**Production:**
- Cloudflare Workers for the API (`wrangler deploy`)
- Cloudflare Pages/Workers static assets for the web SPA
- Neon Postgres (serverless driver, HTTP transactions)
- Clerk for identity and organisations
- Stripe for billing

---

*Stack analysis: 2026-12-28*
