# Research Summary: v1.3 FRED API Integration

**Project:** PharmIQ Stock Transfer — v1.3 FRED API Integration
**Domain:** Third-party POS/ERP API integration on Cloudflare Workers + NEON Postgres
**Researched:** 2026-06-18
**Confidence:** HIGH

---

## Executive Summary

The v1.3 FRED API Integration adds a direct data-pull path for Pro/Enterprise pharmacy groups, eliminating the manual CSV/XLSX export step while keeping the existing matching engine, upload path, and Free-tier behaviour entirely unchanged. Research converged on a single clear architecture: client-driven two-endpoint polling (POST /api/fred/sync returns a NEON job UUID; client polls GET /api/fred/sync/:jobId every 2–3 seconds; each poll invocation processes one store's full FRED fetch/transform/ingest cycle). Heavier Cloudflare primitives — Durable Objects, Queues, Workflows, ctx.waitUntil() — were evaluated and explicitly rejected. None of them fit the on-demand, user-visible-progress requirement without adding bindings, billing dimensions, or deployment complexity that the milestone does not justify. The two-endpoint pattern adds zero new Cloudflare bindings and gives the UI a real progress signal.

The stack additions are minimal and deliberate: Zod 4 for runtime validation of FRED JSON envelopes at the API boundary (catches field renames and unexpected nulls before they corrupt NEON); AES-256-GCM via the Workers-native Web Crypto API for per-org FRED key encryption in NEON (KEK = FRED_ENCRYPTION_KEY Worker Secret); and native fetch + scheduler.wait for the FRED poll loop (no p-retry, no HTTP library). The only new npm package is zod@^4.0.5. Key storage uses NEON + app-level encryption, not Workers KV (eventually consistent, wrong store) and not Workers Secrets (deploy-time static, cannot create at runtime per org).

The dominant risks are data-correctness pitfalls in the ROU derivation and a structural pitfall in the async job architecture. On correctness: script dispensings (isScript === 1) must be excluded from the ROU sum, the store-scoped DELETE (AND store_number = $x) must replace the upload.ts full-org DELETE, and NEON boolean columns must use toBool() not Boolean() (a bug already fixed in v1.2, must not be reintroduced). On architecture: the Worker must never poll FRED in a loop inside a single request handler — tests on small QAT datasets will never hit the 30-second wall-clock limit, so this pitfall only surfaces in production. All 17 identified pitfalls map directly to phase success criteria; see the Pitfall-to-Phase Mapping in PITFALLS.md.

---

## Key Findings

### Recommended Stack

The existing v1.2 stack is unchanged. Three focused additions land in the Worker:

**Core additions:**

- **zod@^4.0.5** (Worker bundle): runtime validation of FRED JSON envelopes — catches FRED API field renames and unexpected nulls before they corrupt dead_stock or rou_data. Zod 4 is ~57% smaller than Zod 3; the Worker bundle is already dominated by SheetJS (~600 KB), so bundle impact is negligible. Added to apps/worker/package.json only.
- **FRED_ENCRYPTION_KEY Worker Secret**: a 256-bit hex Key Encryption Key (KEK) set via `wrangler secret put`. Combined with native crypto.subtle AES-256-GCM (no npm package), this encrypts per-org FRED API keys before writing ciphertext + IV to NEON. Plaintext key lives only in Worker memory for the duration of a request.
- **scheduler.wait()** (Cloudflare-native): used in the FRED poll loop instead of setTimeout wrapped in a Promise. Available since compatibility_date 2023-03-01; already satisfied by the Worker's 2026-03-01 date.

**What NOT to add:**

| Library/Primitive | Rejected Because |
|-------------------|-----------------|
| p-retry | Requires Node 22+; is-network-error dep uses browser globals absent in Workers; poll loop is protocol behaviour, not failure retry |
| axios / got / node-fetch | Native fetch is sufficient; Workers already use it for Stripe + Clerk calls |
| Cloudflare Queues | Correct for scheduled background sync (v1.4+); adds consumer Worker + queue binding not justified for on-demand pull with UI feedback |
| Cloudflare Durable Objects | Overkill for single-user sync; adds DO namespace binding + class wiring |
| Cloudflare Workflows | Deferred with scheduled sync to v1.4+ |
| ctx.waitUntil() for poll loop | 30-second cap after response; no way to communicate progress back to client |
| Workers KV for API key storage | Eventually consistent (60s propagation); freshly-saved key may not be readable at a different PoP |
| Workers Secrets for per-org keys | Deploy-time static; no runtime API to create per-org secrets |

**New files to create:**

| File | Purpose |
|------|---------|
| apps/worker/src/lib/fred-client.ts | fredGet, pollUntilReady, getStore, getItems, getSales, getDepartments, FredApiError |
| apps/worker/src/lib/fred-transform.ts | itemsToDeadStockRows, salesToRouRows — pure functions, no I/O |
| apps/worker/src/lib/fred-crypto.ts | encryptApiKey, decryptApiKey using crypto.subtle AES-256-GCM |
| apps/worker/src/lib/fred-schemas.ts | Zod schemas: FredItemSchema, FredSaleSchema, FredEnvelopeSchema |
| apps/worker/src/routes/fred-connection.ts | POST /fred/connect, GET /fred/status, DELETE /fred/disconnect |
| apps/worker/src/routes/fred-sync.ts | POST /fred/sync, GET /fred/sync/:jobId |
| apps/worker/src/db/migrations/004-fred-integration.sql | fred_connections + fred_sync_jobs DDL + RLS |
| web/src/pages/FredConnectionPage.tsx | API key input, store picker, test/save, connection status badge |
| web/src/components/FredSyncPanel.tsx | Sync trigger, progress display, last-synced timestamp |

**Modified files:** apps/worker/src/index.ts (two new route mounts), apps/worker/src/types.ts (add FRED_ENCRYPTION_KEY: string and FRED_API_BASE_URL: string to Env), wrangler.toml (add FRED_API_BASE_URL to [vars] and FRED_ENCRYPTION_KEY as a secret).

---

### Expected Features

All FRED API features are Pro/Enterprise only. Free tier keeps manual CSV/XLSX upload unchanged.

**Must have — Connection/Onboarding (Table Stakes):**
- API key entry form with encrypted per-org storage — the authentication surface; nothing else works without it
- Test Connection via synchronous GET /fred-office/store — validates the key is live; users expect this from any SaaS integration before committing to a sync
- Connection status indicator (connected/failed/disconnected) — returning users need an at-a-glance trust signal
- Disconnect action — clean off-ramp; any integration without one creates lock-in anxiety
- Store listing after connect — FRED keys are issued per-store; multi-store orgs must choose which stores to include
- Free-tier gate with upgrade CTA — consistent with existing Ethical Exchange pattern

**Must have — Sync Experience (Table Stakes):**
- "Sync from FRED" per-store button — the primary Pro/Enterprise action
- In-flight progress state with stage labels ("Fetching stock data...", "Fetching sales history...", "Processing...") — FRED async takes 10–60+ seconds; blank spinner causes duplicate-click/refresh
- Success confirmation with item count + date range
- Failure feedback with per-error-code actionable messages (401 = check key, 500 = retry, 400 = contact support)
- Last-synced timestamp on store cards — data freshness signal before running a match
- Per-store sync scope — matches the existing upload model (one store per operation)

**Must have — Source Clarity (Table Stakes):**
- Data source badge on store cards ("FRED Sync — 12-month ROU — 2 hours ago" vs "Manual Upload — [timestamp]")
- Re-sync vs re-upload clarity with latest-write-wins policy — prevents silent data mixing
- Store-scoped replace on sync completion — API sync replaces only that store's data; other stores' manual uploads are untouched

**Must have — ROU Configuration (Table Stakes):**
- Sales window selector: 3 / 6 / 12 / 24 months (default 12) — pharmacy buyers know ROU is time-sensitive; stored in fred_connections.rou_months
- Window shown in store card badge — managers must be able to verify what window produced the current data

**Should have — Differentiators (add after per-store sync is validated):**
- Sync all connected stores in one click (sequential, not parallel — avoids FRED rate pressure)
- Partial-failure summary per store (4 synced / 1 failed — results still usable)
- ROU window displayed in match results metadata ("ROU calculated from 12-month sales history (FRED API)")
- Connection health re-validation on Settings page load (catches expired/revoked keys)

**Defer to v1.3.x / v1.4:**
- Scheduled/background automatic sync — requires Cloudflare Cron Triggers, persistent job state, failure alerting; explicitly out of scope per PROJECT.md
- "What will sync?" preview before committing — high complexity; validate demand first
- Department-level ROU breakdown from FRED data

---

### Architecture Approach

The v1.3 architecture is "augment not replace": the FRED sync path and the CSV/XLSX upload path write to the same dead_stock and rou_data tables using the same DELETE + UNNEST INSERT pattern, and the matching engine (matcher.ts) reads from those tables without knowing or caring which source populated them. The only structural difference between the two paths is that FRED sync deletes at (org_id, store_number) scope rather than org_id scope — so syncing one store does not wipe other stores' manually-uploaded data. The transform layer (fred-transform.ts) replaces parser.ts for API-sourced data and must be a pure function with no I/O, testable in isolation.

**Major components:**

1. **fred-client.ts** — raw FRED HTTP: fredGet, pollUntilReady (using scheduler.wait), getStore, getItems, getSales, getDepartments; typed via Zod schemas; no DB or Worker env awareness
2. **fred-transform.ts** — pure transform: itemsToDeadStockRows(items, departmentMap) and salesToRouRows(sales, itemMap, months); no I/O; full unit test coverage in Phase 21
3. **fred-connection.ts** (route) — API key encrypt+save, test connection, read status, disconnect; tier gate on plan_tier
4. **fred-sync.ts** (route) — POST /fred/sync inserts job row and returns 202; GET /fred/sync/:jobId reads job state, processes one pending store per invocation (getDepartments -> getItems -> getSales -> transform -> five withOrgContext writes -> update job progress), returns status
5. **fred_connections table** — one row per org: api_key_encrypted, api_key_iv, base_url, selected_stores TEXT[], rou_months, last_synced_at
6. **fred_sync_jobs table** — one row per sync run: status, store_ids TEXT[], stores_done, stores_total, current_store, error_message, created_at, completed_at; stale jobs (created_at < NOW() - 10min with status running) auto-transitioned to error
7. **FredConnectionPage.tsx + FredSyncPanel.tsx** — UI: setInterval client poll every 2s on GET /api/fred/sync/:jobId; clears on status=done or error; tier gate hides FRED panel for Free users

**Key constraints carried forward unchanged:**
- withOrgContext callbacks must be synchronous single-expression arrow functions — no await inside tx() (NEON HTTP driver constraint, documented in PROJECT.md Key Decisions)
- orgId always from Clerk JWT, never from request body
- All new NEON tables must have org_id NOT NULL, org_id FK, RLS policy matching the existing dead_stock / rou_data pattern, and grant to pharmiq_app

---

### Critical Pitfalls

Seventeen pitfalls were identified across the four research files. The seven most consequential — those that either corrupt data silently, expose credentials, or get the entire async architecture wrong — are listed here. All seventeen are mapped to phase success criteria in PITFALLS.md.

1. **Script sales inflating ROU** — filter isScript === 0 before summing saleQty in salesToRouRows. isScript is an int (1/0), not a boolean; do not use truthy check. Unit test required: fixture with mixed isScript rows; assert script rows excluded from sum. Phase 21.

2. **Worker holding a request open during FRED async poll** — a multi-store sync easily exceeds the 30-second Worker wall-clock limit. Never poll FRED in a loop inside a single request handler. This pitfall only surfaces with real store data, not small QAT test sets — it will not be caught by development testing unless explicitly designed for. Correct pattern: POST returns 202 + jobId; client polls GET status endpoint; each GET invocation processes one store. Phase 22.

3. **Store-scoped DELETE replaced by full-org DELETE** — upload.ts does DELETE FROM rou_data WHERE org_id = $orgId (correct for full-org upload). FRED sync must be DELETE FROM rou_data WHERE org_id = $orgId AND store_number = $storeNumber. Copy-pasting the upload.ts delete silently wipes all stores' data when syncing one. Integration test required: seed two stores, sync one, assert other rows survive. Phase 21.

4. **FRED API key stored plaintext in NEON** — FredApiKey grants full read access to pharmacy sales, stock, costs, and patient account data. Encrypt with AES-256-GCM before any write; KEK in Worker Secret FRED_ENCRYPTION_KEY. Must be correct before any other FRED work proceeds — there is no acceptable temporary plaintext period. Phase 20.

5. **toBool trap reintroduced in FRED code paths** — NEON HTTP driver serialises SQL false as the string "false"; Boolean("false") is true. This bug was found and fixed in v1.2 Phase 19. Any new NEON boolean column in FRED tables must use toBool() from the shared utility, not Boolean() or !!. Code-search check in every phase. Phase 20 onwards.

6. **Cursor pagination dropping records** — FRED's lastUpdatedDate cursor must always start at 1900-01-01 for a full resync. Reusing a stored cursor from a prior run silently skips records. For v1.3, always use full-pull mode; store the final cursor for future incremental use but never read it in v1.3 logic. Phase 21.

7. **departmentId to name resolution missing** — FRED items-async returns departmentId (int), not a department name string. The existing dead_stock.department column stores a text name. Pre-fetch departments-async once per sync invocation, build a Map<departmentId, name>, resolve during item transform. Omitting this results in empty or numeric department values in match results. Phase 21.

---

## Implications for Roadmap

Phase numbering continues from v1.2 (which closed at Phase 19). v1.3 starts at Phase 20.

### Phase 20 — Connection Management + Key Storage

**Rationale:** Everything in v1.3 depends on a valid, encrypted FRED API key and a confirmed store list existing in NEON. This is the credential foundation — no FRED call can be made without it, and key encryption must be correct before any other FRED work proceeds (Pitfall 10, zero-tolerance).

**Delivers:** fred_connections + fred_sync_jobs NEON tables (migration 004) with RLS; FRED_ENCRYPTION_KEY Worker Secret provisioned; fred-crypto.ts (AES-256-GCM encrypt/decrypt); fred-client.ts with getStore (sync endpoint, used for Test Connection); routes/fred-connection.ts (POST /fred/connect, GET /fred/status, DELETE /fred/disconnect); FredConnectionPage.tsx (API key input, store picker, Test Connection button, status badge, Disconnect action); Pro/Enterprise tier gate; Free-tier upgrade CTA.

**Must avoid:** Pitfall 10 (plaintext key), Pitfall 11 (missing org_id scope on new tables), Pitfall 12 (QAT vs prod URL hardcoded), Pitfall 13 (toBool on any new boolean columns).

**Success criteria:** Raw NEON column confirmed non-readable string after key save; Org A JWT cannot read Org B row; FRED_BASE_URL is a Cloudflare env var not a string literal.

---

### Phase 21 — FRED Client + Transform (Pure Logic + ROU Derivation)

**Rationale:** Build and unit-test the transform layer before wiring any async job route. Pure functions (itemsToDeadStockRows, salesToRouRows) have no I/O dependencies and can be fully tested in isolation. Getting ROU derivation correct — especially the isScript filter, refund handling decision, per-item denominator, and store-scoped delete — before any orchestration code exists prevents data-correctness bugs from hiding behind async complexity.

**Delivers:** fred-client.ts extended with getItems, getSales, getDepartments, pollUntilReady; fred-schemas.ts Zod schemas for all FRED envelopes; fred-transform.ts with itemsToDeadStockRows (filtering inactive items via saleEndDate, resolving departmentId to name) and salesToRouRows (filtering isScript === 0, configurable months denominator from actual data span, net-vs-gross decision documented); ROU formula: sum(saleQty where isScript=0 and saleType='Sale') / months; fromDate = now minus N months, toDate = now, passed to /sales-async; integration smoke tests against QAT.

**Key decision to document before coding:** gross vs net for refund handling — choose one and document in KEY DECISIONS before writing salesToRouRows.

**Must avoid:** Pitfall 1 (isScript filter), Pitfall 2 (refund handling), Pitfall 3 (movements as velocity), Pitfall 4 (wrong denominator), Pitfall 5 (timezone boundary), Pitfall 6 (cursor), Pitfall 13 (toBool), Pitfall 14 (price vs cost), Pitfall 15 (inactive items), Pitfall 16 (async in tx()), Pitfall 17 (store-scoped DELETE).

**Success criteria:** Unit tests cover isScript filter, mixed saleType fixture, 3-month partial-period fixture (denominator = 3 not 12), inactive item exclusion, two-page cursor fixture, store-scoped DELETE integration test (Store B rows survive Store A sync).

---

### Phase 22 — Async Job Architecture + Orchestration

**Rationale:** With trusted FRED client functions and validated transform logic in place, the async job orchestration can be wired safely. This phase introduces the two-endpoint pattern and all job state management in NEON. The structural pitfall (Worker holding request open during poll) must be verified by design review before any code is written.

**Delivers:** routes/fred-sync.ts: POST /api/fred/sync (read fred_connections, decrypt key, INSERT job row, return 202 { jobId }); GET /api/fred/sync/:jobId (read job row; if pending/running: getDepartments -> getItems -> getSales -> transform -> five withOrgContext writes -> increment stores_done -> update current_store; if stores_done === stores_total: mark done, update last_synced_at); stale job expiry (10-minute timeout to status=error); route mounts in index.ts.

**Must avoid:** Pitfall 7 (Worker holding request open), Pitfall 8 (no max poll attempts / stuck jobs), Pitfall 9 (poll backoff / rate limiting), Pitfall 16 (async in tx()), Pitfall 17 (store-scoped DELETE).

**Success criteria:** Code search confirms no sleep/setInterval inside a fetch handler; stuck-pending job manual test surfaces error within 10 minutes; each withOrgContext callback is a synchronous single-expression arrow function.

---

### Phase 23 — Sync UI

**Rationale:** Frontend polling, progress display, and tier gating. With the backend job architecture proven in Phase 22, this phase wires the client poll loop and surfaces FRED sync in the existing upload/stores UI. Follows the same tier-gating pattern as Ethical Exchange.

**Delivers:** FredSyncPanel.tsx: store list from fred_connections.selected_stores, "Sync from FRED" per-store button, setInterval client poll every 2s on GET /api/fred/sync/:jobId, stage labels, success banner with item count + date range, per-error-code failure messages, last-synced timestamp on store cards, data source badge ("FRED Sync — 12-month ROU" vs "Manual Upload"), re-sync vs re-upload clarity (latest-write-wins labelling), Sync button disabled while job in-flight; Free-tier: FRED panel hidden with upgrade CTA (same pattern as Ethical Exchange EE-01 teaser).

**Must avoid:** Blank spinner without progress labels, no Retry button on failure, Free-tier user sees disabled button without explanation.

**Success criteria:** Manually set job to stuck-pending; UI surfaces recoverable error and Retry within timeout window. Free-tier user sees upgrade CTA, not a broken button. After sync completes, /stores list refetches and store cards show updated source badges and timestamps.

---

### Phase Ordering Rationale

- Phase 20 before everything: the credential foundation is a hard dependency; key encryption must be correct before any data touches NEON.
- Phase 21 before Phase 22: pure logic tested in isolation before orchestration; ROU correctness bugs are far easier to catch in unit tests than inside async orchestration context.
- Phase 22 before Phase 23: the backend job contract (request/response shapes, status enum, progress fields) must be stable before the UI is built against it.
- Differentiators (Sync All, partial-failure summary) deferred until per-store sync is validated in production — they depend on fred_sync_jobs multi-store tracking already established in Phase 22.

---

### Research Flags

**No phase in v1.3 needs /gsd-research-phase** — all four research files were produced in this research pass and are HIGH confidence. However, three open questions must be validated during execution rather than in a separate research phase:

- **Phase 20 — FRED key scope (per-store vs per-org):** Unconfirmed whether a single key accesses multiple stores or each store requires a separate key. The fred_connections schema (selected_stores TEXT[]) handles either model. Validate with a live QAT key before building the store selection UI.
- **Phase 21 — QAT data volume and pagination cursor behaviour:** Unknown how many items/sales a typical QAT store returns and whether QAT pagination behaviour matches production (same empty-array termination signal, same cursor advance). Validate with integration smoke tests in Phase 21.
- **Phase 21 — Production FRED base URL:** Not yet confirmed. Must be confirmed before any tenant is moved from QAT to production. The base_url column in fred_connections and FRED_API_BASE_URL env var already accommodate this without a code change.

**Phases with standard patterns (no research needed):**
- Phase 20 AES-256-GCM via Web Crypto: well-documented Workers API; encrypt/decrypt pattern is straightforward.
- Phase 20 NEON table DDL + RLS: exact same pattern as existing dead_stock / rou_data tables; copy-adapt.
- Phase 22 NEON job row state machine: standard pattern; state enum, stores_done counter, timeout check — no novel architecture.
- Phase 23 React setInterval poll loop: established pattern; clear on terminal status.

---

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | FRED API docs fetched directly; all Workers/NEON constraints verified against v1.0–v1.2 shipped code; Zod 4 bundle size and API verified against official docs. Only uncertainty: QAT data volumes (unknown). |
| Features | HIGH | FRED API docs fetched directly; UX patterns verified against established SaaS integrations (Shopify, Xero, QuickBooks). Feature priority matrix is opinionated and defensible. |
| Architecture | HIGH | All file paths, withOrgContext constraints, DELETE+UNNEST pattern, snapshot UPSERT, tier gating verified against actual source files read directly. No inference. |
| Pitfalls | HIGH | isScript (int 1/0), saleType enum, movementType enum, saleEndDate inactive pattern, price vs cost, itemId vs code — all verified from FRED API docs. toBool and synchronous-tx pitfalls verified from PROJECT.md Key Decisions (production bugs already found and fixed in v1.2). |

**Overall confidence: HIGH**

### Gaps to Address During Execution

- **FRED key scope (per-store vs per-org):** Validate with a live QAT key in Phase 20 before building store selection UI. Schema handles either model; UI flow differs.
- **QAT pagination behaviour:** Integration smoke test in Phase 21 with real QAT data. Confirm empty data[] signals end-of-dataset and lastUpdatedDate cursor advances correctly across pages.
- **Production FRED base URL:** Not confirmed. Must be confirmed before any org is moved from QAT to production.
- **Cost field availability in QAT:** FRED items-async documents a cost field but it is unconfirmed in QAT. If absent, document explicitly and label as "Retail Price" in UI rather than mapping to cost_ex.
- **isRanged for API-sourced rows:** FRED items-async has no ranged/formulary flag. All API-sourced rows will have isRanged = false. The ranged filter in match results will be inoperative for FRED-synced stores. Document as a known limitation; consider a UI note ("Ranged data not available via FRED API — upload a FRED export to use the ranged filter").

---

## Sources

### Primary (HIGH confidence)
- FRED Office API v1.2 Reference: https://jatwell93.github.io/api-docs/llm-context/fred-api/ — endpoint paths, field names (isScript, saleType, saleEndDate, departmentId, code, price), async initiate/poll pattern, response envelopes, cursor pagination
- apps/worker/src/db/client.ts — synchronous transaction callback constraint confirmed in source comment
- apps/worker/src/routes/upload.ts — DELETE+UNNEST INSERT pattern, snapshot UPSERT, tier gating pattern
- apps/worker/src/lib/parser.ts — RouRow, DeadStockRow interface shapes
- apps/worker/src/db/schema.sql — RLS policy template, pharmiq_app grant pattern, index conventions
- apps/worker/src/types.ts — Env interface
- apps/worker/src/index.ts — Hono route mount pattern
- .planning/PROJECT.md — toBool Key Decision (Phase 19 production bug), synchronous-tx constraint, v1.3 scope decisions

### Secondary (MEDIUM confidence)
- Cloudflare Workers docs: limits (30s wall-clock), scheduler.wait, ctx.waitUntil, Web Crypto, Secrets, KV consistency model, storage options comparison
- Zod v4 release notes + bundle size: https://zod.dev/v4
- LogRocket + SaaS integration UX survey (Shopify/Xero/QuickBooks): async workflow UI patterns, connection status patterns, onboarding flows

### Tertiary (informational only)
- p-retry v8 package.json (Node 22 requirement): confirmed the rejection rationale — https://github.com/sindresorhus/p-retry/blob/main/package.json

---
*Research completed: 2026-06-18*
*Ready for roadmap: yes*
