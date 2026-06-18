# Pitfalls Research: v1.3 FRED API Integration

**Domain:** FRED Office API integration — async polling on Cloudflare Workers, ROU derivation from sales data, multi-tenant key management, NEON data mapping
**Researched:** 2026-06-18
**Confidence:** HIGH (FRED API docs verified via official doc hub; Workers/NEON constraints verified against shipped v1.0–v1.2 codebase; string-"false" trap and synchronous-tx constraint documented in PROJECT.md Key Decisions)

---

## Critical Pitfalls

### Pitfall 1: Script Sales Inflating ROU

**What goes wrong:**
`/sales-async` returns all sale lines, including PBS/PBS-benefit script dispensings. Scripts are dispensed at near-zero patient cost but counted as `saleQty` units. Including `isScript = 1` records inflates ROU for medications dispensed via PBS, making them appear fast-moving when their true OTC retail velocity may be near zero. The matching engine then calculates months-cover using the inflated ROU, under-allocating transfers to receiving stores that could actually sell the item.

**Why it happens:**
`isScript` is an `int` field (1/0), not a boolean, so a naive `if (row.isScript)` truthy check works — but developers summing `saleQty` without filtering on `isScript === 0` pull in both channels. Script fills are not comparable to retail unit velocity.

**How to avoid:**
Filter to `isScript === 0` before summing `saleQty` in the ROU derivation transform. Treat script and OTC as separate velocity signals. If PBS velocity is ever needed, derive it separately and label it explicitly — never mix into the OTC ROU that feeds the matching engine.

**Warning signs:**
- SKUs that are pure prescription-only showing unexpectedly high ROU
- Months-cover recommendations for script-heavy stores appear far lower than pharmacy staff expect
- Unit test: sum saleQty with and without isScript filter on a fixture containing both types; values must differ

**Phase to address:**
ROU Derivation phase (client + transform). Include a unit test asserting that `isScript === 1` rows are excluded from the ROU sum before the phase is closed.

---

### Pitfall 2: Refund/Negative Qty Corrupting Velocity

**What goes wrong:**
`/sales-async` returns `saleType: "Refund"` lines with negative `saleQty`. Naively summing all `saleQty` values subtracts returns from gross sales. For an item with 3 units sold and 1 returned over 12 months, this yields ROU = 0.17 instead of 0.25 — a 33% understatement. The matching engine then over-allocates transfers to the source store and miscalculates the months-cover cap on the receiving store.

**Why it happens:**
The field is named `saleQty` and looks like it should be summed directly. The `saleType` field exists in the envelope but is easy to overlook when the task is "sum saleQty / months."

**How to avoid:**
Two defensible approaches — pick one and document the decision in KEY DECISIONS:
1. Gross sales only: filter `saleType === "Sale"`, ignore "Refund" and "LayBy" lines.
2. Net sales: sum all qty including negatives (represents true stock consumption — the more accurate figure for dead-stock velocity, since a refunded item returned to shelf).

For a dead-stock tool the net approach (option 2) is more defensible. Document it explicitly so it is not reversed by accident.

**Warning signs:**
- Items known to have high return rates (OTC medicines near expiry) showing lower ROU than staff report
- ROU values that do not match the store's own FRED ROU report figures
- Test: fixture with one Sale (+2 qty) and one Refund (-1 qty); net ROU should be 1/months; gross ROU should be 2/months

**Phase to address:**
ROU Derivation phase. Success criterion: unit test covering mixed saleType fixture; decision on gross vs net documented in phase plan before coding.

---

### Pitfall 3: Stocktake/Adjustment Movements Contaminating Velocity

**What goes wrong:**
`/items/movements-async` returns `movementType` values including `Stocktake`, `Manual_Adjustment`, `QuickPadAdjustment`, `Priceline_Adjustment`, `General`, and `Kit_Component_Transfer`. These adjust SOH but represent no real sale. If movements are used to derive velocity, including adjustment types produces wildly incorrect ROU: a 200-unit stocktake correction appears as 200 units sold.

**Why it happens:**
The movements endpoint looks comprehensive and may be used as a cross-check or primary source. The `adjustmentQuantity` field is signed and looks like velocity data. The endpoint is tempting because it combines all stock changes in one pull.

**How to avoid:**
Derive ROU exclusively from `/sales-async`. Never use movements data for velocity. If movements are pulled for SOH cross-checking, keep that pipeline isolated from the ROU derivation pipeline with a type boundary — assert they never share a reduce/sum path.

**Warning signs:**
- ROU values with sudden spikes matching known stocktake events
- Items showing zero SOH but high ROU
- Developer asks "why not use movements, it has everything?" — this is the trigger to redirect

