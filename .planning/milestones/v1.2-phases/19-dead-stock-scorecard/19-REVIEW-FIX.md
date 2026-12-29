---
phase: 19-dead-stock-scorecard
fixed_at: 2026-06-08T00:00:00Z
review_path: .planning/phases/19-dead-stock-scorecard/19-REVIEW.md
iteration: 1
findings_in_scope: 7
fixed: 6
skipped: 1
status: all_fixed  # WR-04 closed as not a defect; useFetch re-checked 2026-12-29
---

# Phase 19: Code Review Fix Report

**Fixed at:** 2026-06-08
**Source review:** .planning/phases/19-dead-stock-scorecard/19-REVIEW.md
**Iteration:** 1

**Summary:**
- Findings in scope: 7 (CR-01, CR-02, WR-01, WR-02, WR-03, WR-04, WR-05)
- Fixed: 6
- Skipped: 1 (WR-04 — already correct, no defect)

All fixes were verified by re-reading, `tsc --noEmit` (worker + web clean), and
the full worker test suite (158 tests pass) plus the web scorecard component
tests (5 pass). The upload tests were updated to match the new atomic-batch call
shape introduced by CR-02.

## Fixed Issues

### CR-01: Empty dead-stock upload writes a spurious $0 snapshot

**Files modified:** `apps/worker/src/routes/upload.ts`, `apps/worker/src/db/client.ts`, `apps/worker/src/__tests__/upload.test.ts`
**Commit:** c2fe01b
**Applied fix:** The `dead_stock_snapshots` INSERT now lives inside the
`if (rows.length > 0)` block (folded into the atomic batch from CR-02). An
accidentally-empty dead-stock file clears the store's dead stock but records no
snapshot, so it can no longer collapse the store's trend/MoM to $0.
**Note:** Requires human verification — semantic/data-correctness change.

### CR-02: Non-atomic DELETE + INSERT wipes a store's dead stock on a failed upload

**Files modified:** `apps/worker/src/routes/upload.ts`, `apps/worker/src/db/client.ts`, `apps/worker/src/__tests__/upload.test.ts`
**Commit:** c2fe01b
**Applied fix:** Added `withOrgContextBatch` to `db/client.ts` — it runs multiple
statements inside ONE NEON HTTP transaction with the org RLS context set. The
dead-stock path now issues `DELETE + INSERT dead_stock + INSERT snapshot` as a
single batch, and the ROU path issues `DELETE + INSERT rou_data` as a single
batch. A failed INSERT rolls the DELETE back with it, closing the data-loss
path. Empty-file branches fall back to a standalone (still atomic) DELETE.
**Note:** Requires human verification — this is the central atomicity/logic
change. It depends on the NEON HTTP transaction API committing/rolling back the
returned statement array as one unit (which matches the existing `withOrgContext`
usage). Confirm against a live NEON connection before release.

### WR-01: NaN soh inserted verbatim, then aggregated to NaN by the scorecard

**Files modified:** `apps/worker/src/routes/upload.ts`, `apps/worker/src/db/client.ts`, `apps/worker/src/__tests__/upload.test.ts`
**Commit:** c2fe01b
**Applied fix:** `sohs` is now `(number | null)[]` with `Number.isNaN(r.soh) ? null : r.soh`
in both the dead-stock and ROU branches, mirroring the existing `cost_ex`
NaN→NULL handling, so `SUM(cost_ex * soh)` can never produce NaN.

### WR-02: Unguarded `created[0].id` can throw on empty RETURNING

**Files modified:** `apps/worker/src/routes/upload.ts`, `apps/worker/src/db/client.ts`, `apps/worker/src/__tests__/upload.test.ts`
**Commit:** c2fe01b
**Applied fix:** Added `if (!created[0]?.id) return c.json({ error: ... }, 500);`
before `storeId = created[0].id;` so an empty INSERT...RETURNING returns a clean
500 instead of a bare TypeError swallowed by the outer catch.

### WR-03: `monthlyTrend[].month` serialization untested and driver-dependent

**Files modified:** `apps/worker/src/routes/scorecard.ts`
**Commit:** c27d836
**Applied fix:** The route now maps
`month: new Date(r.month as string | Date).toISOString()`, making the wire
contract independent of whether the NEON HTTP driver returns a Date or a string.

### WR-05: Scorecard error state has no retry affordance despite `refetch` existing

**Files modified:** `apps/web/src/components/DeadStockScorecard.tsx`
**Commit:** 85cef36
**Applied fix:** The component now destructures `refetch` from `useScorecard` and
renders a "Retry" button in the error branch that calls it, instead of telling
the user to refresh the whole page.

## Skipped Issues

### WR-04: `useScorecard` runs an immediate fetch with no auth/token-readiness guard

**File:** `apps/web/src/hooks/useScorecard.ts:41`
**Reason:** Skipped — no defect present. The finding asks to "verify `useFetch`
memoizes its return." Inspection of `apps/web/src/hooks/useFetch.ts` shows it
already returns a `useCallback(..., [])` with an empty dependency array and a
`getTokenRef` to keep `getToken` current without re-creating the function.
`refetch`'s identity is therefore stable, so the `useEffect(() => { refetch(); }, [refetch])`
fires exactly once on mount — the feared fetch loop cannot occur. No code change
was warranted; applying the suggested `[]` + eslint-disable would only obscure
the already-correct memoization.

---

_Fixed: 2026-06-08_
_Fixer: Claude (gsd-code-fixer)_
_Iteration: 1_
