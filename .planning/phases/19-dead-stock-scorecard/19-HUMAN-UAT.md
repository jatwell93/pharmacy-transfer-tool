---
status: partial
phase: 19-dead-stock-scorecard
source: [19-VERIFICATION.md]
started: 2026-06-14
updated: 2026-06-14
---

## Current Test

Functional UAT confirmed live during the 19-09 human-verify checkpoint (user typed "verified").
One ops follow-up remains pending (CR-02 index — tracked as a todo).

## Tests

### 1. Trend chart renders with 2+ distinct reporting periods (prior-month upload in the prior bucket)
expected: monthly trend AreaChart renders 2+ month points; a prior-month backfill lands in its own (prior) month bucket
result: passed (user-confirmed 2026-06-14)

### 2. MoM shows a real delta with hasPriorData true after a same-day backfill + current-month upload (F1)
expected: prior-month backfill populates the PRIOR window, current upload the CURRENT window, even uploaded same day; real ▲/▼ delta shown
result: passed (user-confirmed 2026-06-14)

### 3. Re-upload of an existing store+period replaces (not duplicates) with the replace warning; other stores' contributions unchanged
expected: replace warning shown; trend point replaced not doubled; multi-store aggregation intact
result: passed (user-confirmed 2026-06-14)

### 4. Future reporting month is rejected
expected: modal surfaces a reportingDate field error; upload rejected
result: passed (user-confirmed 2026-06-14)

### 5. CR-02 index present in NEON (re-run migration 003)
expected: SELECT indexname FROM pg_indexes WHERE tablename='dead_stock_snapshots' AND indexname='idx_dead_stock_snapshots_period' returns one row
result: pending — see .planning/todos/pending/apply-cr02-index-migration-003-rerun.md

## Summary

total: 5
passed: 4
issues: 0
pending: 1
skipped: 0
blocked: 0

## Gaps

(none — item 5 is a non-goal-blocking perf/ops follow-up tracked as a todo)