**Phase to address:**
ROU Derivation phase. Success criterion: movements endpoint code is in a separate module from the ROU derivation function; no shared reduce path.

---

### Pitfall 4: Partial-Period Data Skewing Velocity (Wrong Denominator)

**What goes wrong:**
The ROU formula is `Σ saleQty / months`. If `fromDate` is set to 12 months ago but only 3 months of data exists for a new product, and the denominator is always hardcoded to 12, ROU is understated by 4x. Items newly ranged in the last month appear to have near-zero velocity and are wrongly flagged as dead stock candidates. FRED's cursor pagination (`1900-01-01` start) means the first-sale date varies per item and is never validated against the denominator assumption.

**Why it happens:**
The months denominator is typically hardcoded to 12 (or user-input) without checking how many months of actual data were returned for each item.

**How to avoid:**
Calculate the denominator from actual data per item: `denominator = daysBetween(min(saleDate), max(saleDate)) / 30.44`, capped at the requested window. If `denominator < 1`, flag the item as "insufficient data" and exclude from ROU derivation rather than producing a near-zero figure. Items with fewer than 3 months of data should be marked with a `rou_confidence: 'low'` flag in the NEON write.

**Warning signs:**
- New stores showing all items as dead stock immediately after FRED connection
- ROU values that are exactly `N/12` for all items regardless of when the item was ranged
- Items ranged only in recent months showing the same 12-month denominator as established items

**Phase to address:**
ROU Derivation phase. Success criterion: unit test with a 3-month fixture confirms denominator = 3 not 12; items with < 1 month of data are excluded.

---

### Pitfall 5: Timezone/Date Boundary Errors on fromDate/toDate

**What goes wrong:**
FRED's `saleDate` is stored as UTC datetime. Australian pharmacies operate in AEST (UTC+10) or AEDT (UTC+11). A `fromDate` of `2025-06-01` passed without timezone context may miss the first 10–11 hours of that day from the store's perspective. The error is invisible unless the UI renders the date range alongside the ROU value — but it compounds into a systematic first/last-day undercount across every sync.

PROJECT.md IN-01 flags `new Date()` called 3x in the existing codebase without timezone awareness — this is the same class of bug and must not be propagated into FRED date parameters.

**Why it happens:**
JavaScript `new Date('2025-06-01')` parses as midnight UTC. When passed as a query parameter to FRED without converting to AEST, the store's business day boundary is misaligned.

**How to avoid:**
Always construct date boundaries in AEST/AEDT. Use `Intl.DateTimeFormat` or `date-fns-tz` to produce `fromDate`/`toDate` anchored to the store's local midnight. Pass ISO-8601 with explicit `+10:00` or `+11:00` offset. Display the same offset-aware dates in the UI so managers can verify the window.

**Warning signs:**
- Manager reports "the sync missed yesterday's sales"
- Date range shown in UI does not match what the pharmacy reports as the sync window
- Test: assert that a Worker constructing "start of financial day" for an AEST store produces a UTC value of `T14:00:00Z` the previous calendar day

**Phase to address:**
FRED API Client + Transform phase. Enforce at the client layer so all callers receive pre-validated date strings.

---

### Pitfall 6: Cursor Pagination Dropping Records (lastUpdatedDate Trap)

**What goes wrong:**
FRED's pagination cursor is `lastUpdatedDate` from the previous response envelope, passed as `lastUpdated` on the next request. End-of-dataset is signalled by an empty `data[]` array. Two failure modes:
1. Reusing the cursor from a previous sync run during a full historical pull — this skips all records modified before the prior run's cursor, producing a partial dataset that silently underestimates ROU.
2. Treating an empty first page as "no data exists" rather than a configuration error — the loop terminates early, silently leaving NEON empty.

Both modes produce no error.

**Why it happens:**
FRED docs describe the cursor as "pass `lastUpdatedDate` from previous response" without clarifying that a full historical pull must always start at `1900-01-01`. Developers reuse incremental sync cursor logic in a full-resync context.

**How to avoid:**
Distinguish two cursor modes at the type level:
- **Full pull** (initial sync or re-sync): always start at `1900-01-01`, ignore any stored cursor
- **Incremental pull** (future feature): start from stored `lastUpdatedDate`

For v1.3 on-demand sync, always use full-pull mode. Store the final `lastUpdatedDate` for future incremental use but never read it in v1.3 logic. Add an assertion: empty `data[]` on the first page of a full pull is an error, not a success.

