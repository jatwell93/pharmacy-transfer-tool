---
gsd_state_version: "1.0"
milestone: v1.3
milestone_name: FRED API Integration (Phases 20–23)
current_phase: 20
current_phase_name: FRED Connection + Encrypted Key Storage
status: executing
stopped_at: Phase 25 complete, ready to execute Phase 20
last_updated: "2026-12-29T11:41:01.423Z"
last_activity: 2026-12-29
last_activity_desc: Phase 25 complete, transitioned to Phase 20
state_head: fe06d70ec1de84bda623e3150298945a38f57513
progress:
  total_phases: 6
  completed_phases: 2
  total_plans: 8
  completed_plans: 5
  percent: 38
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-06-18)

**Core value:** A pharmacy manager uploads all store reports and instantly sees exactly which stores should exchange dead stock — with a months-cover cap so receiving stores never become overstocked.
**Current focus:** Phase 20 — fred-connection-encrypted-key-storage

## Current Position

Phase: 20 — FRED Connection + Encrypted Key Storage
Plan: 1 of 4 complete (20-02). 20-01 code is committed but paused at its manual checkpoints (migration 004, FRED_ENCRYPTION_KEY), so it has no summary. Plan 03 (fred-connection.ts route) is the next code. Not yet deployed to Cloudflare as far as the repo shows: local dev needs FRED_ENCRYPTION_KEY in apps/worker/.dev.vars
Status: In progress
Last activity: 2026-12-29 — Phase 25 complete, transitioned to Phase 20. Reminder from quick task 261216-jil: migration 004 must be re-run by hand as neondb_owner

Progress: [████░░░░░░] 38% (2/6 phases)

## v1.3 Phases

| Phase | Name | Requirements | Status |
|-------|------|--------------|--------|
| 20 | FRED Connection + Encrypted Key Storage | FRED-01..04, FRED-13, FRED-14 | In progress (1/4 plans) |
| 21 | FRED Client + Transform + ROU Derivation | FRED-05..08 | Not started |
| 22 | Async Job Architecture | FRED-09, FRED-12 | Not started |
| 23 | Sync UI + Tier Gating | FRED-10, FRED-11, FRED-13, FRED-14 | Not started |

## v1.2 Phases (completed)

| Phase | Name | Requirements | Status |
|-------|------|--------------|--------|
| 16 | Department + Ranged Column Parsing | TABLE-01, TABLE-02 | Complete |
| 17 | Table Filters + Responsive Layout | TABLE-03..07 | Complete |
| 18 | Ethical Exchange Export | EE-01..09 | Complete 2026-06-01 (UAT 10/10) |
| 19 | Dead Stock Scorecard | SCORE-01..04 | Complete 2026-06-08 |

## Performance Metrics

**Velocity:**

- Total plans completed: 20
- Average duration: -
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 07 | 1 | - | - |
| 08 | 1 | - | - |
| 09 | 1 | - | - |
| 12 | 2 | - | - |
| 13 | 2 | - | - |
| 19 | 9 | - | - |
| 24 | 2 | - | - |
| 25 | 2 | - | - |

**Recent Trend:**

- Last 5 plans: -
- Trend: -

