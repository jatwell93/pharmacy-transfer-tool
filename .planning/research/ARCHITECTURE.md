# Architecture Research

**Domain:** FRED Office API integration — v1.3 ingestion path
**Researched:** 2026-06-18
**Confidence:** HIGH (based on direct inspection of all existing source files + FRED API docs)

---

## Standard Architecture

### System Overview: v1.3 New Ingestion Path

```
┌─────────────────────────────────────────────────────────────────────┐
│                     React/Vite Pages Frontend                        │
│                                                                      │
│  FredConnectionPanel          FredSyncPanel                         │
│  (save/test API key,          (store picker, "Sync Now" button,     │
│   store selection)             poll loop, progress display)          │
└─────────────────────┬───────────────────────┬───────────────────────┘
                       │ POST /api/fred/connect │ POST /api/fred/sync
                       │ GET  /api/fred/status  │ GET  /api/fred/sync/:jobId
                       ▼                        ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    Cloudflare Worker (Hono)                          │
│                                                                      │
│  routes/fred-connection.ts      routes/fred-sync.ts                 │
│  - POST /fred/connect           - POST /fred/sync  → create job row │
│  - GET  /fred/status            - GET  /fred/sync/:jobId → poll row │
│                                 - (internal) runFredSync()           │
│                                                                      │
│  lib/fred-client.ts             lib/fred-transform.ts               │
│  - fredGet(endpoint, params)    - itemsToDeadStockRows()             │
│  - pollUntilReady(responseId)   - salesToRouRows()                   │
│  - getItems(), getSales()       - deriveRou(salesRows, months)       │
└──────────────────────┬──────────────────────────────────────────────┘
                        │  withOrgContext (unchanged)
                        ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    NEON Postgres                                      │
│                                                                      │
│  Existing tables (UNCHANGED):                                        │
│    dead_stock     rou_data     stores     dead_stock_snapshots       │
│                                                                      │
│  New tables (v1.3):                                                  │
│    fred_connections   fred_sync_jobs                                 │
└─────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | File |
|-----------|---------------|------|
| `fred-client.ts` | Raw FRED HTTP: issue initiate requests, poll until 200, return typed JSON | `lib/fred-client.ts` (NEW) |
| `fred-transform.ts` | Map FRED item/sale responses to `DeadStockRow[]` / `RouRow[]`; derive ROU | `lib/fred-transform.ts` (NEW) |
| `fred-connection.ts` | Routes: save/update FRED connection settings, test connection, read status | `routes/fred-connection.ts` (NEW) |
| `fred-sync.ts` | Routes: start sync job, poll job status, orchestrate full fetch+transform+ingest | `routes/fred-sync.ts` (NEW) |
| `upload.ts` | Existing upload route — NOT MODIFIED; DELETE+UNNEST INSERT stays unchanged | `routes/upload.ts` (EXISTING) |
| `db/client.ts` | `withOrgContext` — NOT MODIFIED; all new DB writes use this exact pattern | `db/client.ts` (EXISTING) |
| `schema.sql` | Add `fred_connections` + `fred_sync_jobs` tables with RLS | `db/schema.sql` (EXTENDED) |
| `types.ts` | Add `FRED_API_BASE_URL` + `FRED_ENCRYPTION_KEY` env vars to `Env` interface | `types.ts` (MODIFIED — add two fields) |
| `index.ts` | Mount two new routes under `/api` | `index.ts` (MODIFIED — add two imports) |
| `FredConnectionPanel` | UI: API key input, store multi-select, test/save, connection status badge | `web/src/pages/FredConnection.tsx` (NEW) |
| `FredSyncPanel` | UI: trigger sync, poll progress, display last synced timestamp | `web/src/pages/FredSync.tsx` or embedded in Upload page (NEW) |

---

## Detailed Design by Question Area

### 1. fred-client.ts and fred-transform.ts

**Location:** `apps/worker/src/lib/fred-client.ts`

The client is a pure set of async functions with no DB dependencies. It takes the org's
decrypted API key and the base URL from env, and wraps the FRED initiate/poll pattern.

The FRED async flow for every async endpoint:
1. `GET /fred-office/{resource}-async[?params]` returns a JSON body containing `responseId`
2. `GET /fred-office/{resource}-response?responseId={id}` returns 202 (still processing)
   or 200 with the response envelope `{ storeNumber, lastUpdatedDate, data[] }`

Recommended polling constants: `POLL_INTERVAL_MS = 1500`, `MAX_POLLS = 40` (60 s max per
FRED call). A `FredTimeoutError` is thrown if MAX_POLLS is exhausted — this surfaces as
`status='error'` on the job row.

```typescript
// Conceptual shape of fred-client.ts