**Warning signs:**
- ROU values mysteriously drop after a re-sync
- Item count from full pull is lower than from a manual FRED export
- Sync completes suspiciously fast (milliseconds) for a store with years of history

**Phase to address:**
FRED API Client phase. Unit test: mock a two-page response where the second page is empty; assert both pages were fetched and all records from page 1 are present in the output.

---

### Pitfall 7: Worker Holding a Request Open During Async Poll (Time Limit Hit)

**What goes wrong:**
A Cloudflare Worker has a 30-second wall-clock limit per request (Paid plan). FRED's async pattern returns a `responseId`; results can take seconds to minutes for large datasets. If the Worker polls FRED in a loop inside a single request handler (initiate → sleep 1s → poll → sleep 1s → poll...), it will hit the 30s limit on large stores and return a 524 timeout to the client with no recovery path. The `responseId` is then lost.

**Why it happens:**
The async polling pattern is natural to implement as an in-process loop. Developers test on small datasets (fast response, never hit the limit) and never encounter the timeout in development.

**How to avoid:**
Never poll FRED inside a single Worker request. Correct architecture for on-demand sync:
1. **Initiate endpoint** (`POST /api/fred/sync/initiate`): call FRED initiate → store `{ responseId, jobStatus: "pending", orgId, storeNumber }` in a NEON `fred_sync_jobs` table → return `{ jobId }` immediately.
2. **Poll endpoint** (`GET /api/fred/sync/status/:jobId`): client polls this endpoint on an interval (every 3s, max attempts capped). Worker reads job state from NEON, calls FRED poll once, updates state, returns current status.
3. **Complete endpoint**: when FRED returns 200, Worker processes data and writes to NEON, marks job complete.

Every Worker invocation stays short and stateless. The client drives the retry cadence.

**Warning signs:**
- Workers logs show `Worker exceeded CPU time limit` or `Request timeout`
- Sync works for small test stores but fails for real stores with years of history
- Developer prototype uses `setInterval` or `await sleep()` in a loop inside a single fetch handler

**Phase to address:**
Async Job Architecture phase. This is the highest-risk structural pitfall — gets the entire async architecture wrong if addressed too late.

---

### Pitfall 8: No Maximum Poll Attempts — Stuck-Pending Jobs

**What goes wrong:**
If FRED's job never transitions from 202 to 200 (server-side hang, bad `responseId`, network partition), a client polling without a maximum attempt count loops indefinitely. Even with a client-side max-attempts guard, if the `fred_sync_jobs` record in NEON is never updated to a terminal state, a user who refreshes the page finds the sync stuck in "pending" forever with no way to retry.

**Why it happens:**
Happy-path implementation: loop until 200, assume 202 is transient. The stuck-202 scenario is never tested because FRED QAT is reliable.

**How to avoid:**
- Client: cap at `MAX_POLL_ATTEMPTS = 20` with exponential backoff (3s → 6s → 12s, capped at 30s). On exhaustion, mark the UI as "sync timed out — please retry."
- NEON job record: store `attempts` counter and `last_polled_at`. Detect `attempts > 20` or `last_polled_at > 10 minutes ago` and transition to `status: "failed"`.
- Expose a "Retry Sync" button that creates a new job record (new FRED initiate call) rather than resuming the stuck one.

**Warning signs:**
- QA tester refreshes the page mid-sync and finds no recovery path
- NEON `fred_sync_jobs` accumulates rows with `status = "pending"` older than 1 hour
- The client JavaScript never calls the error branch of the polling loop

**Phase to address:**
Async Job Architecture phase. Success criterion: manually set a NEON job to stuck-pending and verify the UI surfaces a recoverable error within the timeout window.

---

### Pitfall 9: No Poll Backoff — Hammering FRED Under Concurrent Syncs

**What goes wrong:**
Polling FRED's response endpoint on a tight loop (every 500ms) with multiple concurrent store syncs across multiple pharmacy orgs creates a burst of subrequests. Cloudflare Workers cap subrequests per invocation (1000 on Paid plan), and FRED may rate-limit or throttle. A throttled store API key fails that store for all concurrent users.

**Why it happens:**
Polling feels like it needs to be fast. A developer sets a 500ms interval to make the UI feel responsive without considering the fleet-wide effect.

**How to avoid:**
Minimum 3-second poll interval. Enforce server-side: the status endpoint records `last_polled_at` and returns 429 with `retryAfter` if called too soon. Client backoff schedule: 3s, 6s, 12s, 24s, 30s (cap). Document that concurrent multi-store syncs must be sequential, not parallel, in v1.3.