*Updated after each plan completion*
| Phase 01-foundation P01 | 25 | 2 tasks | 14 files |
| Phase 01-foundation P03 | 525004 | 1 tasks | 4 files |
| Phase 02-logic-audit P01 | 160 | 2 tasks | 2 files |
| Phase 02-logic-audit P02 | 135 | 2 tasks | 2 files |
| Phase 03-file-upload-pipeline P01 | 182 | 2 tasks | 4 files |
| Phase 03-file-upload-pipeline P02 | 402 | 2 tasks | 4 files |
| Phase 03-file-upload-pipeline P03 | 60 | 3 tasks | 11 files |
| Phase 03-file-upload-pipeline P04 | 4 | 2 tasks | 2 files |
| Phase 04-matching-algorithm P01 | 268 | 2 tasks | 3 files |
| Phase 04-matching-algorithm P02 | 247 | 2 tasks | 4 files |
| Phase 07-is-ranged-schema-fix P01 | 45 | 4 tasks | 7 files |
| Phase 10 P01 | 10 | 3 tasks | 3 files |
| Phase 18 P01 | 8 min | 4 tasks | 4 files |
| Phase 18 P02 | 3 min | 3 tasks | 2 files |
| Phase 18 P03 | ~10 min | 2 tasks | 2 files |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- Roadmap: Workers Paid plan is a hard manual prerequisite before Phase 1 can begin — upgrade account before writing any code
- Roadmap: Logic Audit (Phase 2) precedes the algorithm port (Phase 4) — correctness dependency, not optional
- Roadmap: Freemium billing (Phase 5) scoped as its own phase — Stripe integration is non-trivial
- Roadmap: `@neondatabase/serverless` HTTP driver chosen over Hyperdrive for v1 (simpler; swap at db.ts factory layer if latency becomes measurable)
- [Phase 01-foundation]: cloudflarePool used instead of defineWorkersConfig in @cloudflare/vitest-pool-workers@0.13.5 (removed API)
- [Phase 01-foundation]: NEON withOrgContext uses synchronous tx callback returning NeonQueryInTransaction — async callbacks not supported by NEON HTTP transaction API
- [Phase 01-foundation]: authorizedParties set from ALLOWED_ORIGIN env var to prevent Invalid azp errors in production (Clerk JWT azp claim validation)
- [Phase 01-foundation]: allowHeaders and allowMethods added to Worker CORS — required for preflight OPTIONS requests to pass with Authorization header
- [Phase 01-foundation]: clerkMiddleware requires explicit secretKey and publishableKey from c.env in Cloudflare Workers — process.env is unavailable, SDK cannot auto-discover credentials
- [Phase 02-logic-audit]: RouItem.soh added as optional field to support months-cover cap formula, resolving D-03 interface gap from RESEARCH.md Open Question 1
- [Phase 02-logic-audit]: DataQualityWarning mechanism chosen for NaN handling — allows caller to display quality info without aborting match run
- [Phase 02-logic-audit]: Sell-through filter uses inclusive boundary (>= not >) — destination at exact soh/12 boundary is included, matching Django behavior
- [Phase 02-logic-audit]: destSOH defaults to 0 via nullish coalescing when RouItem.soh absent — conservative cap fills to cover target when no destination SOH data
- [Phase 03-file-upload-pipeline]: SheetJS installed from CDN tarball (xlsx-0.20.3) for XLSX parsing in Workers environment
- [Phase 03-file-upload-pipeline]: NaN chosen over 0 for non-numeric rou/soh values to preserve data quality signal for matcher
- [Phase 03-file-upload-pipeline]: File size check done on file.size before arrayBuffer() per RESEARCH Pitfall 3 — prevents Workers memory overflow
- [Phase 03-file-upload-pipeline]: DELETE + UNNEST INSERT pattern used for store data replace — two sequential withOrgContext calls due to synchronous callback constraint
- [Phase 03-file-upload-pipeline]: 413 tests use actual 6 MB File content (not Object.defineProperty mock) — Workers pool environment requires real file size for .size property
- [Phase 03-file-upload-pipeline]: useFetch stabilised with ref pattern to prevent infinite render loop caused by Clerk session refreshes recreating fetchApi on every render
- [Phase 03-file-upload-pipeline]: authorizedParties expanded to include localhost:5173 and localhost:5174 — Vite allocates either port depending on availability
- [Phase 03-file-upload-pipeline]: Org FK upsert added before store insert in upload route — ensures org row exists in NEON before FK constraint is checked on first upload
- [Phase 03-file-upload-pipeline]: 03-03 worktree branch merged to main before verification — upload.ts and index.ts route mount were on a diverged worktree branch
- [Phase 03-file-upload-pipeline]: Mock sequences must be updated whenever route handler adds or reorders withOrgContext calls — comment the call order in each test
- [Phase 04-matching-algorithm]: rou_data query omits is_ranged (column does not exist); RouItem.isRanged set to false for all rou_data rows
- [Phase 04-matching-algorithm]: Warning deduplication uses sku+field composite key Set to prevent duplicate warnings across multi-store match runs
- [Phase 04-matching-algorithm]: overflowY via inline style (not Tailwind class) to combine with calc() maxHeight
- [Phase 04-matching-algorithm]: Flat items array with pre-computed top/height for virtualization — no library dependency
- [Phase 07-is-ranged-schema-fix]: isRanged read from r.is_ranged in match.ts RouItem construction — not hardcoded false (INT-01 fix)
- [Phase 07-is-ranged-schema-fix]: RANGED_TRUTHY Set reused in parseRouFile — mirrors parseDeadStockFile pattern; no duplication
- [Phase 07-is-ranged-schema-fix]: UNNEST boolean array pattern (unnest(boolean[])) used for ROU INSERT is_ranged column — reused from dead_stock INSERT
- [Phase 07-is-ranged-schema-fix]: Ranged-first sort test uses soh:10 (not soh:100) — soh:100 yields minRequiredRou>8, excluding both destination stores via sell-through filter
- [Phase 10]: subscriptions.status DEFAULT changed from 'inactive' to 'free' — aligns with orgs.plan='free' default and billing route logic
- [Phase 10]: schema.sql stores table gains store_number TEXT (nullable) — no migration needed as this is the canonical DDL
- [Phase 16]: Department HEADER_ALIASES uses exact-match strings: ["Department", "Dept", "Dept.", "Drug Dept", "Product Department"] — case-sensitive
- [Phase 16]: department TEXT column on dead_stock is nullable (no DEFAULT) — null from pre-migration rows coerced to "" in match route
- [Phase 16]: MIGRATION APPLIED 2026-05-13: ALTER TABLE dead_stock ADD COLUMN IF NOT EXISTS department TEXT; (run as neondb_owner)
- [Phase 17-01]: filteredResults feeds flatItems (virtualization) but not PostMatchChart or CostReport — charts/cost use unfiltered results
- [Phase 17-01]: storeFilter matches either sourceStore or bestMatch.store (inclusive OR) — one filter catches both ends of a transfer
- [Phase 17-01]: minUnits filters on bestMatch.qtyToTransfer only (primary match); sub-rows inherit parent visibility
- [Phase ?]: [Phase 18-01]: matchTransfers captures items with no SKU in rouData index AND items failing sell-through/months-cover as unmatched
- [Phase ?]: [Phase 18-01]: sourceStore added by match.ts during aggregation, not inside matchTransfers, to preserve pure function contract
- [Phase 18-02]: EthicalExchangePDF uses portrait A4 (no orientation prop) — landscape would misalign D-13 column flex ratios
- [Phase 18-02]: Free-tier upgrade button calls /api/billing/create-checkout with tier: 'pro' directly — not via handleUpgrade which depends on upgradeTo state being non-null from a 429/403 error
- [Phase 18-02]: colMuted color for EE blank cells is #94A3B8 (lighter than TransferReportPDF #475569) to visually signal pharmacist fill-in fields
- [Phase 18-03]: EthicalExchangePDF switched to landscape A4 with re-balanced 10-col flex — deliberately reverses 18-02 portrait decision (the goal of this plan)
- [Phase 18-03]: EE suggested price = cost × (1 − discount/100), a discounted offload price BELOW cost; header shows basis as "Suggested Price (X% off)" per UAT-6 "configurable % off cost"
- [Phase 18-03]: EE PDF rows grouped by sourceStore (alpha-sorted) with teal sub-heading bands; groups use wrap={false} to avoid splitting a store across pages
- [Phase 18-03]: discount selector (5/10/15/20/25%, default 20%) placed on its own row above the EE candidate table per user direction during execution
- [v1.3 Roadmap]: FRED sync uses store-scoped DELETE (AND store_number = $store) not full-org DELETE — syncing one store must not wipe other stores' manually-uploaded data
- [v1.3 Roadmap]: AES-256-GCM key encryption (Web Crypto) with KEK in FRED_ENCRYPTION_KEY Worker Secret — no plaintext period acceptable; must be provisioned before Phase 20 deploy
- [v1.3 Roadmap]: Two-endpoint async pattern chosen (POST returns 202+jobId; GET processes one store per invocation) — Durable Objects, Queues, Workflows, and ctx.waitUntil() all rejected
- [v1.3 Roadmap]: zod@^4.0.5 is the only new npm package — all other stack additions use existing Workers-native APIs
- [v1.3 Roadmap]: FRED-sourced rows default isRanged=false — FRED items-async has no ranged/formulary flag; deferred to FRED-F04
- [v1.3 Roadmap]: Builds against QAT base URL (api-qat.fred.com.au) via FRED_API_BASE_URL env var — production URL confirmed later
- [Phase 20-02]: hexToBytes validates exactly 64 hex chars before any crypto.subtle call — malformed KEK fails closed synchronously
- [Phase 20-02]: encryptApiKey returns full ciphertext+GCM-auth-tag concatenated as base64 — tag travels with ciphertext, never stored separately
- [Phase 20-02]: normalizeStores accepts storeNumber/store_number/StoreNumber field aliases — FRED /store shape LOW confidence, defensive aliases required
- [Phase 24-01]: health.ts uses a named JSON import of `version` from package.json, so only the version string is bundled, not scripts or dependencies
- [Phase 24-02]: useApiVersion swallows every failure and returns null, so the sidebar label is informational and never breaks the shell