async function fredGet<T>(
  apiKey: string,
  baseUrl: string,
  path: string,
  params?: Record<string, string>,
): Promise<T>
// Adds FredApiKey header, builds URL with query params, returns parsed JSON.
// Throws FredAuthError on 401, FredApiError on 4xx/5xx, returns raw body for 202 handling.

async function pollUntilReady<T>(
  apiKey: string,
  baseUrl: string,
  responsePath: string,   // e.g. "/fred-office/items-response"
  responseId: string,
): Promise<T>
// Calls responsePath?responseId=... in a loop with POLL_INTERVAL_MS delay.
// 202 = retry; 200 = return parsed body; exhausted = throw FredTimeoutError.

export async function getItems(apiKey, baseUrl, storeNumber): Promise<FredItemEnvelope>
// 1. GET /fred-office/items-async → { responseId }
// 2. pollUntilReady("/fred-office/items-response", responseId)
// Returns { storeNumber, lastUpdatedDate, data: FredItem[] }

export async function getSales(apiKey, baseUrl, storeNumber, fromDate, toDate): Promise<FredSaleEnvelope>
// 1. GET /fred-office/sales-async?fromDate=...&toDate=...
// 2. pollUntilReady("/fred-office/sales-response", responseId)
// Returns { storeNumber, lastUpdatedDate, data: FredSaleLine[] }

export async function getDepartments(apiKey, baseUrl): Promise<FredDeptEnvelope>
// 1. GET /fred-office/departments-async
// 2. pollUntilReady("/fred-office/departments-response", responseId)
// Returns { data: FredDept[] } where FredDept = { departmentId: number, name: string }

