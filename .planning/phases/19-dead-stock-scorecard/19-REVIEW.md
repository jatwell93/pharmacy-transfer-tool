---
phase: 19-dead-stock-scorecard
reviewed: 2026-06-08T00:00:00Z
depth: standard
files_reviewed: 10
files_reviewed_list:
  - apps/web/src/components/DeadStockScorecard.test.tsx
  - apps/web/src/components/DeadStockScorecard.tsx
  - apps/web/src/hooks/useScorecard.ts
  - apps/web/src/pages/Dashboard.tsx
  - apps/worker/src/__tests__/scorecard.test.ts
  - apps/worker/src/__tests__/upload.test.ts
  - apps/worker/src/db/schema.sql
  - apps/worker/src/index.ts
  - apps/worker/src/routes/scorecard.ts
  - apps/worker/src/routes/upload.ts
findings:
  critical: 2
  warning: 5
  info: 4
  total: 11
status: issues_found
---

# Phase 19: Code Review Report

**Reviewed:** 2026-06-08
**Depth:** standard
**Files Reviewed:** 10
**Status:** issues_found

## Summary

Phase 19 adds the Dead Stock Scorecard: a `dead_stock_snapshots` table, a snapshot write on every dead-stock upload, a 5-query `/api/scorecard` aggregation route, and a React component that renders MoM, two ranked lists, and an all-time trend chart. The boolean-coercion handling (`toBool`) and the `Number()` numeric coercion are correct and well-tested, and the RLS / org-scoping discipline is consistent with the rest of the codebase.

Two correctness defects undermine the snapshot data that the entire scorecard is built on:

1. A **spurious $0 snapshot** is written whenever a dead-stock file parses to zero rows, silently corrupting the trend and MoM datasets.
2. The DELETE → INSERT → snapshot sequence on a dead-stock upload runs as **three independent (non-atomic) transactions**, so a mid-sequence failure wipes a store's dead stock with no rollback — a data-loss path.

Both are in `apps/worker/src/routes/upload.ts`. Several warnings concern NaN handling, an unguarded array index, and test coverage that mocks past the actual serialization risk.

## Critical Issues

### CR-01: Empty dead-stock upload writes a spurious $0 snapshot, corrupting the trend and MoM

**File:** `apps/worker/src/routes/upload.ts:221-260`
**Issue:** When a dead-stock file is provided but parses to zero rows (e.g. a header-only export, or a file whose rows are all dropped because Item Code is blank), the `if (rows.length > 0)` guard skips the `dead_stock` INSERT — but the snapshot INSERT at lines 253-260 is **unconditional**. It runs with `snapshotValue = 0` and `snapshotUnits = 0`. That writes a `dead_stock_snapshots` row with `total_value = 0, total_units = 0` and `snapshot_date = NOW()`.

Downstream this corrupts the two datasets the snapshot feeds:
- **SCORE-03 trend (Q3):** the latest snapshot per store/month wins (`DISTINCT ON ... ORDER BY snapshot_date DESC`), so a stray empty upload makes the store's month collapse to $0 even though prior real data exists.
- **SCORE-04 MoM (Q4):** the $0 snapshot is averaged into `current_window`, pulling the rolling-30 headline down toward zero.

A user who re-uploads an accidentally-empty file silently destroys their own trend history. None of the Phase 19 tests cover the `rows.length === 0` dead-stock path, so this is uncaught.

**Fix:** Only write the snapshot when dead-stock rows were actually inserted:
```ts
if (rows.length > 0) {
  // ... existing dead_stock INSERT ...

  await withOrgContext<void>(
    dbUrl,
    orgId,
    (tx) => tx`
      INSERT INTO dead_stock_snapshots (org_id, store_id, snapshot_date, total_value, total_units)
      VALUES (${orgId}, ${storeId}::uuid, NOW(), ${snapshotValue}, ${snapshotUnits})
    `,
  );
}
```
(Move the snapshot INSERT inside the `if (rows.length > 0)` block, or guard it with `if (dsRowCount && dsRowCount > 0)`.)

### CR-02: Non-atomic DELETE + INSERT on dead-stock upload — failed upload wipes a store's dead stock with no rollback