**Warning signs:**
- FRED returns 429 or 500 during testing with multiple simultaneous syncs
- Worker logs show hundreds of subrequests in a single invocation
- Poll interval in client code is below 2000ms

**Phase to address:**
Async Job Architecture phase (server-side minimum interval) and Sync UI phase (client-side backoff schedule).

---

### Pitfall 10: FRED API Key Stored Plaintext in NEON

**What goes wrong:**
The `FredApiKey` grants full read access to a pharmacy's sales, stock levels, costs, patient account data, and cashier records. Stored as plaintext in a NEON column, it is exposed to SQL injection, NEON dashboard access by any team member, database backup files, and query logs. A single leaked key gives an attacker months of sales data and patient account activity.

**Why it happens:**
Quick implementations store credentials as strings. NEON is "internal" so it feels safe. The key is just a configuration value.

**How to avoid:**
Encrypt at rest using AES-256-GCM before writing to NEON. Store the encryption key in Cloudflare's `wrangler secret` (not in source code or wrangler.toml). Decrypt only in the Worker at request time. Never log the key value — use `key.substring(0, 6) + "..."` in any diagnostic log. Never include the key in JSON responses to the client.

**Warning signs:**
- `fred_connections` or equivalent table has a `key TEXT` column with no encryption envelope
- Any Worker log line contains a full API key string
- The key appears in any JSON response body (even a 400 error response)
- The encryption secret is in wrangler.toml instead of `wrangler secret put`

**Phase to address:**
FRED Connection / Key Storage phase. Must be correct before any other FRED work proceeds — there is no acceptable temporary plaintext period.

---

### Pitfall 11: Cross-Org Data Bleed via Missing orgId Scope on FRED Tables

**What goes wrong:**
FRED API keys are issued per store. If the `fred_sync_jobs` or `fred_connections` table does not enforce `org_id` on every read, a Worker handling Org A's sync request could accidentally read Org B's `responseId` or write Org B's data into Org A's `rou_data` rows. This is the same multi-tenant bleed risk that the existing upload path prevents via `WHERE org_id = $orgId` on every query.

**Why it happens:**
New FRED-specific tables are written without carrying forward the org-scoping discipline from existing tables. The developer focuses on FRED API logic and forgets to mirror the RLS pattern.

**How to avoid:**
Every NEON table introduced for FRED (`fred_connections`, `fred_sync_jobs`) must include `org_id TEXT NOT NULL`. Every query must include `AND org_id = $orgId` where `$orgId` comes from the Clerk JWT, not the request body. Add a NEON RLS policy matching the pattern used for `dead_stock` and `rou_data`. Unit test: assert that a Worker call with Org A's JWT cannot read a row seeded with Org B's `org_id`.

**Warning signs:**
- New FRED tables lack an `org_id` column
- Any Worker handler reads `orgId` from the request body rather than the Clerk JWT
- A test inserts a row for Org B and a handler for Org A can retrieve it

**Phase to address:**
FRED Connection / Key Storage phase. Zero tolerance — must be correct before any data reads proceed.

---

### Pitfall 12: QAT vs Production Base URL Confusion

**What goes wrong:**
v1.3 builds against `https://api-qat.fred.com.au/apis/v1.2`. If this URL is hardcoded as a string literal rather than an environment variable, production deployments continue hitting QAT (test data, different rate limits). Alternatively, a developer tests against production FRED to get real data faster, writing actual pharmacy operations into their test runs.

**Why it happens:**
Hardcoding is fast. The difference is a single subdomain substring. It looks like a minor config detail.

**How to avoid:**
Store `FRED_BASE_URL` as a Cloudflare environment variable in `wrangler.toml` (non-secret). QAT value for local dev and preview deployments; production value for the production Worker. Add a startup assertion: in the production environment, `FRED_BASE_URL` must not contain `qat`.

**Warning signs:**
- `api-qat.fred.com.au` appears as a string literal in Worker source code
- The same wrangler.toml value is used for all environments
- Production Worker logs show requests to the QAT host

**Phase to address:**
FRED Connection / Key Storage phase (environment configuration established before any API calls).

---

### Pitfall 13: NEON String-"false" Boolean Trap Repeated in FRED Data (toBool)

**What goes wrong:**
This project has already been burned by this exact pattern (PROJECT.md Key Decisions: "Explicit `toBool` parser everywhere (never `Boolean()`) — NEON HTTP driver serializes SQL `false` as the string `"false"`, which `Boolean()` reads as truthy"). FRED's `/items-async` includes item active/inactive state flags. If these are written to NEON boolean columns and read back via the HTTP driver, `Boolean(row.someFlag)` is `true` even when the stored value is `"false"` — causing active items to be treated as inactive and excluded from sync, or inactive items to be included in match recommendations.

