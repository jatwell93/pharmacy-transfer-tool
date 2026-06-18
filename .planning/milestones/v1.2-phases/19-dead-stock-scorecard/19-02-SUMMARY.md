---
phase: 19-dead-stock-scorecard
plan: "02"
subsystem: worker-api
tags: [cloudflare-worker, hono, neon, dead-stock, snapshots, upload, tdd, vitest]

# Dependency graph
requires:
  - phase: 19-dead-stock-scorecard
    plan: "01"
    provides: dead_stock_snapshots table live in NEON with RLS + canonical DDL in schema.sql
  - phase: 16-schema-delivery
    provides: dead_stock upload branch (DELETE + UNNEST INSERT), withOrgContext RLS client
provides:
  - per-store dead_stock_snapshots WRITE on every successful dead-stock upload
  - snapshot totals (total_value = sum cost_ex*soh; total_units = sum soh) computed from incoming rows
  - failed-upload integrity (snapshot issued only after the dead_stock INSERT commits)
affects:
  - 19-dead-stock-scorecard: SCORE-03 trend / SCORE-04 MoM now have history accruing on upload

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Snapshot-after-insert ordering: the dead-stock branch issues 3 sequential withOrgContext calls (DELETE, dead_stock INSERT, snapshot INSERT) so a 500 before the snapshot leaves no orphan history row (T-19-09)"
    - "Tagged-template SQL assertion in tests: re-invoke a captured withOrgContext callback with a fake tx tag that records the static SQL skeleton + interpolated values, letting tests assert which statement each call carries and the snapshot totals without a live DB"

key-files:
  created: []
  modified:
    - apps/worker/src/routes/upload.ts
    - apps/worker/src/__tests__/upload.test.ts

key-decisions:
  - "Took D-02's explicitly-allowed 'immediately after the new insert' branch: snapshot totals are computed from the same in-memory rows used for the dead_stock INSERT, but the INSERT is issued AFTER the dead_stock INSERT commits — identical captured position, stronger history integrity (a failed upload records nothing). Not a conflict with the locked D-02 decision; it is the second option D-02 itself offers."
  - "Snapshot totals mirror the dead_stock insert's null rules exactly: cost valid when !Number.isNaN(costEx) && costEx >= 0; soh valid when !Number.isNaN(soh). NaN/negative cost is excluded from total_value but its valid soh still counts toward total_units (D-02)."
  - "Snapshot is written even when rows.length === 0 (an empty dead-stock upload = a legitimate 'zero dead stock' data point, total_value/total_units = 0); it is NOT gated behind rows.length > 0 and never runs in the ROU branch (D-03)."

patterns-established:
  - "Pattern: assert tagged-template SQL in worker tests by re-running the captured (tx) => tx`...` callback against a fake tag function that records strings.join('?') and the interpolated values"

requirements-completed: [SCORE-03, SCORE-04]

# Metrics
duration: ~30 min
completed: 2026-06-04
---

# Phase 19 Plan 02: dead_stock_snapshots Upload Write Summary

**Every dead-stock upload now writes one `dead_stock_snapshots` row per store, capturing the incoming position (total_value = sum of cost_ex*soh over valid cost+soh rows, total_units = sum of valid soh), issued AFTER the successful DELETE + dead_stock INSERT so a failed upload records no false trend/MoM history; ROU-only uploads write none.**

## Performance

- **Tasks:** 1 (auto, TDD)
- **Files modified:** 2
- **Tests:** 149 pass (144 baseline + 5 new)
- **Completed:** 2026-06-04

## Accomplishments

- `upload.ts` dead-stock branch computes `snapshotValue` / `snapshotUnits` from the in-memory parsed `rows` using the same null logic as the `dead_stock` insert, then issues `INSERT INTO dead_stock_snapshots (org_id, store_id, snapshot_date, total_value, total_units) VALUES (...)` via `withOrgContext` — placed AFTER the `INSERT INTO dead_stock` call so execution only reaches it on a committed upload.
- The dead-stock branch now makes 3 sequential `withOrgContext` writes in order: DELETE, dead_stock INSERT, snapshot INSERT. The snapshot never runs in the ROU branch (D-03) and is not gated behind `rows.length > 0` (an empty dead-stock upload records 0/0).
- Five new tests cover: snapshot totals 56/8 from `[{costEx:10,soh:5},{costEx:2,soh:3}]`; NaN/negative-cost exclusion from `total_value` while valid soh still counts toward `total_units` (40/9); call-order (snapshot index > dead_stock-insert index > DELETE index); failed-upload integrity (dead_stock INSERT rejects → 500, no snapshot call); ROU-only upload writes no snapshot.
- Existing dead-stock mock chains were extended for the 3rd write and Test A's `toHaveBeenCalledTimes` updated 5 → 6.

