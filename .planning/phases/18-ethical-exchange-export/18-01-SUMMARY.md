---
phase: 18-ethical-exchange-export
plan: "01"
subsystem: api
tags: [typescript, matcher, dead-stock, unmatched, cloudflare-workers, react-hooks]

# Dependency graph
requires:
  - phase: 17-table-filters-responsive-layout
    provides: matching pipeline and filteredResults (the stable match run infrastructure this builds on)
  - phase: 07-is-ranged-schema-fix
    provides: DeadStockItem with isRanged and department fields used by UnmatchedItem
provides:
  - UnmatchedItem type exported from matcher.ts (DeadStockItem + sourceStore)
  - unmatched: DeadStockItem[] field in MatchTransfersResult returned by matchTransfers
  - allUnmatched aggregation in match.ts route with sourceStore annotation
  - unmatched: UnmatchedItem[] in /api/match JSON response body
  - unmatched state in useMatchRun hook exposed to MatchPage consumers
affects:
  - 18-02-ethical-exchange-ui (consumes unmatched from useMatchRun to render Ethical Exchange section)
  - any future plan consuming useMatchRun (now includes unmatched in return)

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Pure function boundary: matchTransfers does not know sourceStore; match.ts adds it during aggregation (D-03)"
    - "D-04 exclusion: data-quality-filtered items (empty SKU, NaN/zero soh) are NOT in unmatched — only valid items that reach destination-match evaluation"
    - "No-SKU-in-index items also captured as unmatched (no destination store stocks the SKU at all)"
    - "?? [] guard on body.unmatched in hook for old API response backward compat"

key-files:
  created: []
  modified:
    - apps/worker/src/matcher.ts
    - apps/worker/src/routes/match.ts
    - apps/web/src/hooks/useMatchRun.ts
    - apps/worker/src/__tests__/matcher.test.ts

key-decisions:
  - "matchTransfers captures two categories of unmatched: (1) items with no SKU in the rouData index, (2) items where all destination matches fail sell-through or months-cover filters"
  - "Items skipped by data quality gate (empty SKU, NaN/zero soh) are NOT captured as unmatched per D-04 — they are data quality problems, not true unmatched stock"
  - "sourceStore added by match.ts during aggregation, not by matchTransfers — preserves pure function contract"

patterns-established:
  - "UnmatchedItem = DeadStockItem & { sourceStore: string } — intersection type pattern for augmented transfer items"
  - "allUnmatched.push(...unmatched.map(item => ({ ...item, sourceStore: storeName }))) — spread-plus-augment pattern for per-store aggregation"

requirements-completed: [EE-01]

# Metrics
duration: 8min
completed: 2026-05-16
---

# Phase 18 Plan 01: Unmatched Dead Stock Detection — Backend Pipeline and Hook Summary

**Dead stock items with zero valid transfer destinations captured as UnmatchedItem[] through matcher.ts, match.ts route, and useMatchRun hook — ready for Ethical Exchange UI in Plan 02**

## Performance

- **Duration:** 8 min
- **Started:** 2026-05-16T13:31:28Z
- **Completed:** 2026-05-16T13:39:48Z
- **Tasks:** 4
- **Files modified:** 4

## Accomplishments

- `matchTransfers` in `matcher.ts` now returns `unmatched: DeadStockItem[]` alongside `results` and `warnings`, capturing all valid dead stock items that had no qualifying destination match
- `/api/match` route aggregates unmatched items across all stores with `sourceStore` appended and returns `unmatched: UnmatchedItem[]` in the JSON response body
- `useMatchRun` hook parses `unmatched` from the API response and exposes it as `UnmatchedItem[]` state to MatchPage consumers
- 6 new test cases added in `describe("unmatched capture")` covering no-SKU-match, sell-through failure, months-cover cap failure, and D-04 data quality exclusions — all 38 matcher tests pass

## Task Commits

Each task was committed atomically:

1. **Task 1: Add UnmatchedItem type and unmatched capture to matcher.ts** - `2a3b3c6` (feat)
2. **Task 2: Aggregate unmatched items in match.ts route** - `ad3bf63` (feat)
3. **Task 3: Update useMatchRun hook to parse and expose unmatched** - `fdf719e` (feat)
4. **Task 4: Add unmatched capture tests to matcher.test.ts** - `397187e` (test)