The same trap applies to any boolean-like field derived from FRED data and round-tripped through NEON: `isCancelled` on orders, `isClosed` on invoices, any boolean added to `fred_connections` such as `sync_enabled`.

**Why it happens:**
The correct `toBool` helper exists in the codebase (added as a fix in Phase 19). New FRED integration code written without awareness of this constraint will use `Boolean()` or `!!value` instead of `toBool()`.

**How to avoid:**
- Centralise `toBool` in a shared utility module imported by all Worker code paths — not just the upload parser.
- ESLint rule or TypeScript type guard that makes `Boolean(neonRow.*)` a lint error on NEON row fields.
- All new NEON boolean columns for FRED integration must go through `toBool` on read.
- Code review checklist item: "Does any new NEON read use `Boolean()` or `!!` on a column that could be a SQL boolean?"

**Warning signs:**
- Active items disappear from the sync results
- Inactive items appear in the match results table
- `Boolean(row.someFlag)` or `!!row.someFlag` appears in any FRED transform code reading from NEON

**Phase to address:**
FRED API Client + Transform phase. Pre-condition: confirm `toBool` is exported from a shared module (not inline in upload parser) before writing any FRED transform code.

---

### Pitfall 14: price / cost Field Confusion — Wrong Value Reaches Matching Engine

**What goes wrong:**
FRED `/items-async` returns multiple price-related fields: `price` (double, tax-inclusive retail price) and `salePrice` (current promotional price). Cost is not in the items response — it appears in invoice lines as `supplierCost` / `netInStoreCost` from `/invoices-async`. If the FRED integration maps `price` (tax-inclusive retail) to the `cost_ex` column instead of actual cost, every transfer value calculation is inflated by GST plus the retail margin, making low-value dead stock appear high-value.

**Why it happens:**
`price` is the most prominent numeric field in the items response and sounds like "the price of the item." Actual cost requires a separate async pull from invoices. Developers map the available field to the column name that sounds closest.

**How to avoid:**
Map `price` to a `retail_price` column only. For cost: either (a) pull from invoice lines (`netInStoreCost` from `/invoices-async`, most recent invoice per itemId), or (b) document explicitly that cost from FRED API requires a separate pull and display retail price as a proxy with a clear UI label ("Retail Price — cost not available via FRED API"). Never silently map retail price to the `cost_ex` field. The matching engine's transfer value calculation must receive a clearly typed `costEx` field, never a `retailPrice` silently substituted.

**Warning signs:**
- Transfer values from FRED-synced data are materially higher than equivalent manual CSV uploads for the same items
- The `cost_ex` column in NEON contains values equal to GST-inclusive retail prices (divisible by 1.1 yielding suspiciously round figures)

**Phase to address:**
FRED API Client + Transform phase. Add a data mapping document to the phase plan explicitly naming each FRED field and its NEON destination column before writing any transform code.

---

### Pitfall 15: Inactive Items Included in Dead Stock Match

**What goes wrong:**
FRED `/items-async` includes inactive items (indicated by `saleEndDate` set to `"1800-01-01"` for items that have no active sale period, per the API doc). If these are not filtered before writing to `dead_stock`, the matching engine recommends transfers of items the store has discontinued — items physically on the shelf but that FRED won't transact at the register. The receiving store accepts a transfer it cannot sell.

**Why it happens:**
The API returns everything; the developer writes everything. There is no error — inactive items look like normal items in the response.

**How to avoid:**
Filter inactive items before writing to NEON. Define "inactive" as: `saleEndDate` is not `"1800-01-01"` AND `saleEndDate` is in the past. Write a transform test that seeds inactive items and asserts they are absent from the NEON write output.

**Warning signs:**
- Dead stock list contains items the pharmacist confirms are discontinued
- Items with no recent sales AND no current ranging appear in transfer recommendations

**Phase to address:**
FRED API Client + Transform phase. Success criterion: unit test with mixed active/inactive fixture confirms inactive items are excluded from NEON write.

---

### Pitfall 16: NEON Synchronous Transaction Constraint — No Await Inside tx()

**What goes wrong:**
NEON's HTTP driver requires synchronous transaction callbacks (documented in PROJECT.md Key Decisions: "synchronous tx callbacks only"). A FRED sync job writing to multiple tables (`rou_data`, `dead_stock`, `fred_sync_jobs`) inside a NEON transaction must not include any `await` calls to external services inside the `tx()` callback. If a developer includes even one `await` inside the transaction (e.g., a final FRED poll call for confirmation), the driver silently commits only the rows written before the first await, producing a partial write with no error.