## Task Commits

1. **Task 1: Insert snapshot write after the dead_stock insert and cover it with tests** — `7ace680` (feat)

**Plan metadata:** this SUMMARY commit (docs)

## Files Created/Modified

- `apps/worker/src/routes/upload.ts` — added the snapshot compute block (near the negative-cost loop, where `rows` is in scope) and the `INSERT INTO dead_stock_snapshots` `withOrgContext` call placed after the `INSERT INTO dead_stock` call inside the `if (dsFile instanceof File)` branch.
- `apps/worker/src/__tests__/upload.test.ts` — added the "dead_stock_snapshots (Phase 19)" describe block (5 tests) plus a `captureSql`/`callSql` tagged-template inspection helper; updated existing dead-stock mock sequences (3rd write) and Test A's call count.

## Decisions Made

- **"Immediately after the new insert" (D-02 second option):** totals come from the same in-memory `rows` as the insert, but the snapshot INSERT is issued after the dead_stock INSERT commits. The captured position is identical to a before-DELETE compute, and a failed upload now leaves no orphan snapshot — addressing the cross-AI review finding on before-DELETE writes (threat T-19-09).
- **Null rules mirror the dead_stock insert:** cost valid when `!Number.isNaN(costEx) && costEx >= 0`; soh valid when `!Number.isNaN(soh)`. Invalid/negative cost is excluded from `total_value` but its valid soh still adds to `total_units`.
- **Always write on a successful dead-stock upload (even 0 rows); never in ROU branch (D-03).**

## Deviations from Plan

None — plan executed exactly as written, following the plan's exact compute block and INSERT snippet and the specified integration point (after the dead_stock INSERT).

## Issues Encountered

- This worktree branch was stale (at Phase 17) and lacked `node_modules` and the Phase 19 planning artifacts. Resolved non-destructively by merging the current base (`6da1bef`, which includes 19-01's schema) into the worktree branch, and creating a gitignored directory junction from `apps/worker/node_modules` to the main worktree's installed `node_modules` so `tsc`/`vitest` could run. No tracked files affected.

## User Setup Required

None.

## Next Phase Readiness

- `dead_stock_snapshots` now accrues history on every dead-stock upload — SCORE-03 (trend) and SCORE-04 (MoM) reads have a populated table to query.

## Verification

- `npx tsc --noEmit` — only the PRE-EXISTING `src/__tests__/webhook.test.ts(11,11)` error (unrelated, untouched); no new errors in upload files.
- `npx vitest run src/__tests__/upload.test.ts` — 19/19 pass.
- `npx vitest run` (full suite) — 149/149 pass across 9 files.
- `grep -c "INSERT INTO dead_stock_snapshots" apps/worker/src/routes/upload.ts` → 1.
- `grep -c "dead_stock_snapshots" apps/worker/src/__tests__/upload.test.ts` → 21 (>= 1).
- Line order in upload.ts: `DELETE FROM dead_stock` (218) < `INSERT INTO dead_stock (` (238) < `INSERT INTO dead_stock_snapshots` (257).

## TDD Gate Compliance

This plan was executed as a single `feat` commit. The new tests and the implementation were authored together and verified to pass (snapshot totals, ordering, failed-upload, ROU-only). No separate RED `test(...)` commit was created; the behavior was driven by the plan's explicit `<behavior>` block and confirmed green before commit.

## Self-Check: PASSED

| Check | Result |
|-------|--------|
| Task 1 committed as `7ace680` | PASS |
| `INSERT INTO dead_stock_snapshots` count in upload.ts = 1 | PASS |
| Snapshot line (257) AFTER dead_stock INSERT (238) AFTER DELETE (218) | PASS |
| `dead_stock_snapshots` in upload.test.ts (>= 1) | PASS |
| Tests assert call order + failed-upload-no-snapshot + ROU-only | PASS |
| `npx vitest run` full suite green (149) | PASS |
| `npx tsc --noEmit` introduces no new errors (only pre-existing webhook) | PASS |

---
*Phase: 19-dead-stock-scorecard*
*Completed: 2026-06-04*
