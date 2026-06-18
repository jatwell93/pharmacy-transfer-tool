# Feature Research

**Domain:** Third-party POS/ERP "connect and sync" integration — FRED Office API for PharmIQ Stock Transfer v1.3
**Researched:** 2026-06-18
**Confidence:** HIGH (FRED API docs fetched directly; UX patterns verified against established SaaS integrations)

---

## Scope Note

This file covers ONLY the net-new user-facing features that the FRED API integration introduces in v1.3. It does not re-describe existing upload/matching/results/export features already shipped in v1.0–v1.2.

Tier gating: all FRED API features are **Pro/Enterprise only**. Free tier keeps manual CSV/XLSX upload unchanged.

---

## Feature Landscape

### TABLE STAKES — Connection / Onboarding Flow

Users who have seen any Shopify, Xero, or QuickBooks integration expect these. Missing them makes the integration feel unfinished or untrustworthy.

| Feature | Why Expected | Complexity | Dependencies / Notes |
|---------|--------------|------------|----------------------|
| API key entry form | Standard credential entry pattern; users know this model from every accounting integration | LOW | New Worker secret env var `FRED_API_KEY` stored encrypted per-org in NEON. Needs a new `fred_connections` table (org_id, encrypted_key, connected_at, last_synced_at, status). |
| "Test Connection" button | Users must verify credentials before committing to a sync. Establishes trust. Without it the first failed sync feels like a product bug. | LOW-MEDIUM | Calls `GET /fred-office/store` (sync endpoint, no async poll needed). Validates the key is live and returns at least one store. Returns HTTP 401 on bad key — map to user-friendly message. |
| Connection status indicator | Users returning to Settings need to know at a glance whether FRED is connected or broken. | LOW | Persist `status: connected | failed | disconnected` in `fred_connections`. Show coloured pill in Settings (teal = connected, red = failed, grey = disconnected). |
| "Disconnect" action | Any integration that cannot be removed creates lock-in anxiety. Users expect a clean off-ramp. | LOW | Deletes the encrypted key from `fred_connections`. Does NOT delete already-synced data (it lives in `dead_stock` / `rou_data` / `stores` as normal). |
| Store listing after connect | FRED keys are issued per-store; a group may have multiple storeNumbers. Users must see which stores their key covers and choose which to include. | MEDIUM | Call `GET /fred-office/store` after successful key validation to enumerate available storeNumbers + names. Present as a checkbox list. Persist selected storeNumbers in `fred_connections` (array column or junction table). Must map FRED `storeNumber` to PharmIQ `stores.store_number` (column already exists from v1.0). |
| Free-tier gate with upgrade CTA | Consistent with Ethical Exchange gating pattern already in v1.2. Free users landing on the integration settings page must see a clear "Pro feature — upgrade" message, not a broken form. | LOW | Reuse existing `usage.plan_tier` check pattern. No new billing logic. |

---

### TABLE STAKES — Sync Experience

The on-demand sync is the core value delivery mechanism for this feature. These patterns are universal across every POS/ERP SaaS integration.

| Feature | Why Expected | Complexity | Dependencies / Notes |
|---------|--------------|------------|----------------------|
| "Sync from FRED" button (on-demand trigger) | The primary action for Pro/Enterprise users. Replaces the manual "upload files" workflow for those stores. | MEDIUM | POST to a new Worker route `/fred/sync`. Initiates the async FRED chain: call `/items-async`, capture `responseId`, store as a pending job in NEON (`fred_sync_jobs` table), return a `jobId` to the client. |
| In-flight progress state | FRED's initiate-then-poll pattern (202 until ready) means sync can take 10–60+ seconds. A spinner with no feedback causes users to refresh or double-click, triggering duplicate syncs. | MEDIUM | Client polls `GET /fred/sync/:jobId/status` every 3–5 seconds. Worker polls FRED's `-response` endpoint internally. Surface stage labels: "Fetching stock data…", "Fetching sales history…", "Calculating ROU…", "Writing to database…". Disable the Sync button while a job is running. |
| Success confirmation | Clear feedback that data is live and the matching engine can be used. | LOW | On job completion: show "Sync complete — X items and Y months of sales data loaded for Store Z" banner. Trigger an automatic refetch of the store list / upload timestamps. |
| Failure feedback with reason | FRED's API returns 400, 401, 500 — each has a different required user action. Silent failure is not acceptable. | LOW-MEDIUM | Map FRED error codes to human messages: 401 = "API key rejected — check your key in Settings"; 500 = "FRED server error — try again in a few minutes"; 400 = "Request error — contact support with job ID [X]". |
| Last-synced timestamp | Users need to know if the data they are running matches against is fresh or stale. | LOW | Store `last_synced_at` in `fred_connections`. Display on the Stores page / upload area alongside the existing upload timestamp for that store. Format: "Synced from FRED — 3 hours ago". |
| Per-store sync scope | Each sync covers a specific store (maps 1:1 to a FRED `storeNumber`). Users with multiple connected stores need to sync each independently or all at once. | MEDIUM | v1.3: sync one store at a time (per-store Sync button). All-stores sync is a differentiator — see below. The per-store model matches the existing upload model (one storeName per upload). |