- [Phase 25-01]: A version that is a number or an object is covered by two silent test cases; removing the typeof check in useApiVersion.ts makes exactly those two fail
- [Phase 25-02]: useApiVersion keeps the version in a module-level variable for the page load (no localStorage or context); a failure stores nothing, so the next page asks again

### Roadmap Evolution

- Phase 10 added: fix schema.sql + .dev.vars.example + webhook.test.ts failure + subscriptions.status DEFAULT naming
- v1.2 Phases 16–19 added: department/ranged parsing, table filters, EE export, scorecard
- v1.3 Phases 20–23 added: FRED API integration (2026-06-18)
- Phase 24 added: Health Version
- Phase 25 added: Version Label Polish

### Pending Todos

- (none — NP-1 and NP-2 resolved 2026-05-13)
- 2026-06-16: completed `pie-chart-store-count-flicker` (fixed — chart stays mounted across refetches; browser-verified) and `apply-cr02-index-migration-003-rerun` (migration 003 applied to live NEON, index confirmed; worker redeployed)
- v1.3 prerequisite: provision FRED_ENCRYPTION_KEY Worker Secret (`wrangler secret put FRED_ENCRYPTION_KEY`) before Phase 20 deploy — 256-bit hex KEK; failure to provision before deploy = plaintext key risk