export async function getStore(apiKey, baseUrl): Promise<FredStoreInfo>
// GET /fred-office/store (synchronous endpoint — no polling)
// Returns store info; used as a connection test.
```

**FRED API field mapping — items-async:**

The FRED `/fred-office/items-response` envelope contains `data[]` where each item has:
- `code` (string) maps to `sku`
- `name` (string) maps to `description`
- `stock` (double) maps to `soh`
- `cost` (double) maps to `costEx`
- `inActive` (bool) — filter out `inActive: true` items before transforming
- `departmentId` (int) — resolve to department name via a pre-fetched department map
- `itemId` (int) — used as join key when resolving sales back to item codes

**Department resolution:** FRED's items-async returns `departmentId` (int), not a
department name string. The existing `dead_stock.department` column stores a text name.
Pre-fetch `/fred-office/departments-async` once per sync, build a `Map<departmentId, name>`,
then resolve during the item transform. This is one extra FRED round-trip per sync run,
called once (not per store), consistent with departments being org/HQ-level reference data.

**Location of transform functions:** `apps/worker/src/lib/fred-transform.ts`

```typescript
// itemsToDeadStockRows: maps FredItem[] to DeadStockRow[]
export function itemsToDeadStockRows(
  items: FredItem[],
  departmentMap: Map<number, string>,
): DeadStockRow[] {
  return items
    .filter((item) => !item.inActive)
    .map((item) => ({
      sku: item.code,            // item.code is the FRED item code = "Item Code" in CSV exports
      description: item.name,
      soh: item.stock,
      isRanged: false,           // FRED items-async has no ranged/formulary flag — always false
      costEx: item.cost,
      department: departmentMap.get(item.departmentId) ?? '',
    }));
}
```

**Note on `isRanged`:** The FRED items-async endpoint does not expose a ranged/formulary
flag in the documented response fields. `isRanged` will be `false` for all API-sourced
rows in v1.3. This is consistent with `parseDeadStockFile` behavior when no Ranged column
is present. The ranged filter in the UI will show all FRED-sourced items as non-ranged.
A future version could use `appCatHqId` or item groups to infer ranging if FRED exposes
that mapping.

**ROU derivation — salesToRouRows:**

```typescript
// salesToRouRows: aggregates FredSaleLine[] into RouRow[]
// itemMap: Map<itemId, { sku: string; description: string; soh: number }>
//   built from the items response (fetched in the same sync pass)
// months: the configured ROU window from fred_connections.rou_months (default 12)
export function salesToRouRows(
  sales: FredSaleLine[],
  itemMap: Map<number, { sku: string; description: string; soh: number }>,
  months: number,
): RouRow[] {
  // 1. Filter: saleType === "Sale" only (exclude "Refund", "LayBy")
  // 2. Group by itemId, sum saleQty
  // 3. ROU = totalQty / months
  // 4. Resolve sku/description/soh from itemMap (items already fetched this pass)
  // 5. Return RouRow[] — sku, description, rou, soh (from itemMap), isRanged: false
}
```

ROU formula: `ROU = sum(saleQty for saleType='Sale') / months`. The `soh` on `RouRow` is
populated from the items response (`item.stock`) via `itemMap`, ensuring the matcher's
months-cover cap calculation has a valid baseline. This mirrors how FRED Office CSV
exports include both SOH and ROU columns in the same report.

The `salesToRouRows` function sits in `fred-transform.ts` as a pure function with no
side effects — consistent with `matcher.ts` being a pure function and `parser.ts` having
no DB/HTTP dependencies. Full unit test coverage in Phase 21.

---

### 2. Async Job / Poll Design

**The core problem:** A FRED sync for one store requires three sequential FRED async
round-trips (departments, items, sales) plus five NEON `withOrgContext` writes. Total
wall-clock time per store is 10–30 s. A multi-store org exceeds the Cloudflare Worker
30 s CPU/wall-clock limit if all stores run sequentially in one request.

**Recommended design: NEON job row + client re-driving the poll**

Do not use Durable Objects (scope creep, different billing model) or cron (deferred to
v1.4). Use a `fred_sync_jobs` NEON row as the job state store. The frontend polls a
lightweight GET endpoint; each GET invocation processes exactly one pending store.

**Flow:**

```
Frontend                    Worker                      FRED API          NEON
   |                           |                            |               |
   |-- POST /api/fred/sync --> |                            |               |
   |   { storeIds, rouMonths } |                            |               |
   |                           |-- INSERT fred_sync_jobs -->|               |
   |                           |   status='pending'         |               |
   |<-- 202 { jobId } ---------|                            |               |
   |                           |                            |               |
   |-- GET /api/fred/sync/:id->|   (new Worker invocation per poll)        |
   |                           |-- UPDATE job status='running' ------------>|
   |                           |-- getDepartments() ----------------------->|
   |                           |<-- { data: dept[] } -----------------------|
   |                           |-- getItems(storeNumber) ------------------>|
   |                           |<-- { data: item[] } -----------------------|
   |                           |-- getSales(storeNumber, from, to) -------->|
   |                           |<-- { data: sale[] } -----------------------|
   |                           |-- transform items + sales                  |
   |                           |-- withOrgContext DELETE dead_stock ------->|
   |                           |-- withOrgContext INSERT dead_stock ------->|
   |                           |-- withOrgContext DELETE rou_data --------->|
   |                           |-- withOrgContext INSERT rou_data --------->|
   |                           |-- withOrgContext UPSERT snapshot --------->|
   |                           |-- withOrgContext UPDATE job progress ------>|
   |<-- { status, progress } --|                            |               |
   |                           |                            |               |
   (frontend polls every 2s until storesDone === storesTotal or status='error')