**File:** `apps/worker/src/routes/upload.ts:215-260` (and the ROU branch at 144-172)
**Issue:** `withOrgContext` (see `apps/worker/src/db/client.ts:25`) opens a **fresh NEON HTTP transaction per call** — `const sql = neon(databaseUrl); ... sql.transaction(...)`. Each `withOrgContext` invocation is therefore an independent, separately-committed transaction. The dead-stock branch issues three of them in sequence:

1. `DELETE FROM dead_stock WHERE ... store_id = storeId` (commits)
2. `INSERT INTO dead_stock (...)` (separate transaction)
3. `INSERT INTO dead_stock_snapshots (...)` (separate transaction)

If step 2 rejects (the upload test `"records NO snapshot when the dead_stock INSERT rejects"` exercises exactly this), the handler 500s — but step 1 has **already committed**. The store's previous dead-stock rows are permanently gone, and no new rows replace them. The org's dead-stock data for that store is left empty. The same hazard exists in the ROU branch (DELETE rou_data at line 147 commits before the INSERT at 158).

The phase comment at lines 251-252 claims "a failed upload (which 500s above) records no false trend/MoM history" — true for the *snapshot*, but it overlooks that the *destructive DELETE* is already durable. This is a data-loss path, not merely a missing-history one.

**Fix:** Make delete-and-replace atomic within a single transaction. Either fold the DELETE and INSERT (and snapshot) into one `withOrgContext` callback that returns the array of statements:
```ts
await withOrgContext<void>(dbUrl, orgId, (tx) => [
  tx`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}`,
  tx`INSERT INTO dead_stock (...) SELECT ...`,
  tx`INSERT INTO dead_stock_snapshots (...) VALUES (...)`,
]);
```
or extend `withOrgContext` to accept a multi-statement batch so the delete + replace commit together. (This requires verifying the NEON HTTP transaction API returns the array of results; the current signature returns only `results[1]`.)

## Warnings

### WR-01: NaN `soh` is inserted verbatim into `dead_stock.soh`, then aggregated by the scorecard

**File:** `apps/worker/src/routes/upload.ts:224, 242-243`
**Issue:** The parser returns `soh: NaN` for non-numeric/blank SOH cells (`apps/worker/src/lib/parser.ts:300-301`, documented "NaN if non-numeric"). The snapshot math correctly excludes NaN (`validSoh = !Number.isNaN(row.soh)`, line 210), but the `dead_stock` INSERT maps `sohs = rows.map((r) => r.soh)` with **no NaN guard** and casts to `float8[]`. A NaN SOH is written to the table as `NaN` (Postgres `double precision` accepts `'NaN'`). Scorecard Q1/Q2 then compute `SUM(d.cost_ex * d.soh)` — any NaN factor makes the entire group's `value` NaN, which propagates as `value: NaN` in `topSkus`/`topDepartments` and renders as `NaN` currency in the UI. The `cost_ex` column already normalizes NaN → NULL (lines 226-231); `soh` should get the same treatment.
**Fix:** Coerce NaN soh to NULL the same way cost is handled:
```ts
const sohs: (number | null)[] = rows.map((r) => (Number.isNaN(r.soh) ? null : r.soh));
```
Apply identically to the ROU branch (line 155).

### WR-02: Unguarded `created[0].id` can throw if INSERT ... RETURNING yields no row

**File:** `apps/worker/src/routes/upload.ts:119`
**Issue:** `storeId = created[0].id;` assumes the store INSERT always returns exactly one row. If the RETURNING result is empty (e.g. a future `ON CONFLICT DO NOTHING` is added, or the driver returns `[]` under an edge condition), `created[0]` is `undefined` and `.id` throws a TypeError caught only by the outer catch as a generic 500. Same pattern is safe for `existing[0]` because it is guarded by `existing.length > 0`, but `created[0]` is not.
**Fix:**
```ts
if (!created[0]?.id) {
  return c.json({ error: 'Upload failed — could not create store. Please try again.' }, 500);
}
storeId = created[0].id;
```

### WR-03: `monthlyTrend[].month` serialization is untested and driver-dependent

