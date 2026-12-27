<!-- GSD:project-start source:PROJECT.md -->
## Project

**PharmIQ Stock Transfer**

A dead-stock matching tool for Australian pharmacy groups. Pharmacy managers upload ROU (Rate of Usage) and dead-stock reports exported from FRED Office for each store. The system identifies which stores hold dead stock that other stores in the network can sell, and recommends transfers capped at a user-defined months-cover limit to prevent receiving stores from becoming overstocked. Part of the PharmIQ platform ("Smart Ops. Better Margins.").

**Core Value:** A pharmacy manager uploads all store reports and instantly sees exactly which stores should exchange dead stock — with a months-cover cap so receiving stores never become overstocked.

### Constraints

- **Stack**: Cloudflare Workers (Node) + Pages (React) + NEON Postgres + Clerk — must match companion app stack
- **Auth**: Clerk — already integrated in companion app, users will be the same
- **Data**: NEON Postgres — replaces SQLite; must support multi-tenant (per-org) data scoping
- **Deployment**: Cloudflare Pages/Workers — no traditional server, no Python
- **Business model**: Free tier = 1 match run/month; must be enforced in backend
- **Market**: Australian pharmacies — FRED Office export formats are the integration surface
<!-- GSD:project-end -->

<!-- GSD:stack-start source:codebase/STACK.md -->
## Technology Stack

Two independent npm apps, both TypeScript. There is no root `package.json`: install and run each app on its own. CI uses Node 22.

| App           | What it is     | Main libraries                                                                                   |
| ------------- | -------------- | ------------------------------------------------------------------------------------------------ |
| `apps/web`    | React frontend | React 19, Vite 6, React Router 7, Tailwind 4, Clerk, Recharts, `@react-pdf/renderer`             |
| `apps/worker` | API            | Hono on Cloudflare Workers, Clerk (`@hono/clerk-auth`), Neon serverless driver, Stripe, SheetJS  |

### Commands

Run from the repo root:

```bash
npm ci --prefix apps/web                 # install (same for apps/worker)
npm run dev --prefix apps/web            # Vite dev server
npm run dev --prefix apps/worker         # wrangler dev

npm test --prefix apps/web
npm run typecheck --prefix apps/web
npm run build --prefix apps/web
npm test --prefix apps/worker -- --run   # without --run it watches
npm run typecheck --prefix apps/worker
```

CI (`.github/workflows/ci.yml`) runs the tests and type checks for both apps, and the web build. Run them before you open a PR.

### Configuration

- Web: `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_WORKER_URL`; see `apps/web/.env.example`.
- Worker: bindings are typed in `apps/worker/src/types.ts` (`Env`). Local values go in `.dev.vars`; see `apps/worker/.dev.vars.example`. Production secrets are set with `wrangler secret put` and never go in `wrangler.jsonc`.
- `FRED_API_BASE_URL` is a plain var in `apps/worker/wrangler.jsonc` and points at FRED's QAT environment. Read the comment there before changing it.

The old Django and Create React App code (`stock_transfer_project/`, `dead-stock-tranfer-app/`) is git-ignored and may still be on disk. Do not read it as current. `SETUP.md` and `.planning/codebase/` still describe it.
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

- TypeScript `strict` in both apps. The web app also fails on unused locals and parameters.
- Components are PascalCase files (`StoreCard.tsx`), hooks are `useX.ts`, and worker routes are kebab-case files in `src/routes/`.
- JSX uses the automatic runtime: import only the React names you use, never `React` itself.
- Worker tests live in `apps/worker/src/__tests__/` and run in the Workers runtime. Web tests sit next to the component or in `apps/web/src/__tests__/` and run in jsdom.
- Colours come from the CSS variables in `apps/web/src/index.css`, such as `var(--ink)` and `var(--chart-1)`. See `DESIGN.md`.
- API errors are JSON: `{ error }`, plus `field` when one form field is at fault.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

The web app calls the worker over HTTPS with a Clerk token. The worker checks the token, then reads and writes Neon Postgres.

### Worker (`apps/worker/src`)

- `index.ts` mounts the Stripe webhook first, because Stripe sends no Clerk token. Every `/api/*` route then passes `clerkAuth` (401) and `requireOrg` (403). Keep that order.
- `middleware/auth.ts` puts the verified `orgId` on the context. Read it with `c.get('orgId')`. Never take an org id from the body or query.
- `db/client.ts`: `withOrgContext` runs one query in a transaction with the org set for row-level security. Use it for tenant data. Its callback must be synchronous. `match.ts` and `webhook.ts` call `neon()` directly, for reasons in their comments.
- `matcher.ts` is the pure matching algorithm. `ALGORITHM-SPEC.md` is its reference.
- `lib/parser.ts` reads FRED Office CSV and XLSX exports. `lib/plans.ts` holds the limits for each plan.
- `lib/fred-client.ts` and `lib/fred-crypto.ts` are the FRED API integration, which is in progress.

| Method | Path                                       | File                    |
| ------ | ------------------------------------------ | ----------------------- |
| POST   | `/stripe/webhook`                          | `webhook.ts`            |
| GET    | `/api/health`                              | `health.ts`             |
| POST   | `/api/upload`                              | `upload.ts`             |
| GET    | `/api/stores`                              | `upload.ts`             |
| GET    | `/api/snapshot-exists`                     | `upload.ts`             |
| POST   | `/api/match`                               | `match.ts`              |
| GET    | `/api/dead-stock-summary`                  | `dead-stock-summary.ts` |
| GET    | `/api/scorecard`                           | `scorecard.ts`          |
| GET    | `/api/usage`                               | `billing.ts`            |
| POST   | `/api/billing/create-checkout`             | `billing.ts`            |
| GET    | `/api/billing/checkout-session/:sessionId` | `billing.ts`            |
| POST   | `/api/billing/create-portal-session`       | `billing.ts`            |

### Database

- `db/schema.sql` is the base schema and `db/migrations/` holds numbered SQL files. They are applied by hand; nothing runs them on deploy.
- Every tenant table has `org_id` and a forced row-level security policy. A new table needs both, plus grants to `pharmiq_app`.
- The worker connects as `pharmiq_app`. `neondb_owner` bypasses row-level security, so never use it in `DATABASE_URL`.

### Web (`apps/web/src`)

- `App.tsx` holds the routes: `/sign-in`, `/org-setup`, `/`, `/upload`, `/match`, `/billing`. `ProtectedRoute` requires sign-in and, with `requireOrg`, an active organisation.
- `hooks/useFetch.ts` adds the Clerk token to API calls. Use it instead of calling `fetch` directly.
- PDF exports are React components (`TransferReportPDF.tsx`, `EthicalExchangePDF.tsx`), loaded on demand.
<!-- GSD:architecture-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd:quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd:debug` for investigation and bug fixing
- `/gsd:execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.

Exception: a software factory run has no GSD commands. It follows its `run-spec` or `babysit-pr` skill and `AGENTS.md` instead, and builds from the same `.planning/` files. Do not run `/gsd-execute-phase` on a phase the factory is building.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd:profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