```

**Request/Response shapes:**

```typescript
// POST /api/fred/sync
// Body:
interface FredSyncRequest {
  storeIds: string[];   // FRED store numbers from fred_connections.selected_stores
  rouMonths: number;    // 1-24; validated server-side
}
// Response 202:
interface FredSyncInitiated {
  jobId: string;        // UUID of the fred_sync_jobs row
}

// GET /api/fred/sync/:jobId
// Response 200:
interface FredSyncStatus {
  jobId: string;
  status: 'pending' | 'running' | 'done' | 'error';
  storesTotal: number;
  storesDone: number;
  currentStore: string | null;   // FRED store number currently being processed
  error: string | null;          // non-null on status='error'
  completedAt: string | null;    // ISO-8601, non-null on status='done'
}
```

**Where poll state lives:** A `fred_sync_jobs` NEON row, accessed via `withOrgContext`.
Each GET `/fred/sync/:jobId` invocation:
1. Reads the job row.
2. If `status === 'done'` or `status === 'error'`: returns current status immediately.
3. If `status === 'pending'` or `status === 'running'`: picks the next unprocessed store
   from `store_ids[storesDone]`, runs the full FRED fetch+transform+ingest for that store,
   increments `stores_done`, updates `current_store`.
4. If `stores_done === stores_total` after the write: sets `status = 'done'`,
   `completed_at = NOW()`, updates `fred_connections.last_synced_at`.

**Stale job handling:** If `status = 'running'` and `created_at < NOW() - INTERVAL '10 minutes'`,
the GET handler marks it `status = 'error'` with `error_message = 'Sync timed out'` and
returns. This prevents the UI from showing a stuck spinner indefinitely.

**Why not client-drives FRED poll:** That design would require the frontend to hold FRED
`responseId` values and call the Worker to check them. It leaks FRED internals to the
client, makes the Worker a thin proxy, and prevents server-side retry logic. The NEON job
row approach keeps FRED entirely server-side and is testable in isolation.

**Synchronous-tx constraint honored:** Each `withOrgContext` call in the sync handler
wraps exactly one SQL statement (one `tx\`...\`` expression returned from the synchronous
callback). The five writes per store (DELETE dead_stock, INSERT dead_stock, DELETE rou_data,
INSERT rou_data, UPSERT snapshot) are five separate `withOrgContext` calls — the same
pattern used in `upload.ts`. The job row update is a sixth `withOrgContext` call. None of
these are combined into one transaction; this is intentional and matches the existing
upload atomicity model (documented in `upload.ts` line 326 comment).

---

### 3. Data Model Additions

**Two new tables: `fred_connections` and `fred_sync_jobs`**

Both follow existing schema conventions: UUID PK, `org_id TEXT` FK to `orgs`, RLS via
`current_setting('request.jwt.claims')`, indexed on `org_id`, granted to `pharmiq_app`.