---

### TABLE STAKES — Source Clarity in the Upload / Match UI

Because API-sourced data coexists with manual uploads, the UI must be unambiguous about which source is active per store.

| Feature | Why Expected | Complexity | Dependencies / Notes |
|---------|--------------|------------|----------------------|
| Data source label on store cards | If Store A was synced from FRED and Store B was manually uploaded, the match run uses both. Users must know they are not mixing stale manual data with fresh API data accidentally. | LOW | Add a "source" badge to the existing store card grid: "FRED Sync — [timestamp]" vs "Manual Upload — [timestamp]". The `stores` table already has `store_number`; add a `data_source: manual | fred_api` column and `last_updated_at`. |
| Re-sync vs re-upload clarity | Users must understand the difference between syncing again (pulls fresh FRED data) and uploading a file (manual override). No mystery about which action wins. | LOW | Keep the existing upload area visible for all stores. For stores with a FRED connection, add the "Sync from FRED" button alongside (not replacing) the file upload inputs. Label upload explicitly as "Upload FRED export manually" to distinguish. Latest action wins — whichever runs last (sync or upload) becomes the active data for that store. |
| Sync replaces upload data (not merges) | The matching engine expects one canonical ROU + dead stock set per store. Mixing API-sourced and manually-uploaded data for the same store would corrupt match results. | LOW (policy decision, LOW implementation) | On sync completion, the Worker calls the same delete-and-replace logic already used by `upload.ts` for that org + store. No new merge logic needed. Manual upload on a synced store similarly replaces the sync data. Both paths converge on the same NEON write pattern. |

---

### TABLE STAKES — ROU Configuration

ROU = sum(saleQty) / months over a configurable sales window. Users who care about data accuracy will ask about this immediately.

| Feature | Why Expected | Complexity | Dependencies / Notes |
|---------|--------------|------------|----------------------|
| Sales window selector (default 12 months) | Pharmacy buyers know ROU is time-sensitive. A 12-month window includes seasonal peaks. A 3-month window is more reactive. Power users will want to tune this. Standard in any POS analytics integration. | LOW-MEDIUM | Present as a dropdown: "Calculate ROU from last [3 / 6 / 12 / 24] months of sales". Default 12 months. Passed to the Worker as a `salesWindowMonths` parameter on the sync request. Worker computes `fromDate = now minus N months` for the `/sales-async` call. Store the chosen window in `fred_connections` as `rou_window_months` so it persists across syncs. |
| Window shown on data source label | Users need to know what window produced the current ROU data. | LOW | Append to the store card source badge: "FRED Sync — 12-month ROU — 2 hours ago". |

---

### DIFFERENTIATORS — Features That Set This Apart

Not expected by default but add meaningful value for the target pharmacy group market.

