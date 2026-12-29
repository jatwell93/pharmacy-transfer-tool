# Roadmap: PharmIQ Stock Transfer

## Milestones

- ✅ **v1.0 MVP** — Phases 1–10 (shipped 2026-04-13) — full-stack rebuild on Cloudflare/NEON/Clerk stack with matching algorithm, multi-store upload, freemium billing, brand UI, and PDF export
- ✅ **v1.1 Reporting & Tiered Billing** — Phases 11–15 (shipped 2026-05-13) — dead stock charts, cost report panel, and 3-tier billing system
- ✅ **v1.2 Insights & Listings** — Phases 16–19 (shipped 2026-06-17) — department/ranged columns, 4-way result filters, responsive table, Ethical Exchange PDF export, and dead stock scorecard
- 🔄 **v1.3 FRED API Integration** — Phases 20–23 (in progress) — encrypted FRED key storage, item/stock/ROU data pull, async job architecture, sync UI with tier gating

## Phases

<details>
<summary>✅ v1.0 MVP (Phases 1–10) — SHIPPED 2026-04-13</summary>

- [x] Phase 1: Foundation (3/3 plans) — completed 2026-03-29
- [x] Phase 2: Logic Audit (2/2 plans) — completed 2026-03-29
- [x] Phase 3: File Upload Pipeline (4/4 plans) — completed 2026-03-30
- [x] Phase 4: Matching Algorithm (2/2 plans) — completed 2026-03-31
- [x] Phase 5: Freemium and Billing (3/3 plans) — completed 2026-04-12
- [x] Phase 6: Brand, UI and Export (2/2 plans) — completed 2026-04-12
- [x] Phase 7: Fix is_ranged Schema and Pipeline (1/1 plan) — completed 2026-04-12
- [x] Phase 8: Phase 04 Verification (1/1 plan) — completed 2026-04-12
- [x] Phase 9: Requirements and Roadmap Documentation Sync (1/1 plan) — completed 2026-04-13
- [x] Phase 10: Fix schema.sql + .dev.vars.example + webhook test + subscriptions.status DEFAULT (1/1 plan) — completed 2026-04-13

</details>

<details>
<summary>✅ v1.1 Reporting & Tiered Billing (Phases 11–15) — SHIPPED 2026-05-13</summary>

- [x] Phase 11: Schema Migration (1/1 plan) — completed 2026-04-15
- [x] Phase 12: Cost Column Parser + Summary Endpoint (2/2 plans) — completed 2026-04-17
- [x] Phase 13: Charts (2/2 plans) — completed 2026-04-18
- [x] Phase 14: Cost Report UI (1/1 plan) — completed 2026-04-19
- [x] Phase 15: 3-Tier Billing (2/2 plans, UAT ✓ 2026-05-13) — completed 2026-04-26

</details>

<details>
<summary>✅ v1.2 Insights & Listings (Phases 16–19) — SHIPPED 2026-06-17</summary>

- [x] Phase 16: Department + Ranged Column Parsing (2/2 plans) — completed 2026-05-14
- [x] Phase 17: Table Filters + Responsive Layout (2/2 plans) — completed 2026-05-14
- [x] Phase 18: Ethical Exchange Export (3/3 plans) — completed 2026-06-01
- [x] Phase 19: Dead Stock Scorecard (9/9 plans) — completed 2026-06-14

Full phase details archived in [milestones/v1.2-ROADMAP.md](./milestones/v1.2-ROADMAP.md).
Milestone audit: [milestones/v1.2-MILESTONE-AUDIT.md](./milestones/v1.2-MILESTONE-AUDIT.md) (passed — 15/15 requirements).

</details>

### v1.3 FRED API Integration (Phases 20–23)