```sql
-- Migration 004: FRED API integration tables
-- Run as neondb_owner via NEON SQL editor (pharmiq_app has no DDL rights).
-- Safe to re-run — every statement uses IF NOT EXISTS / DO $$ guards.

-- fred_connections: per-org FRED API credentials and sync configuration.
-- One row per org (UNIQUE on org_id).
-- api_key_encrypted: the API key encrypted at rest using AES-GCM (WebCrypto).
-- api_key_iv: the AES-GCM IV stored alongside the ciphertext (both base64).
-- Decryption happens in the Worker only, using FRED_ENCRYPTION_KEY env secret.
CREATE TABLE IF NOT EXISTS fred_connections (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id            TEXT        NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE UNIQUE,
  api_key_encrypted TEXT        NOT NULL,
  api_key_iv        TEXT        NOT NULL,
  base_url          TEXT        NOT NULL DEFAULT 'https://api-qat.fred.com.au/apis/v1.2',
  selected_stores   TEXT[]      NOT NULL DEFAULT '{}',
  rou_months        INTEGER     NOT NULL DEFAULT 12,
  last_synced_at    TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- fred_sync_jobs: one row per on-demand sync run.
-- store_ids: ordered array of FRED store numbers to process.
-- stores_done: index into store_ids; next store to process is store_ids[stores_done].
CREATE TABLE IF NOT EXISTS fred_sync_jobs (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          TEXT        NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','running','done','error')),
  stores_total    INTEGER     NOT NULL DEFAULT 0,
  stores_done     INTEGER     NOT NULL DEFAULT 0,
  current_store   TEXT,
  error_message   TEXT,
  rou_months      INTEGER     NOT NULL DEFAULT 12,
  store_ids       TEXT[]      NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_fred_connections_org
  ON fred_connections(org_id);
CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_org
  ON fred_sync_jobs(org_id);
CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_active
  ON fred_sync_jobs(org_id, status, created_at DESC);

-- RLS
ALTER TABLE fred_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_connections') THEN
    CREATE POLICY org_isolation ON fred_connections FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_sync_jobs') THEN
    CREATE POLICY org_isolation ON fred_sync_jobs FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON fred_connections TO pharmiq_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fred_sync_jobs   TO pharmiq_app;
```

**API key encryption:** One new Worker env secret: `FRED_ENCRYPTION_KEY` (256-bit key,
base64-encoded). Use `crypto.subtle.importKey` + `AES-GCM` encrypt/decrypt (WebCrypto is
available in the Workers runtime). The key never leaves the Worker; the ciphertext and IV
are stored in `fred_connections`. Add `FRED_ENCRYPTION_KEY: string` to `types.ts` `Env`
interface.

**`selected_stores` column:** Stores FRED store numbers as strings (e.g. `["0001","0002"]`),
not PharmIQ UUID store IDs. During sync, the Worker resolves FRED store numbers to PharmIQ
`stores.id` via the existing `stores.store_number` column (added in an earlier migration).
If a FRED store number has no matching `stores` row, the sync upserts a new store row
(same pattern as `upload.ts` store get-or-create).

**`base_url` column:** Stores the full FRED API base URL, defaulting to the QAT env.
This allows switching to production when FRED moves to prod without a code deploy.

---

### 4. New vs Modified Components and Build Order

**New files:**

| File | Purpose |
|------|---------|
| `apps/worker/src/lib/fred-client.ts` | FRED HTTP calls, initiate/poll wrapper, typed response interfaces |
| `apps/worker/src/lib/fred-transform.ts` | `itemsToDeadStockRows`, `salesToRouRows` pure functions; ROU derivation |
| `apps/worker/src/routes/fred-connection.ts` | `POST /fred/connect`, `GET /fred/status`; Pro/Enterprise gate |
| `apps/worker/src/routes/fred-sync.ts` | `POST /fred/sync`, `GET /fred/sync/:jobId`; orchestration |
| `apps/worker/src/db/migrations/004-fred-tables.sql` | DDL for `fred_connections` + `fred_sync_jobs` |
| `web/src/pages/FredConnectionPage.tsx` | Connection management UI (API key, store picker, test/save) |
| `web/src/components/FredSyncPanel.tsx` | Sync trigger, progress bar, last synced timestamp |

**Modified files:**

| File | Change |
|------|--------|
| `apps/worker/src/index.ts` | Two new `app.route('/api', ...)` mounts |
| `apps/worker/src/types.ts` | Add `FRED_ENCRYPTION_KEY: string` and `FRED_API_BASE_URL: string` to `Env` |
| `wrangler.toml` (or config) | Add `FRED_API_BASE_URL` to `[vars]`; add `FRED_ENCRYPTION_KEY` as a secret |

**Unchanged files:**