| Feature | Value Proposition | Complexity | Dependencies / Notes |
|---------|-------------------|------------|----------------------|
| Sync all connected stores in one click | Multi-store pharmacy groups (the target market) have 3–10 stores. Syncing one at a time is tedious for a group with 8 stores. A "Sync All" button runs syncs sequentially — not parallel, to avoid FRED rate pressure — and reports per-store outcomes. | MEDIUM-HIGH | Requires reliable per-store job tracking. Sequential execution avoids overwhelming FRED's async queue. Per-store success/failure breakdown in the results summary. Depends on per-store sync being solid first. High user value for the target segment; consider v1.3 scope carefully. |
| Partial-failure summary with per-store outcome | If a 5-store group syncs and 1 store fails, the other 4 results are still usable. Surface a breakdown: "4 stores synced successfully, 1 failed (Balwyn — FRED server error). You can run the match with available stores or retry Balwyn." | MEDIUM | Follows the item-level breakdown pattern for async batch jobs (succeeded / failed / skipped). Depends on per-store job tracking in `fred_sync_jobs`. Substantially better UX than an all-or-nothing failure. |
| Configurable ROU window surfaced in match results | Show the ROU window that was used when displaying match results, not just at sync time. Pharmacy managers comparing matches across time need to know if they are comparing 12-month vs 6-month ROU. | LOW | Extend match results metadata to include `rouWindow: 12` from the `fred_connections` row for API-sourced stores. Display in results panel header: "ROU calculated from 12-month sales history (FRED API)". |
| Connection health indicator in Settings | Rather than a static "connected" status, warn if the key has not been validated recently (keys may expire or be revoked by FRED Office admins). | LOW-MEDIUM | Run a lightweight `GET /fred-office/store` validation on the Settings page load or cache for 24 hours. Surface a warning if 401 is returned: "FRED key may have expired — test connection". No background polling needed. |
| "What will sync?" preview before committing | Before a user triggers a sync that replaces existing data, show them what FRED will return: the list of SKUs available for that storeNumber and the computed ROU date range. Lets them verify before overwriting current data. | HIGH | Requires an additional pre-sync API call (`/items-async` count + `/sales-async` date range probe). High complexity for v1.3 — flag as a post-v1.3 differentiator. |

---

### ANTI-FEATURES — Explicitly Deferred or Avoided for v1.3

| Feature | Why Requested | Why Problematic for v1.3 | What to Do Instead |
|---------|---------------|--------------------------|-------------------|
| Scheduled / background automatic sync | "Just sync overnight so data is always fresh" is the obvious ask from any pharmacy manager | Requires cron job infrastructure (Cloudflare Cron Triggers), persistent job state across Worker invocations, failure alerting, and handling of key expiry without user context. Scope creep that risks the entire milestone. Explicitly out of scope per PROJECT.md. | Ship on-demand sync with a prominent last-synced timestamp. Users trigger sync before running a match. Scheduled sync is a named v1.4 feature. |
| Webhook / push from FRED | "Notify us when stock changes" — real-time feel | FRED's API is poll-only (initiate-then-poll). No webhook capability documented. Would require FRED to build this on their side. | Not applicable. The async poll pattern is the FRED-native approach. |
| Automatic merge of API + manual data per store | "Keep both sources and use the best data from each" | Introduces non-determinism into the matching engine. The matcher expects one canonical ROU and one canonical dead-stock set per store. Merging two sources for the same SKU creates ambiguous ROU values. | Latest-write-wins (sync or upload, whichever ran last). Simple, deterministic, matches existing upload behaviour. |
| Historical sync beyond the ROU window | "Pull 3 years of sales so I can see long-term trends" | Pulling years of FRED sales data is a large-volume operation with unclear performance characteristics on the QAT environment and would bloat `rou_data` without value for the core dead-stock matching use case. The Scorecard trend view uses `dead_stock_snapshots` for historical context — already built. | Configurable ROU window (3/6/12/24 months) covers legitimate range needs. Deep history analysis is out of scope. |
| Per-SKU sync (sync only selected items) | Granular control request from power users | Overly complex to implement correctly while maintaining a consistent ROU denominator. Partial-SKU ROU would produce incorrect months-cover calculations. | All-or-nothing per-store sync. Simple and correct. |
| OAuth / SSO connection ("sign in with FRED") | Slicker onboarding — no manual key copy-paste | FRED's API uses a static `FredApiKey` header. No OAuth flow is documented or available in the current API spec. | API key entry with a clear help link to where users find their FRED key in FRED Office admin. |

---

## Feature Dependencies