**Why it happens:**
The natural implementation puts FRED network call + NEON write in one "atomic" step by placing the poll inside the transaction. This corrupts the write silently.

**How to avoid:**
Separate the FRED network call from the NEON write completely:
1. Call FRED (await, outside any transaction)
2. Transform the response into insert arrays (synchronous)
3. Open NEON transaction (synchronous callback only)
4. Inside tx: DELETE existing rows + unnest-insert new rows (matching existing upload.ts pattern)
5. Close tx

The FRED sync path must reuse the same delete-and-replace pattern as `upload.ts`, not invent a new one.

**Warning signs:**
- Any `await` keyword appears inside a NEON `tx()` callback
- NEON writes succeed but the job status row (`fred_sync_jobs`) is missing or has a stale status
- Partial data visible in the UI — some stores updated, others not

**Phase to address:**
FRED API Client + Transform phase. Pre-condition: review existing `upload.ts` transaction pattern before writing any FRED NEON writes; the FRED path must mirror it exactly.

---

### Pitfall 17: DELETE+UNNEST Replace Scoped to Org Instead of Org + Store

**What goes wrong:**
The existing upload path does `DELETE FROM rou_data WHERE org_id = $orgId` before re-inserting, because a manual upload covers all stores for the org. A FRED sync covers one store at a time (each store has its own API key). If the FRED sync path reuses the same DELETE without scoping it to `AND store_number = $storeNumber`, it wipes all stores' data for the org and replaces it with only the one synced store's data. Other stores' manually-uploaded data is silently deleted — directly violating the "augment, not replace" requirement.

**Why it happens:**
Copy-paste from `upload.ts`. The upload.ts delete is correct for the upload context (full org replacement) but wrong for a per-store sync context.

**How to avoid:**
FRED sync delete must be: `DELETE FROM rou_data WHERE org_id = $orgId AND store_number = $storeNumber`. Same scope restriction on `dead_stock`. Add an integration test that seeds two stores, syncs one via FRED, and asserts the second store's rows are untouched.

**Warning signs:**
- After a single-store FRED sync, other stores' data disappears from match results
- Upload count for other stores drops to zero after sync
- Manual re-upload of other stores is required after every FRED sync