| File | Why unchanged |
|------|---------------|
| `apps/worker/src/routes/upload.ts` | CSV/XLSX ingest path preserved; FRED ingest is additive |
| `apps/worker/src/lib/parser.ts` | Not used by FRED path — transform layer replaces it |
| `apps/worker/src/matcher.ts` | Pure function; reads `dead_stock`/`rou_data` — data source transparent |
| `apps/worker/src/routes/match.ts` | No change — matching is agnostic to ingest source |
| `apps/worker/src/db/client.ts` | `withOrgContext` used as-is by new routes |
| `apps/worker/src/db/schema.sql` | New migration is a separate file; existing schema untouched |

**ROU Derivation Placement:**

`salesToRouRows(sales, itemMap, months)` in `fred-transform.ts`. The `months` parameter
comes from `fred_connections.rou_months`, read from NEON at the start of each sync job.

Formula: for each unique `itemId` in the filtered sale lines (`saleType === 'Sale'`),
sum `saleQty`, divide by `months`. This is a pure function — no DB or HTTP access.
Testable in complete isolation from the Worker runtime.

**Tier gating:**

`POST /api/fred/connect` and `POST /api/fred/sync` both gate on `plan_tier`:

```typescript
const subRows = await withOrgContext(dbUrl, orgId,
  (tx) => tx`SELECT plan_tier FROM subscriptions WHERE org_id = ${orgId} LIMIT 1`);
const tier = subRows[0]?.plan_tier ?? 'free';
if (tier === 'free') {
  return c.json({ error: 'FRED API integration requires Pro or Enterprise plan.' }, 403);
}
```

This follows the exact same pattern as the Ethical Exchange gate.

**Recommended Build Order:**

**Phase 20 — Connection Management (foundation)**

All subsequent phases require the encrypted API key and store list to exist in NEON.

1. Migration 004 DDL (`fred_connections` + `fred_sync_jobs`)
2. `lib/fred-client.ts` — `fredGet`, `pollUntilReady`, `getStore` (sync, used for connection test)
3. `routes/fred-connection.ts` — `POST /fred/connect` (encrypt + save + test), `GET /fred/status`
4. `types.ts` + `index.ts` changes (env vars + route mounts)
5. `FredConnectionPage.tsx` — API key input, save/test, store list display, connection status badge

**Phase 21 — FRED Client + Transform (pure logic, tested in isolation)**

Build and unit-test transform layer before any Worker route wiring.

1. Add `getItems`, `getSales`, `getDepartments` to `fred-client.ts`
2. `lib/fred-transform.ts` — `itemsToDeadStockRows`, `salesToRouRows` with full unit tests
3. Integration smoke tests against QAT using a test API key

**Phase 22 — Async Job + Poll Route**

1. `routes/fred-sync.ts` — `POST /fred/sync` (read connection, insert job row, return 202)
2. `GET /fred/sync/:jobId` — read job row, process next pending store, update row, return status
3. Full orchestration: for each pending store: getDepartments → getItems → getSales →
   `itemsToDeadStockRows` → `salesToRouRows` → five `withOrgContext` writes (same pattern
   as `upload.ts`) → update job progress
4. Stale job expiry (10 min timeout check at start of each GET invocation)
5. Update `fred_connections.last_synced_at` on `status='done'`
6. Mount routes in `index.ts`

**Phase 23 — Sync UI**

1. `FredSyncPanel.tsx` — store list (from `fred_connections.selected_stores`), "Sync from FRED"
   button, per-store progress display, last synced timestamp
2. Client poll loop: `setInterval` every 2 s on `GET /api/fred/sync/:jobId`; clear on
   `status='done'` or `status='error'`
3. On completion: trigger refetch of `/stores` list (same as post-upload behavior in existing UI)
4. Tier gate UI: hide FRED panel entirely for Free tier; show upgrade CTA (same pattern
   as Ethical Exchange `EE-01` teaser)

---

## Data Flow: FRED Sync Replacing a Manual Upload