```
[API Key Entry + Validation]
    +--required by--> [Test Connection button]
    +--required by--> [Store Listing / Selection]
    +--required by--> [Sync from FRED trigger]
                          +--required by--> [In-flight Progress State]
                          +--required by--> [Success / Failure Feedback]
                          +--required by--> [Last-Synced Timestamp]
                          +--required by--> [Data Source Label on Store Cards]

[Store Selection]
    +--required by--> [Per-store Sync]
    +--required by--> [Sync All Stores] (differentiator, depends on per-store working)

[ROU Window Config]
    +--required by--> [/sales-async fromDate calculation in Worker]
    +--enhances---->  [Data Source Label] (window shown in badge)
    +--enhances---->  [Match Results Metadata] (differentiator)

[Per-store job tracking in fred_sync_jobs]
    +--required by--> [Partial-failure summary] (differentiator)
    +--required by--> [Sync All Stores] (differentiator)

[FRED sync data write (delete-and-replace per store)]
    +--reuses-------> [existing upload.ts delete-and-replace logic for dead_stock + rou_data]
    +--feeds--------> [existing matcher.ts -- unchanged]
    +--feeds--------> [existing dead_stock_snapshots upsert -- unchanged]

[data_source column on stores table]
    +--required by--> [Data Source Label on Store Cards]
    +--required by--> [Re-sync vs Re-upload Clarity]
```

### Dependency Notes

- **FRED sync write reuses upload.ts patterns:** The Worker's sync completion handler must call the same `DELETE WHERE org_id = $1 AND store_id = $2` + bulk-insert pattern used in `upload.ts` for `dead_stock` and `rou_data`. No new matcher logic is needed.
- **`stores.store_number` already exists:** The `store_number` column was added in v1.0 (migration noted in `upload.ts` header). FRED's `storeNumber` maps directly. No migration needed on the stores table itself.
- **`dead_stock_snapshots` upsert is unaffected:** Sync completion triggers the same reporting-period snapshot upsert as a manual upload. The snapshot mechanism does not know or care about data source.
- **`fred_connections` is a new table:** (org_id, encrypted_key, selected_store_numbers[], rou_window_months, status, connected_at, last_synced_at). Requires a new NEON DDL migration.
- **`fred_sync_jobs` is a new table if in-flight job tracking is persisted server-side:** (org_id, job_id, store_number, status, initiated_at, completed_at, error_message). Required for partial-failure recovery across page refreshes. Alternative is client-side polling only (stateless Worker), but this loses recovery if the browser tab closes mid-sync.
- **Sync replaces upload, upload replaces sync:** Both paths write to the same `dead_stock` and `rou_data` rows for that org + store. `data_source` tag on the stores record tracks which ran last. No conflict resolution logic needed.
- **Existing matching engine is unchanged:** The matcher.ts receives the same `rou_data` and `dead_stock` rows regardless of whether they came from a file upload or a FRED sync. This is a hard constraint — no changes to matching logic are in scope.

---

## MVP Definition for v1.3

### Launch With (v1.3)

The minimum set that delivers a complete, trustworthy "connect and sync" flow.

- [ ] API key entry form — cannot connect without it
- [ ] Test Connection button + store listing — validates key and shows what is accessible
- [ ] Store selection (which storeNumbers to sync) — required for multi-store orgs
- [ ] Connection status indicator (connected / failed / disconnected) — trust signal
- [ ] Disconnect action — users need an exit
- [ ] ROU window selector (default 12 months) — core data-quality control
- [ ] "Sync from FRED" per-store trigger — the primary action
- [ ] In-flight progress state with stage labels — async poll takes time; blank UI is not acceptable
- [ ] Success and failure feedback with actionable messages — non-negotiable for any async operation
- [ ] Last-synced timestamp on store cards — data freshness signal
- [ ] Data source label on store cards (FRED Sync vs Manual Upload) — prevents silent data mixing
- [ ] Re-sync vs re-upload clarity in the upload UI — latest-write-wins with clear labelling
- [ ] Free-tier gate with upgrade CTA — consistent with existing Ethical Exchange gate pattern

### Add After Validation (v1.3.x / v1.4)

- [ ] Sync All Stores in one click — add when per-store sync is proven stable
- [ ] Partial-failure summary per store — add alongside Sync All
- [ ] ROU window shown in match results metadata — low effort, add when match UI is reviewed
- [ ] Connection health re-validation on Settings load — add if key expiry is reported by users