**File:** `apps/worker/src/routes/scorecard.ts:148`; `apps/worker/src/__tests__/scorecard.test.ts:74-77`
**Issue:** Q3 selects `date_trunc('month', snapshot_date) AS month`. The route passes `r.month` straight through (`month: r.month`). Whether the NEON HTTP driver returns this as an ISO string or a JS `Date` is not verified anywhere — the test feeds pre-baked ISO strings (`"2026-05-01T00:00:00.000Z"`) into the mock, so it asserts the mapping but never the real driver shape. The frontend does `new Date(val)` in the X-axis/tooltip formatters (`DeadStockScorecard.tsx:151,169`); if the driver returns a `Date`, `c.json` serializes it to ISO and the frontend still works, but if it returns a non-ISO string the axis silently renders `Invalid Date`. This is a latent contract gap masked by the mock.
**Fix:** Normalize explicitly in the route so the contract is independent of driver behaviour:
```ts
monthlyTrend: q3.map((r) => ({
  month: new Date(r.month as string | Date).toISOString(),
  totalValue: Number(r.total_value),
})),
```

### WR-04: `useScorecard` runs an immediate fetch with no auth/token-readiness guard

**File:** `apps/web/src/hooks/useScorecard.ts:41`
**Issue:** `useEffect(() => { refetch(); }, [refetch])` fires on mount. `useFetch` presumably attaches the Clerk token, but if `refetch`'s identity is unstable (it depends on `fetchApi` from `useFetch` — verify that hook memoizes its return) this `useEffect` will re-run on every render, issuing a fetch loop. Confirm `useFetch` returns a stable (memoized) function; otherwise the dependency array `[refetch]` → `[fetchApi]` re-triggers indefinitely.
**Fix:** Ensure `useFetch` wraps its returned function in `useCallback`/`useMemo`. If it cannot, change the effect to run once: `useEffect(() => { refetch(); }, [])` with an eslint-disable for exhaustive-deps, accepting the documented single-shot semantics.

### WR-05: Scorecard error/loading states are silent-fail; no retry affordance is wired up

**File:** `apps/web/src/components/DeadStockScorecard.tsx:43-49`; `apps/web/src/hooks/useScorecard.ts:43`
**Issue:** The hook exposes `refetch`, but the component destructures only `{ scorecard, loading, error }` (line 30) and the error branch renders a static "Scorecard unavailable — please refresh or try again." with no button calling `refetch`. The user is told to refresh the whole page despite a retry function being available. Minor UX/robustness gap given the hook already supports it.
**Fix:** Surface `refetch` in the error state as a retry button, or remove the unused `refetch` from the public surface if intentionally unused.

## Info

### IN-01: `pct` computed but the zero-`priorTotal` branch is unreachable when shown

**File:** `apps/web/src/components/DeadStockScorecard.tsx:198`
**Issue:** `const pct = mom.priorTotal !== 0 ? (delta / mom.priorTotal) * 100 : 0;` guards division by zero, but the surrounding render only reaches this code when `hasPriorData` is true. If the backend ever returns `hasPriorData: true` with `priorTotal: 0`, the delta would display `(0.0%)` next to a real dollar change — confusing but harmless. Consider rendering the percentage only when `priorTotal > 0`.

### IN-02: `firstStore`/key uses array index as part of React key

**File:** `apps/web/src/components/DeadStockScorecard.tsx:89,115`
**Issue:** Keys combine a natural id with the array index (`${item.storeName}-${item.sku}-${i}` and `${item.dept}-${i}`). The natural id (storeName+sku, dept) is already unique per the SQL `GROUP BY`, so appending `-${i}` is redundant and defeats stable reconciliation if order changes. Drop the `-${i}`.

### IN-03: `console.error` in route handlers logs raw error objects

**File:** `apps/worker/src/routes/scorecard.ts:157`; `apps/worker/src/routes/upload.ts:265,315`
**Issue:** Handlers log `console.error('[scorecard] handler error:', err)`. The client response is correctly sanitized (static string, verified by the scorecard test at line 269), but raw DB errors land in Worker logs. This is acceptable for server-side observability; flagging only so the team confirms Worker logs are access-controlled and not shipped to the client.

### IN-04: Snapshot `total_units` is `DOUBLE PRECISION` but represents a unit count

**File:** `apps/worker/src/db/schema.sql:59`; `apps/worker/src/routes/upload.ts:212`
**Issue:** `total_units DOUBLE PRECISION` accumulates `soh` which the parser stores as a float. Fractional or float-rounded unit totals are possible (e.g. summing many `0.1`-style values). Not a correctness bug given SOH can legitimately be fractional in FRED, but worth confirming the product intent — if units are meant to be whole, an `INTEGER`/`NUMERIC` column and rounding would be clearer.

---

_Reviewed: 2026-06-08_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