```
[User clicks "Sync from FRED"]
    |
    v
POST /api/fred/sync { storeIds, rouMonths }
    |
    v
Worker: read fred_connections → decrypt api_key → INSERT fred_sync_jobs (pending)
    |
    v
Return 202 { jobId }
    |
    v
[Frontend polls GET /api/fred/sync/:jobId every 2 s]
    |
    v  (each poll invocation — one store per call)
Worker:
  Read job row → next store = store_ids[stores_done]
  getDepartments() [once — dept map shared across stores in same invocation]
  getItems(storeNumber) → items[]
  getSales(storeNumber, fromDate, toDate) → sales[]
  itemsToDeadStockRows(items, deptMap) → DeadStockRow[]
  salesToRouRows(sales, itemMap, months) → RouRow[]
  Upsert stores row via stores.store_number (get-or-create)
  withOrgContext: DELETE dead_stock WHERE store_id = ...  [tx 1]
  withOrgContext: INSERT dead_stock UNNEST(...)           [tx 2]
  withOrgContext: DELETE rou_data WHERE store_id = ...    [tx 3]
  withOrgContext: INSERT rou_data UNNEST(...)             [tx 4]
  withOrgContext: UPSERT dead_stock_snapshots             [tx 5]
  withOrgContext: UPDATE fred_sync_jobs SET stores_done++ [tx 6]
  If all done: UPDATE fred_connections.last_synced_at     [tx 7]
    |
    v
Return { status, storesDone, storesTotal, ... }
    |
    v
[When status='done']: frontend refetches /stores list
[Matching engine]: reads dead_stock + rou_data — UNCHANGED, data source transparent
```

Note on `getDepartments()`: departments are org/HQ-level reference data in FRED (not
per-store), so the department map is built once per GET invocation (not once per sync
job). If the sync job processes multiple stores, the department map is rebuilt on each
Worker invocation (each GET poll), which is acceptable — one extra FRED round-trip per
poll at ~2–4 s, within the 30 s limit.

---

## Scaling Considerations

| Scale | Architecture Notes |
|-------|-------------------|
| 1–5 stores | Current design handles this. One GET invocation per store. 5 polls completes a full org sync. |
| 10–20 stores | Still viable. Frontend poll loop runs for ~20 invocations at 2 s intervals = ~40 s UI wait. Acceptable for an on-demand operation. |
| 50+ stores | Each invocation is independent; the job row tracks progress. But 50+ polls at 2 s each = 100 s. Consider increasing rouMonths cache lifetime or processing 2 stores per invocation in a future version. |

---

## Anti-Patterns to Avoid

### Anti-Pattern 1: Holding open a Worker request for the full sync duration

**What people do:** Issue all FRED polls and DB writes in a single `POST /sync` handler
and return only when everything is done.

**Why it's wrong:** A multi-store sync easily exceeds the 30 s Worker wall-clock limit.
The client gets a 504 with no partial progress. No retry path.

**Do this instead:** Insert a job row, return 202 immediately. Process one store per
GET poll invocation. Frontend drives retries naturally.

### Anti-Pattern 2: Async callbacks inside `withOrgContext`

**What people do:** Pass an `async` callback to `withOrgContext`.

**Why it's wrong:** The NEON HTTP driver requires the transaction callback to be
synchronous and return an array of query statements. An async callback returns a Promise,
not an array, which silently breaks the RLS set_config + query pairing.

**Do this instead:** Keep all `withOrgContext` callbacks as single-expression synchronous
arrow functions returning one `tx\`...\`` tagged template. Do data preparation outside
the callback. This is the existing pattern in `upload.ts` and `match.ts`.

### Anti-Pattern 3: Storing FRED API keys in plaintext

**What people do:** Store the raw `FredApiKey` string directly in the NEON row.

**Why it's wrong:** The key grants full FRED Office read access to the pharmacy's POS
system. Anyone with database access (including accidental exposure of `DATABASE_URL`) would
have full read access to the pharmacy's sales and stock data.

**Do this instead:** Encrypt with AES-GCM using `FRED_ENCRYPTION_KEY` (a Worker env secret)
before writing. Decrypt in the Worker immediately before use. Ciphertext + IV are stored;
the raw key never leaves the Worker.

### Anti-Pattern 4: Using `itemId` as `sku` in the transform