### Future Consideration (v2+)

- [ ] Scheduled / automatic sync (Cloudflare Cron Triggers) — named v1.4 feature, not before per-org job infrastructure is established
- [ ] "What will sync?" preview — high complexity, validate demand first
- [ ] Department-level ROU breakdown from FRED data — post-v1.3 reporting feature

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| API key entry + Test Connection | HIGH | LOW | P1 |
| Store listing + selection | HIGH | MEDIUM | P1 |
| Connection status + Disconnect | HIGH | LOW | P1 |
| ROU window selector | HIGH | LOW-MEDIUM | P1 |
| "Sync from FRED" per-store trigger | HIGH | MEDIUM | P1 |
| In-flight progress (polling UI) | HIGH | MEDIUM | P1 |
| Success / failure feedback | HIGH | LOW | P1 |
| Last-synced timestamp | HIGH | LOW | P1 |
| Data source label on store cards | HIGH | LOW | P1 |
| Re-sync vs re-upload clarity | HIGH | LOW | P1 |
| Free-tier gate + upgrade CTA | MEDIUM | LOW | P1 |
| Sync All Stores | HIGH | MEDIUM-HIGH | P2 |
| Partial-failure summary | MEDIUM | MEDIUM | P2 |
| ROU window in match results metadata | MEDIUM | LOW | P2 |
| Connection health re-validation | MEDIUM | LOW-MEDIUM | P2 |
| Scheduled / background sync | HIGH | HIGH | P3 |
| "What will sync?" preview | MEDIUM | HIGH | P3 |

**Priority key:**
- P1: Must have for v1.3 launch
- P2: Add in v1.3.x patch or early v1.4
- P3: Future milestone — do not scope into v1.3

---

## FRED API Integration Surface

Key findings from the API docs (fetched directly):

| Endpoint | Used for | Async? | v1.3 Usage |
|----------|---------|--------|------------|
| `GET /fred-office/store` | Enumerate storeNumbers for key validation + store selection | No (sync) | Test Connection + Store Listing |
| `GET /fred-office/items-async` + `-response` | Stock on hand, cost, department per SKU | Yes (initiate/poll) | Dead stock data written to `dead_stock` table |
| `GET /fred-office/sales-async` + `-response` | saleQty over fromDate/toDate | Yes (initiate/poll) | ROU derivation written to `rou_data` table |
| `GET /fred-office/departments-async` + `-response` | Department names | Yes (initiate/poll) | Department mapping (may be optional if items endpoint includes dept already) |

**Pagination:** Pass `lastUpdatedDate` from previous response as `lastUpdated` query param. Start at `1900-01-01`. Empty `data[]` signals end of dataset. Required for large stores and mandatory for correctness.

**Auth:** `FredApiKey` header. 401 = invalid key. 400 = bad params. 500 = server error (retry with backoff). 202 = pending (keep polling).

**Cloudflare Workers constraint (critical):** Workers have a 30-second CPU limit with no held-open HTTP connections. The correct pattern is: Worker initiates the FRED async job, stores the `responseId` in NEON (`fred_sync_jobs`), returns `jobId` to the client immediately. Client polls `GET /fred/sync/:jobId/status`. On each poll, the Worker checks FRED's `-response` endpoint and writes data to NEON when 200 is returned. This avoids the CPU limit entirely and is the only viable pattern for large store data sets.

---

## Sources

- FRED Office API v1.2 Reference: `https://jatwell93.github.io/api-docs/llm-context/fred-api/` — fetched directly (HIGH confidence)
- LogRocket: UI patterns for async workflows, background jobs, and data pipelines (MEDIUM confidence, verified patterns)
- Shopify / QuickBooks / Xero integration UX — WebSearch survey (MEDIUM confidence, consistent across multiple independent sources)
- PharmIQ PROJECT.md — existing feature inventory, tier model, and constraints (HIGH confidence, authoritative)
- `apps/worker/src/routes/upload.ts` — existing upload/replace pattern and NEON schema (HIGH confidence, read directly)

---

*Feature research for: FRED Office API integration — PharmIQ Stock Transfer v1.3*
*Researched: 2026-06-18*
