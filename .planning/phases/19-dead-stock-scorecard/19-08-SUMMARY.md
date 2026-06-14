---
phase: 19-dead-stock-scorecard
plan: 08
subsystem: api
tags: [postgres, neon, hono, vitest, scorecard, reporting_period, mom, trend]

# Dependency graph
requires:
  - phase: 19-dead-stock-scorecard
    provides: "reporting_period column on dead_stock_snapshots (added in plans 19-06/19-07); UNIQUE constraint per org+store+period"
provides:
  - "Q3 trend query buckets by canonical reporting_period column (not date_trunc on snapshot_date)"
  - "Q4 MoM query windows by reporting_period (latest vs prior period), latest-per-store via reporting_period DESC, snapshot_date DESC"
  - "Captured-SQL boundary tests proving Q4 window membership is by reporting_period and not upload time"
affects: [19-09-UAT-MoM-verification, scorecard-frontend]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "captureSql/callSql helper pattern for asserting emitted SQL skeletons in Cloudflare Workers vitest (mirrors upload.test.ts)"
    - "DISTINCT ON (store_id, reporting_period) ... ORDER BY reporting_period, snapshot_date DESC for latest-per-store-per-period"
    - "ROW_NUMBER() OVER (ORDER BY reporting_period DESC) for deterministic current/prior period selection"

key-files:
  created: []
  modified:
    - apps/worker/src/routes/scorecard.ts
    - apps/worker/src/__tests__/scorecard.test.ts

key-decisions:
  - "Q3 buckets by reporting_period (not date_trunc on snapshot_date) so backfilled historical uploads land in the correct reporting month bucket"
  - "Q4 CURRENT window = the latest reporting_period (rn=1 over reporting_period DESC); PRIOR = rn=2 — decouples MoM comparison from upload time entirely"
  - "Q4 latest-per-store selection uses ORDER BY store_id, reporting_period DESC, snapshot_date DESC; snapshot_date only tie-breaks the same period (last-upload-wins)"
  - "has_prior_data driven by EXISTS (SELECT 1 FROM prior_period) instead of COUNT(p.store_id) — cleaner existence check"
  - "Captured-SQL tests (not source-grep) prove window membership semantics because mocked-row tests cannot verify which SQL predicate was emitted"

patterns-established:
  - "Captured-SQL test pattern: invoke withOrgContext callback with a fake tagged-template tx to recover static SQL skeleton for assertion"

requirements-completed: [SCORE-04]

# Metrics
duration: 10min
completed: 2026-06-14
---

# Phase 19 Plan 08: Scorecard Read-Side reporting_period Unification Summary

**Q3 trend re-bucketed by canonical reporting_period column and Q4 MoM rewritten to window by latest/prior reporting_period (not upload time), with captured-SQL boundary tests proving the F1 defect is closed**

## Performance

- **Duration:** ~10 min
- **Started:** 2026-06-14T09:22:00Z
- **Completed:** 2026-06-14T09:32:00Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments

- Q3 trend query now uses `DISTINCT ON (store_id, reporting_period)` with `reporting_period AS month` — backfilled historical uploads land in their reporting month, not the upload month; frontend field name `month` preserved
- Q4 MoM rewritten: CURRENT window = highest `reporting_period` (ROW_NUMBER rn=1 over DESC), PRIOR = rn=2; latest snapshot per store via `ORDER BY store_id, reporting_period DESC, snapshot_date DESC`; `AVG` and all `snapshot_date >= NOW()` / `INTERVAL '30 days'` predicates removed
- Two captured-SQL boundary tests added (F2): prove Q4 emits window membership by `reporting_period` not `snapshot_date`, and that `ROW_NUMBER() OVER (ORDER BY reporting_period DESC)` correctly places May-uploaded-in-June in the prior window regardless of upload time

## Task Commits

1. **Task 1: Bucket Q3 trend by reporting_period and rewrite Q4 windows + ordering** - `4be96a4` (feat)
2. **Task 2: Add captured-SQL boundary tests proving Q4 window membership** - `2312f2a` (test)

## Files Created/Modified

- `apps/worker/src/routes/scorecard.ts` - Q3 re-bucketed by reporting_period; Q4 rewritten with ROW_NUMBER period selection and reporting_period-DESC ordering
- `apps/worker/src/__tests__/scorecard.test.ts` - Added captureSql/callSql helper and two F2 boundary tests; 11 tests green

## Decisions Made

- Windowing Q4 by reporting_period (latest vs immediately-prior distinct period) translates D-12's "rolling 30 vs prior 30" intent to month granularity deterministically — decouples comparison from upload time
- `snapshot_date` retained only as a same-period tie-breaker (`ORDER BY ... reporting_period DESC, snapshot_date DESC`) so a late upload of a current-period re-upload wins within the period but never supersedes another period
- Captured-SQL tests chosen over source-grep because only SQL capture can prove which predicate drives window membership at runtime

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

- Worktree did not have its own `node_modules`; resolved by running `npm install` in the worktree's `apps/worker` directory to enable test execution against the worktree's modified files rather than the main repo's originals.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- Scorecard read side now consistent with reporting_period write side (19-06/19-07)
- Q3 and Q4 both use reporting_period as the canonical period identity — ready for end-to-end MoM verification (19-09 UAT)
- No blockers

## Self-Check

Files exist:
- `apps/worker/src/routes/scorecard.ts` - FOUND
- `apps/worker/src/__tests__/scorecard.test.ts` - FOUND
- `.planning/phases/19-dead-stock-scorecard/19-08-SUMMARY.md` - FOUND (this file)

Commits:
- `4be96a4` - FOUND
- `2312f2a` - FOUND

## Self-Check: PASSED

---
*Phase: 19-dead-stock-scorecard*
*Completed: 2026-06-14*