**Plan metadata:** (docs commit follows this summary)

## Files Created/Modified

- `apps/worker/src/matcher.ts` - Added `UnmatchedItem` type export, `unmatched: DeadStockItem[]` in `MatchTransfersResult`, `const unmatched: DeadStockItem[] = []` array, and unmatched capture at two points in the matching loop; updated return value
- `apps/worker/src/routes/match.ts` - Imported `UnmatchedItem`, added `allUnmatched` array, destructured `unmatched` from `matchTransfers`, aggregated with `sourceStore`, included in JSON response
- `apps/web/src/hooks/useMatchRun.ts` - Added `UnmatchedItem` interface (exported), `unmatched: UnmatchedItem[]` in return type, state and setter, body parse update with `?? []` guard, reset in catch block, inclusion in return value
- `apps/worker/src/__tests__/matcher.test.ts` - Appended `describe("unmatched capture")` block with 6 test cases; no existing tests modified

## Decisions Made

- `matchTransfers` captures two categories of unmatched items: (1) items with no SKU in the rouData index (no destination store stocks that SKU at all), and (2) items where all potential destinations fail the sell-through or months-cover cap filters. Both represent genuinely unplaceable dead stock.
- Items filtered out by data quality checks (empty SKU, NaN/zero soh) are NOT captured as unmatched per D-04. They are excluded from `validDeadStock` before the matching loop — they're data problems, not true unmatched stock.
- `sourceStore` is added by `match.ts` during aggregation rather than inside `matchTransfers`. This preserves the pure function contract: `matchTransfers` receives the origin store via `opts.originStore` and does not need to know the aggregator's store name.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Extended unmatched capture to items with no SKU in rouData index**
- **Found during:** Task 1 (reading the test for "captures item with no SKU in rouData as unmatched")
- **Issue:** The plan's task description specified the unmatched push only at line 205 (`if (destinationMatches.length === 0)`), but the test case "captures item with no SKU in rouData as unmatched" has a `rouData` with a different SKU — meaning the item would hit the early `continue` at line 180 (`if (!potentialMatches || potentialMatches.length === 0) continue`) and never reach line 205. The test would fail as written.
- **Fix:** Also changed the early-exit at line 180 to push to `unmatched` before continuing — capturing items with no matching SKU in any destination store's ROU data.
- **Files modified:** `apps/worker/src/matcher.ts`
- **Verification:** All 6 new unmatched capture tests pass; existing 32 tests unaffected.
- **Committed in:** `2a3b3c6` (Task 1 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 — Bug)
**Impact on plan:** Fix was essential for correctness. Without it, items with no SKU match in any destination store would be silently excluded from unmatched rather than captured. This is the primary use case for the Ethical Exchange report. No scope creep.

## Issues Encountered

None — aside from the auto-fixed deviation above.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- `unmatched: UnmatchedItem[]` is available from `useMatchRun` for MatchPage to consume
- Phase 18 Plan 02 (Ethical Exchange UI) can import `UnmatchedItem` from `useMatchRun.ts` and render the Ethical Exchange section using the `unmatched` array
- All TypeScript compiles clean in both worker and web packages
- All tests pass: 38 matcher tests, 10 match route tests

## Self-Check: PASSED

| Check | Result |
|-------|--------|
| `apps/worker/src/matcher.ts` exists | FOUND |
| `apps/worker/src/routes/match.ts` exists | FOUND |
| `apps/web/src/hooks/useMatchRun.ts` exists | FOUND |
| `apps/worker/src/__tests__/matcher.test.ts` exists | FOUND |
| `18-01-SUMMARY.md` exists | FOUND |
| Commit `2a3b3c6` (Task 1) | FOUND |
| Commit `ad3bf63` (Task 2) | FOUND |
| Commit `fdf719e` (Task 3) | FOUND |
| Commit `397187e` (Task 4) | FOUND |
| Worker TypeScript — no errors (excluding pre-existing webhook.test.ts error) | PASS |
| Web TypeScript — no errors | PASS |
| matcher.test.ts — 38/38 passed | PASS |
| match.test.ts — 10/10 passed | PASS |

---
*Phase: 18-ethical-exchange-export*
*Completed: 2026-05-16*