- [ ] **Phase 20: FRED Connection + Encrypted Key Storage** — Credential foundation: AES-256-GCM key encryption, NEON schema (fred_connections + fred_sync_jobs + RLS), Test Connection via /store, store selection, disconnect/rotate, Pro/Enterprise server-side gate, Free-tier upgrade CTA
- [ ] **Phase 21: FRED Client + Transform + ROU Derivation** — Pure logic layer: fred-client.ts, Zod schema validation, fred-transform.ts (itemsToDeadStockRows + salesToRouRows), store-scoped DELETE, isScript/refund exclusion, configurable ROU window, department-id resolution — all unit-tested in isolation
- [ ] **Phase 22: Async Job Architecture** — Two-endpoint pattern: POST /fred/sync returns jobId (202), GET /fred/sync/:jobId processes one store per invocation, fred_sync_jobs state machine, partial-failure handling, stale-job expiry — no poll-loop inside a single Worker request
- [ ] **Phase 23: Sync UI + Source Badges** — On-demand Sync button, client setInterval poll loop, stage-label progress, success/failure feedback, last-synced timestamp, per-store source badges; tier gate verified via Phase 20 backend enforcement
- [x] **Phase 24: Health Version** (completed 2026-12-28)
- [x] **Phase 25: Version Label Polish** (completed 2026-12-29)

## Phase Details

<details>
<summary>✅ v1.0–v1.2 phase details archived</summary>

Phase details for Phases 1–19 are archived in the respective milestone files:
- Phases 1–10: `.planning/milestones/v1.0-ROADMAP.md`
- Phases 11–15: `.planning/milestones/v1.1-ROADMAP.md`
- Phases 16–19: `.planning/milestones/v1.2-ROADMAP.md`

</details>

### Phase 20: FRED Connection + Encrypted Key Storage
**Goal**: Pro/Enterprise users can securely connect their FRED Office account — API key encrypted and stored per-org in NEON, connection verified against the live FRED /store endpoint, store list visible and configurable, key rotatable or removable, Free-tier gate enforced server-side from day one
**Depends on**: Phase 19 (v1.2 complete)
**Requirements**: FRED-01, FRED-02, FRED-03, FRED-04, FRED-13, FRED-14
**Success Criteria** (what must be TRUE):
  1. After saving an API key, the raw NEON column contains only ciphertext + IV — no plaintext key is readable in any log, response body, or database row
  2. Clicking "Test Connection" with a valid key shows "Connected" status; an invalid key shows a clear failure message — both outcomes confirmed against the live QAT /store endpoint
  3. A connected user can see which store numbers their FRED key covers and toggle which stores to include in future syncs
  4. A connected user can disconnect or replace the stored API key; after disconnect the connection status resets to unconnected
  5. A Free-tier user visiting the FRED integration page sees a locked teaser with an upgrade CTA, not a broken form; the connection API routes return 403 for Free-tier JWTs (server-side, not client-only)
  6. Org A's JWT cannot retrieve or decrypt Org B's stored FRED key (NEON RLS isolation confirmed)
**Plans**: TBD
**UI hint**: yes

### Phase 21: FRED Client + Transform + ROU Derivation
**Goal**: The system can fetch item stock/cost/department and sales data from FRED QAT, validate every payload with Zod, transform it into the existing dead_stock and rou_data shapes, and write it with a store-scoped DELETE — all logic proven by unit tests before any async orchestration exists
**Depends on**: Phase 20
**Requirements**: FRED-05, FRED-06, FRED-07, FRED-08
**Success Criteria** (what must be TRUE):
  1. Unit tests confirm that sales rows with isScript === 1 are excluded from the ROU sum, and that saleType !== 'Sale' rows (returns/adjustments) are also excluded — fixture covers both cases
  2. Unit tests confirm the ROU denominator matches the configured window (3, 6, or 12 months) — a 3-month fixture does not divide by 12
  3. An integration smoke test seeds two stores in NEON, syncs one via FRED, and asserts the second store's dead_stock and rou_data rows are untouched (store-scoped DELETE verified)
  4. A Zod validation failure on a malformed FRED payload surfaces a clear error and leaves dead_stock/rou_data unchanged — no partial corrupt write
  5. departmentId integers from FRED items-async are resolved to department name strings in dead_stock.department — match results show text names, not numeric IDs
**Plans**: TBD

### Phase 22: Async Job Architecture
**Goal**: The system manages a FRED sync as a stateful async job — POST initiate returns a jobId immediately, each GET status invocation processes exactly one store's full FRED fetch+transform+write cycle, partial store failures are captured without aborting other stores, and stale jobs self-expire
**Depends on**: Phase 21
**Requirements**: FRED-09, FRED-12
**Success Criteria** (what must be TRUE):
  1. POST /api/fred/sync returns HTTP 202 with a jobId within 500ms — no FRED network call is made during the POST handler
  2. Successive GET /api/fred/sync/:jobId calls each advance the job by one store; the response includes current_store, stores_done, and stores_total so a client can display progress
  3. A code search of routes/fred-sync.ts confirms no sleep(), setInterval(), or recursive fetch-poll loop inside any request handler — the no-held-open constraint is enforced by inspection
  4. When one store's FRED fetch fails, the job records that store's error in fred_sync_jobs and continues processing the remaining stores — the final status distinguishes partial success from clean success
  5. A job row that remains in status "running" for more than 10 minutes is transitioned to status "error" on the next GET invocation — no job stays stuck indefinitely