**Phase to address:**
FRED API Client + Transform phase. This is the most dangerous data-integrity pitfall for the augment-not-replace requirement.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Hardcode `fromDate = 12 months ago` without per-item data span check | Simpler ROU formula | Items with <12 months of data show artificially low ROU; flagged as dead stock incorrectly | Never — check actual data span before dividing |
| Poll FRED inside single Worker request with sleep loop | Simpler code | Worker timeout on large stores; lost responseId; no retry path | Never — polling must span multiple requests |
| Store FRED API key as plaintext TEXT in NEON | Faster to implement | Key exposure via SQL access, logs, backups | Never — encrypt before v1.3 ships |
| Map `price` (retail) to `cost_ex` because it is the only price field in items response | One API call instead of two | Transfer values inflated by margin; matching engine gives wrong recommendations | Only acceptable if explicitly labelled "Retail Price" in UI, never mapped to cost_ex |
| Reuse upload.ts full-org DELETE for FRED per-store sync | Code reuse | Silently deletes other stores' manually-uploaded data on every sync | Never |
| Use `Boolean()` instead of `toBool` on NEON boolean columns | Familiar JS idiom | All SQL `false` values read as truthy; filter/exclude logic inverted | Never in this codebase |
| Expose FRED `responseId` as the client-facing job ID | One less ID to manage | Client can poll FRED directly; `responseId` is an internal FRED resource | Never — use internal NEON UUID as job ID |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| FRED `/sales-async` | Sum all `saleQty` including scripts and refunds | Filter `isScript === 0`; decide gross vs net for refunds; document the decision |
| FRED async pattern | Initiate then poll in a loop inside one Worker request | Initiate in one request, return jobId; client polls a status endpoint across multiple Worker invocations |
| FRED cursor pagination | Reuse `lastUpdatedDate` from a prior run for a full resync | Full resync always starts at `1900-01-01`; store cursor for future incremental use only |
| FRED `/items-async` | Use `price` (tax-inclusive retail) as cost data | Either pull cost from invoice lines or explicitly label as "retail price" in UI |
| FRED item inactive state | Write all returned items to NEON | Filter inactive items (saleEndDate in the past or "1800-01-01") before writing |
| NEON HTTP driver | `Boolean(row.columnName)` on a SQL boolean column | `toBool(row.columnName)` from the shared utility module |
| NEON tx() | `await` inside a transaction callback for FRED network call | All awaits outside tx(); tx() callback is synchronous transform + insert only |
| Cloudflare Workers | Hardcode `FRED_BASE_URL` as a string literal | Environment variable in wrangler.toml; different value per environment |
| FRED `isScript` field | Treat as boolean with `if (row.isScript)` | Compare strictly: `row.isScript === 0` (int field, not boolean) |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Polling FRED inside single Worker request | 524 timeout errors on large stores; lost responseId | Multi-request architecture with NEON job state | Stores with >2 years sales history |
| Fetching all 12 months of sales expecting fast first response | 202 returns for minutes; Worker times out | Accept paginated pages as they arrive; process each page | Stores with high transaction volume |
| Concurrent multi-store syncs without rate limiting | FRED 429 errors; subrequest count exhausted | Sequential store syncs; minimum 3s poll interval server-side | 3+ simultaneous store syncs |
| Writing FRED data row-by-row instead of unnest bulk insert | Sync takes minutes; NEON connection pool exhausted | Use existing unnest bulk-insert pattern from upload.ts | Any dataset >1000 rows |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| FRED API key in plaintext NEON column | Full store data exposure if NEON is compromised | AES-256-GCM encryption; encryption key in Cloudflare secret |
| FRED API key logged on any error path | Key visible in Cloudflare log drain / console | Sanitise to first 6 chars + "..." before any logging |
| orgId from request body instead of Clerk JWT | Cross-org data bleed; Org A reads Org B's FRED data | Always extract orgId from verified Clerk JWT in Worker middleware |
| Missing org_id scope on new FRED tables | Cross-org bleed in SQL queries | Every new table has `org_id NOT NULL`; every query scoped by orgId |
| QAT key used in production (or vice versa) | Test data in production; real data in QAT | `FRED_BASE_URL` as an environment variable per deployment environment |
| FRED `responseId` exposed as client-facing job ID | Client could poll FRED directly using another org's responseId | Use internal NEON job UUID as client-facing ID; never expose responseId to browser |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| No progress feedback during async sync | Manager sees a spinner for 30–90 seconds with no indication of progress | Show "Fetching items... Fetching sales... Processing..." status transitions as each FRED call completes |
| Sync replaces manual upload data without warning | Manager loses a carefully curated manual upload | Confirmation: "This will replace [Store X]'s data with FRED live data. Continue?" |
| Sync failure leaves no actionable message | Manager sees "sync failed" with no way to retry or diagnose | Surface the failure reason (timeout, auth error, FRED 500) and a "Retry" button |
| Free-tier user sees the Sync button but it is disabled | Confusing — user does not know if it is broken or gated | Show the sync entry point with "Pro feature — upgrade to use FRED sync" tooltip/modal |
| Sync date window not visible to manager | Manager cannot verify that the 12-month window is correct | Display "Synced: [date range] from FRED" alongside match results |

## "Looks Done But Isn't" Checklist

