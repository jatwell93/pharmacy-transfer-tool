# Requirements: PharmIQ Stock Transfer — v1.3 FRED API Integration

**Defined:** 2026-06-18
**Core Value:** A pharmacy manager uploads all store reports and instantly sees exactly which stores should exchange dead stock — with a months-cover cap so receiving stores never become overstocked.
**Milestone goal:** Let Pro/Enterprise pharmacies pull stock, cost, department, and derived ROU directly from the FRED Office API — eliminating manual export — feeding the existing matching engine unchanged. Augments manual upload (Free tier retains it); on-demand sync only.

## Milestone v1.3 Requirements

Requirements for this milestone. Each maps to exactly one roadmap phase (continuing phase numbering from v1.2; v1.3 starts at Phase 20).

### FRED Connection

- [ ] **FRED-01**: User can enter a FRED Office API key, which is stored AES-256-GCM encrypted (app-layer, KEK in a Worker Secret) per-org in NEON — never persisted or logged in plaintext
- [ ] **FRED-02**: User can test the connection (validating the key via the synchronous `/store` endpoint) and see connection status (connected / failed / last-synced)
- [ ] **FRED-03**: User can see the store numbers a key covers and select which stores to sync
- [ ] **FRED-04**: User can disconnect or rotate (replace) the stored FRED API key

### Data Pull & ROU Derivation

- [ ] **FRED-05**: User can pull item stock, cost, department, and price from the FRED `items-async` endpoint into `dead_stock` using a **store-scoped** replace (`AND store_number = $store`) so other stores' data is never wiped
- [ ] **FRED-06**: System derives ROU from the FRED `sales-async` endpoint (ROU = Σ saleQty ÷ months), excluding scripts (`isScript`) and returns/adjustments, and writes it to `rou_data`
- [ ] **FRED-07**: User can configure the ROU sales window (3 / 6 / 12 months, default 12), which sets the `fromDate`/`toDate` of the sales pull
- [ ] **FRED-08**: System validates every FRED JSON payload with Zod before any value is persisted, surfacing a clear error rather than silently corrupting `dead_stock`/`rou_data`

### Sync Job & UI

- [ ] **FRED-09**: System runs a FRED sync as an async job — `POST /api/fred/sync` returns a `jobId` immediately; `GET /api/fred/sync/:jobId` processes one store per invocation and reports progress — with job state in a new `fred_sync_jobs` NEON table (no poll-loop held inside a single Worker request)
- [ ] **FRED-10**: User can trigger an on-demand "Sync from FRED" action and see in-flight progress, success/failure feedback, and a last-synced timestamp
- [ ] **FRED-11**: User can see a per-store source badge on store cards (e.g. "FRED Sync · 12-mo ROU · 2h ago" vs "Manual Upload") so the active data source for each store is unambiguous
- [ ] **FRED-12**: When one store fails mid-sync, the system surfaces which store failed and preserves successfully synced stores (partial-failure handling, not all-or-nothing)

### Tier Gating

- [ ] **FRED-13**: FRED API endpoints and UI are gated server-side on `usage.plan_tier` (Pro / Enterprise only), consistent with the Ethical Exchange gate
- [ ] **FRED-14**: Free-tier users see a locked "Connect FRED" teaser with an upgrade CTA

## Future Requirements

Deferred beyond v1.3. Tracked but not in this milestone's roadmap.

### FRED Scheduled Sync

- **FRED-F01**: Scheduled/automatic background FRED sync (Cloudflare Cron Triggers, persistent job state, failure alerting)
- **FRED-F02**: Incremental/delta sync using the `lastUpdatedDate` cursor rather than full per-store replace

### FRED Data Breadth

- **FRED-F03**: Pull promotions/rebates (`get-sale-promotions-async`, `rebates-async`) to enrich Ethical Exchange pricing
- **FRED-F04**: Map a FRED "ranged/managed" signal into `isRanged` (FRED `items-async` exposes no ranged flag today; defaults `false`)

## Out of Scope

Explicitly excluded for v1.3. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Scheduled/background FRED sync | Adds cron + persistent job + alerting + key-expiry handling without user context — would destabilise the milestone; on-demand only in v1.3 |
| Replacing manual CSV/XLSX upload | Augment, not replace — Free tier and fallback must keep working; full coupling to FRED uptime rejected |
| Writing data back to FRED (POS sale / order creation) | v1.3 is read-only ingestion; FRED's `possale`/`posorder` write endpoints are out of scope |
| Production FRED base URL / GA cutover | v1.3 builds against the QAT environment (`api-qat.fred.com.au`); production URL confirmed later |
| Deriving `isRanged` from FRED | FRED `items-async` exposes no ranged flag; FRED-sourced rows default `isRanged=false` (deferred to FRED-F04) |
| Patient/script-level analytics from sales data | Scripts are excluded from ROU; no PBS/dispensing reporting is built |

## Traceability

Which phases cover which requirements. Phase column populated by the roadmapper.

| Requirement | Phase | Status |
|-------------|-------|--------|
| FRED-01 | Phase 20 | Pending |
| FRED-02 | Phase 20 | Pending |
| FRED-03 | Phase 20 | Pending |
| FRED-04 | Phase 20 | Pending |
| FRED-05 | Phase 21 | Pending |
| FRED-06 | Phase 21 | Pending |
| FRED-07 | Phase 21 | Pending |
| FRED-08 | Phase 21 | Pending |
| FRED-09 | Phase 22 | Pending |
| FRED-10 | Phase 23 | Pending |
| FRED-11 | Phase 23 | Pending |
| FRED-12 | Phase 22 | Pending |
| FRED-13 | Phase 20 | Pending |
| FRED-14 | Phase 20 | Pending |

**Coverage:**
- v1.3 requirements: 14 total
- Mapped to phases: 14 (100%)
- Unmapped: 0

**Phase breakdown:**
- Phase 20: FRED-01, FRED-02, FRED-03, FRED-04, FRED-13, FRED-14 (6 requirements — server-side tier gate + Free-tier teaser built alongside the connection page)
- Phase 21: FRED-05, FRED-06, FRED-07, FRED-08 (4 requirements)
- Phase 22: FRED-09, FRED-12 (2 requirements)
- Phase 23: FRED-10, FRED-11 (2 requirements — sync progress UI + source badges; tier gating enforced by Phase 20 gate, verified via Phase 23 success criterion)

---
*Requirements defined: 2026-06-18*
*Last updated: 2026-06-18 — traceability filled by roadmapper after v1.3 roadmap creation*