**What people do:** Map FRED's `itemId` (int) to the `sku` column because it is a unique
numeric identifier.

**Why it's wrong:** `sku` must be `item.code` (the FRED item code string, equivalent to
the "Item Code" column in FRED Office CSV exports). The matching algorithm joins on `sku`
across `dead_stock` and `rou_data`. Using `itemId` instead of `code` breaks cross-store
matching and makes FRED-synced data incompatible with CSV-uploaded data for the same SKU.

**Do this instead:** Always use `item.code` as `sku`. Use `itemId` only internally as a
join key when resolving sales lines back to item codes within the transform.

### Anti-Pattern 5: Running getDepartments once per sync job across Worker invocations

**What people do:** Fetch the department list once at `POST /fred/sync` start and store
it in the job row (as JSON) to avoid re-fetching on each poll.

**Why it's wrong:** The `fred_sync_jobs` row is not designed as a large JSON blob store.
Department data can be 50–200 records. Storing and re-reading it from NEON on every
invocation adds serialization overhead and schema complexity.

**Do this instead:** Fetch departments at the start of each GET `/fred/sync/:jobId`
invocation. It is one FRED round-trip (~2–4 s) and keeps the job row schema clean.
Departments rarely change between stores in a single sync session.

---

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| FRED Office API (QAT) | `fredGet` + `pollUntilReady` in `fred-client.ts`; `FredApiKey` header | Async initiate/poll; base URL from env (`FRED_API_BASE_URL`) |
| NEON Postgres | `withOrgContext` (synchronous callback, single statement) | Unchanged pattern; two new tables with RLS |
| Clerk | JWT org claim — unchanged auth middleware | FRED routes sit behind existing `/api/*` auth middleware |
| WebCrypto | `crypto.subtle.importKey` + `AES-GCM` in `fred-connection.ts` | Workers runtime provides WebCrypto; no npm dependency needed |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| `fred-client.ts` → FRED API | HTTP (fetch) | Pure async functions; no DB or Worker env awareness |
| `fred-transform.ts` | Pure functions; no I/O | Receives typed FRED response arrays; returns `DeadStockRow[]` / `RouRow[]` |
| `fred-sync.ts` → `fred-client.ts` | Direct function calls | Pass decrypted API key + env base URL |
| `fred-sync.ts` → `fred-transform.ts` | Direct function calls | Transform output fed directly into the UNNEST INSERT arrays |
| `fred-sync.ts` → `db/client.ts` | `withOrgContext` (unchanged) | Same pattern as `upload.ts` — 5 calls per store |
| `fred-sync.ts` → `dead_stock` / `rou_data` | DELETE + UNNEST INSERT | Identical SQL pattern to `upload.ts`; matching engine is unaware |

---

## Sources

- Direct code inspection: `apps/worker/src/db/client.ts` — synchronous transaction constraint confirmed in source comment
- Direct code inspection: `apps/worker/src/routes/upload.ts` — DELETE+UNNEST INSERT pattern, snapshot UPSERT, tier gating pattern
- Direct code inspection: `apps/worker/src/lib/parser.ts` — `RouRow`, `DeadStockRow` interface shapes
- Direct code inspection: `apps/worker/src/db/schema.sql` — RLS policy template, `pharmiq_app` grant pattern, index conventions
- Direct code inspection: `apps/worker/src/index.ts` — Hono route mount pattern
- Direct code inspection: `apps/worker/src/types.ts` — `Env` interface
- FRED API documentation: https://jatwell93.github.io/api-docs/llm-context/fred-api/ — endpoint paths, field names, async initiate/poll pattern, response envelopes
- Cloudflare Workers limits: 30 s CPU time per invocation (MEDIUM confidence — standard documented limit, verified against general Cloudflare documentation)
- NEON serverless HTTP driver: synchronous transaction callback requirement (HIGH — confirmed in `db/client.ts` source comment and NEON documentation)

---

*Architecture research for: FRED Office API integration — v1.3 ingestion path*
*Researched: 2026-06-18*