- [ ] **ROU derivation:** Script sales filtered (`isScript === 0`) — verify with a fixture containing both script and OTC rows
- [ ] **ROU derivation:** Refund handling decision documented (gross vs net) and enforced in unit test
- [ ] **ROU denominator:** Calculated from actual data span, not hardcoded to 12 — verify with a <3-month fixture
- [ ] **Async polling:** Worker never polls FRED in a loop inside a single request handler — verify by code search for `sleep`/`setInterval` inside a fetch handler
- [ ] **NEON job state:** Stuck-pending jobs surface as "failed" after timeout — verify by manually setting a job to pending and waiting
- [ ] **Key encryption:** FRED API key written to NEON is encrypted — verify by reading the NEON column directly and confirming it is not a recognisable string
- [ ] **Org scoping:** New FRED tables have `org_id` column and all queries filter by it — verify by seeding Org B data and confirming Org A handler cannot read it
- [ ] **Store-scoped delete:** FRED sync DELETE includes `AND store_number = $storeNumber` — verify by syncing Store A and confirming Store B rows survive
- [ ] **toBool usage:** No `Boolean()` or `!!` on NEON boolean columns in FRED code paths — verify by ESLint or code search
- [ ] **inActive filter:** Inactive FRED items excluded from NEON write — verify with mixed active/inactive fixture
- [ ] **Base URL env var:** `FRED_BASE_URL` is a Cloudflare environment variable, not a string literal — verify wrangler.toml and Worker source

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Script sales included in ROU (discovered post-launch) | MEDIUM | Re-derive ROU with corrected filter; trigger re-sync for all connected stores; notify affected orgs that match results have been refreshed |
| API key stored plaintext, exposure suspected | HIGH | Immediately rotate all affected FRED API keys at dev.fred.com.au; re-encrypt and re-store; audit logs for key access; notify affected pharmacies |
| Cross-org data bleed | HIGH | Identify affected orgs; delete contaminated rows by org_id; trigger re-upload or re-sync for affected stores; post-mortem + integration test added |
| FRED sync wiped other stores' data (wrong DELETE scope) | MEDIUM | Restore from NEON point-in-time recovery; add store-scoped delete; re-sync or re-upload affected stores |
| Stuck-pending jobs accumulating | LOW | One-off SQL to set status = 'failed' for jobs older than 1 hour; deploy max-attempts guard; no data loss |
| Wrong cost field mapped (price vs cost) | MEDIUM | Add `retail_price` column; re-run transform mapping; update UI labels; no matching engine change if kept separate from `cost_ex` |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Script sales inflating ROU | ROU Derivation | Unit test: fixture with isScript 0 and 1 rows; assert script rows excluded from sum |
| Refund/negative qty | ROU Derivation | Unit test: Sale + Refund fixture; assert gross vs net decision enforced |
| Stocktake movements as velocity | ROU Derivation | Type boundary: movements pipeline never feeds ROU derivation function |
| Partial-period data / wrong denominator | ROU Derivation | Unit test: 3-month fixture; assert denominator = 3 not 12; <1-month items excluded |
| Timezone/date boundary errors | FRED API Client + Transform | Assert AEST midnight → UTC value in unit test |
| Cursor dropping records | FRED API Client + Transform | Mock two-page response; assert both pages consumed |
| Worker holding request open during poll | Async Job Architecture | Code review: no sleep/setInterval in fetch handlers; test with slow mock FRED |
| No max poll attempts | Async Job Architecture | Test: stuck-pending job surfaces error after MAX_ATTEMPTS |
| Poll backoff / rate limiting | Async Job Architecture + Sync UI | Server-side minimum interval enforced; client backoff schedule tested |
| API key plaintext | FRED Connection / Key Storage | Read raw NEON column; confirm not recognisable string |
| Cross-org bleed | FRED Connection / Key Storage | Integration test: Org A cannot read Org B rows |
| QAT vs production URL | FRED Connection / Key Storage | Startup assertion: production env must not contain "qat" in FRED_BASE_URL |
| toBool trap on NEON booleans | FRED API Client + Transform | ESLint rule or code search; unit test with NEON-style string "false" input |
| price vs cost field confusion | FRED API Client + Transform | Data mapping document; integration test comparing FRED-synced vs CSV-uploaded values |
| Inactive items included | FRED API Client + Transform | Unit test: mixed active/inactive fixture; inactive absent from NEON output |
| NEON tx() async constraint | FRED API Client + Transform | Code review: no await inside tx() callback; all FRED calls precede tx() open |
| DELETE scope too wide (wipes other stores) | FRED API Client + Transform | Integration test: sync Store A; assert Store B rows intact in NEON |

## Sources

- FRED Office API v1.2 Technical Reference — https://jatwell93.github.io/api-docs/llm-context/fred-api/ (HIGH confidence — official doc hub; verified fields, envelope structure, pagination cursor, movementType enum, isScript type)
- PROJECT.md Key Decisions — `toBool` trap (Phase 19 fix), synchronous tx constraint, existing delete-and-replace pattern (HIGH confidence — project record, shipped code)
- Cloudflare Workers limits — 30s wall-clock, 1000 subrequests, CPU time constraints (HIGH confidence — Cloudflare docs; verified against v1.0–v1.2 build)
- NEON HTTP driver string-"false" serialisation — documented as a production bug found and fixed in Phase 19 (HIGH confidence — KEY DECISIONS entry)
- FRED sales line fields verified: `isScript` (int 1/0), `saleType` ("Sale"|"Refund"|"LayBy"), `saleQty` (double) — from API doc
- FRED items fields verified: `price` (tax-inclusive double), `stock` (double), `saleStartDate`/`saleEndDate` inactive pattern ("1800-01-01") — from API doc
- FRED movements: `movementType` enum with 14 values including Stocktake, Manual_Adjustment, QuickPadAdjustment — verified from API doc
- Australian pharmacy timezone: AEST UTC+10 / AEDT UTC+11; IN-01 `new Date()` timezone bug already documented in PROJECT.md known issues

---
*Pitfalls research for: FRED Office API integration on Cloudflare Workers + NEON Postgres*
*Researched: 2026-06-18*