**Plans**: TBD

### Phase 23: Sync UI + Source Badges
**Goal**: Pro/Enterprise users can trigger an on-demand "Sync from FRED" action from the UI, watch stage-by-stage progress while the job runs, see success or per-store failure feedback on completion, and verify via store card badges that each store's data source and freshness are unambiguous
**Depends on**: Phase 22
**Requirements**: FRED-10, FRED-11
**Success Criteria** (what must be TRUE):
  1. Clicking "Sync from FRED" disables the button immediately and shows stage labels ("Fetching stock data...", "Fetching sales history...", "Processing...") that update as the job progresses — no blank spinner at any stage
  2. After a successful sync, store cards display a source badge ("FRED Sync · 12-mo ROU · 2h ago") with the configured ROU window and a last-synced timestamp — badge is visually distinct from "Manual Upload"
  3. When a store fails mid-sync, the UI names the failing store and shows an actionable error message; stores that succeeded show their updated source badges unchanged
  4. After sync completes, the store list refetches automatically and the UI reflects updated source badges and last-synced timestamps without a manual page refresh
  5. Free-tier users see a server-enforced locked state on the sync panel (403 from backend); a Pro/Enterprise upgrade CTA is displayed — the gate cannot be bypassed by modifying client state (enforced by Phase 20 backend gate, verified here in the sync UI context)
**Plans**: TBD
**UI hint**: yes

### Phase 24: Health Version

**Goal:** `GET /api/health` returns the worker's version and the web app shows it to signed-in users. This is the software factory's trial phase and runs before the FRED phases.
**Requirements**: TBD
**Depends on:** None
**Plans:** 2/2 plans complete

Plans:
**Wave 1**
- [x] 24-01-PLAN.md — Return the worker version from GET /api/health

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 24-02-PLAN.md — Show the API version in the web app sidebar

**Cross-cutting constraints:** <!-- gsd:generated -->
- D-03: the plan runs from start to finish with no checkpoint
- D-06: no protected path is edited

### Phase 25: Version Label Polish

**Goal:** Close the four findings the Phase 24 review left open: the sidebar's version label stays in place when the user changes page, and a malformed version is covered by a test. This is the software factory's second trial and runs before the FRED phases.
**Requirements**: TBD
**Depends on:** Phase 24
**Plans:** 2/2 plans complete

Plans:
**Wave 1**
- [x] 25-01-PLAN.md — Test a version that is not a string, and tidy two small review findings

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 25-02-PLAN.md — Keep the API version in the sidebar when the user changes page

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1–10 (MVP) | v1.0 | 19/19 | Complete | 2026-04-13 |
| 11–15 (Reporting & Billing) | v1.1 | 8/8 | Complete | 2026-05-13 |
| 16. Department + Ranged Column Parsing | v1.2 | 2/2 | Complete | 2026-05-14 |
| 17. Table Filters + Responsive Layout | v1.2 | 2/2 | Complete | 2026-05-14 |
| 18. Ethical Exchange Export | v1.2 | 3/3 | Complete | 2026-06-01 |
| 19. Dead Stock Scorecard | v1.2 | 9/9 | Complete | 2026-06-14 |
| 20. FRED Connection + Encrypted Key Storage | v1.3 | 0/TBD | Not started | - |
| 21. FRED Client + Transform + ROU Derivation | v1.3 | 0/TBD | Not started | - |
| 22. Async Job Architecture | v1.3 | 0/TBD | Not started | - |
| 23. Sync UI + Source Badges | v1.3 | 0/TBD | Not started | - |
| 24. Health Version | v1.3 | 2/2 | Complete - Executed | 2026-12-28 |
| 25. Version Label Polish | v1.3 | 2/2 | Complete - Executed | 2026-12-29 |