### Blockers/Concerns

- Manual action required before Phase 20 deploy: `wrangler secret put FRED_ENCRYPTION_KEY` must be run to provision the AES-256-GCM KEK. The Worker will not start without it.
- Phase 20 open question: confirm whether a single FRED API key covers multiple stores or each store requires a separate key. Validate with a live QAT key before building the store selection UI flow.

### Quick Tasks Completed

| # | Description | Date | Commit | Directory |
|---|-------------|------|--------|-----------|
| 260513-q01 | Phase 14 gap closure — D-13, D-14, test mock regression | 2026-05-13 | (see below) | [260513-q01-phase14-gap-closure](./quick/260513-q01-phase14-gap-closure/) |
| 260608-t8q | Dashboard nav link + clickable logo in sidebar | 2026-06-08 | 6072fe4 | [260608-t8q-add-a-dashboard-navigation-link-to-the-a](./quick/260608-t8q-add-a-dashboard-navigation-link-to-the-a/) |
| 261216-jil | Fix Phase 20 code-review findings (SSRF allowlist, error mapping, tier allowlist, AAD crypto, migration 004) | 2026-12-16 | 10d742c | [261216-jil-fix-phase-20-code-review-findings-ssrf-e](./quick/261216-jil-fix-phase-20-code-review-findings-ssrf-e/) |

## Session Continuity

Last session: 2026-06-19T09:33:00Z
Stopped at: Phase 25 complete, ready to execute Phase 20
Resume file: .planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md

## Operator Next Steps

- Provision FRED_ENCRYPTION_KEY Worker Secret before Phase 20 deploy
- Run `/gsd-plan-phase 20` to plan Phase 20 (FRED Connection + Encrypted Key Storage)
