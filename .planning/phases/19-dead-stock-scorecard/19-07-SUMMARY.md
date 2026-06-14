---
phase: 19-dead-stock-scorecard
plan: "07"
subsystem: worker/upload
tags: [snapshot, upsert, reporting-period, gap-closure, SCORE-03, SCORE-04]
requirements: [SCORE-03, SCORE-04]

dependency-graph:
  requires: []
  provides:
    - "UPSERT snapshot write (ON CONFLICT org_id+store_id+reporting_period DO UPDATE)"
    - "computeReportingPeriod helper (exact YYYY-MM-DD/YYYY-MM parse, round-trip invalid rejection, future guard)"
    - "GET /api/snapshot-exists (UUID-validated storeId, per-period existence check)"
  affects:
    - "apps/worker/src/routes/upload.ts"
    - "apps/worker/src/__tests__/upload.test.ts"

tech-stack:
  added: []
  patterns:
    - "Exact-format date parsing with round-trip calendar-validity check (F7)"
    - "UTC first-of-month normalization via Date.UTC + getUTC* (F12)"
    - "ON CONFLICT (org_id, store_id, reporting_period) DO UPDATE — upsert pattern for snapshot history"
    - "UUID_RE pre-query validation to prevent DB-driven 500s on malformed input (F8)"
    - "Non-atomic write ordering: snapshot last, failure mode documented in-code (F4)"

key-files:
  modified:
    - apps/worker/src/routes/upload.ts
    - apps/worker/src/__tests__/upload.test.ts

decisions:
  - "computeReportingPeriod placed at module scope so both POST handler and GET /snapshot-exists can call it"
  - "snapshot write remains last (after dead_stock INSERT) to preserve 'failed upload records no false history' invariant (F4 non-atomic, documented in-code)"
  - "F13: snapshot-exists row typed as Array<{ exists: boolean | string }> to handle NEON HTTP driver string-serialization of SQL booleans"

metrics:
  duration: "~10 minutes"
  completed: "2026-06-14"
  tasks: 2
  files: 2
---

# Phase 19 Plan 07: Snapshot UPSERT + reportingDate Parse + GET /snapshot-exists Summary

**One-liner:** Exact-format UTC reportingDate parse + ON CONFLICT UPSERT snapshot write (one row per store+period, latest wins) + GET /snapshot-exists with UUID validation.

## Tasks Completed

| # | Name | Commit | Files |
|---|------|--------|-------|
| 1 | Parse + validate optional reportingDate, compute UTC reporting_period, change snapshot write to documented non-atomic UPSERT | 46772bf | apps/worker/src/routes/upload.ts |
| 2 | Add GET /api/snapshot-exists (UUID-validated) and update/extend upload.test.ts | c0b2334 | apps/worker/src/routes/upload.ts, apps/worker/src/__tests__/upload.test.ts |

## What Was Built

### Task 1 — Production code

- `computeReportingPeriod(raw: string | null): string | null` added at module scope in `upload.ts`
  - Accepts YYYY-MM-DD or YYYY-MM only (exact regex guards; rejects "May 2026", "2026/05/15" etc.)
  - Rejects calendar-invalid dates (2026-02-31) via round-trip `getUTCDate() !== day` check (F7)
  - Rejects future dates (day > today UTC, or YYYY-MM > current UTC month) (F7)
  - Returns UTC first-of-month `YYYY-MM-01` string; returns `null` for any invalid input
  - F12: all comparisons via `Date.UTC + getUTC*` to avoid timezone drift near midnight
- `reportingDateRaw` parsed from multipart body alongside `storeName`/`storeNumber`
- Guard before snapshot totals: `computeReportingPeriod(reportingDateRaw)` — returns 400 with `field: 'reportingDate'` if null
- Snapshot write changed from plain INSERT to UPSERT:
  - `ON CONFLICT (org_id, store_id, reporting_period) DO UPDATE SET total_value, total_units, snapshot_date`
  - `reporting_period` added as interpolated value (between `storeId` and `snapshotValue`)
  - F4 non-atomic failure mode documented in a multi-line block comment above the write
  - Snapshot write remains last in the dead-stock branch (ordering unchanged)

### Task 2 — GET /snapshot-exists + test updates

- `GET /api/snapshot-exists?storeId=&reportingDate=` added after GET /stores
  - Returns `{ exists: boolean }` — true if a snapshot row exists for org+store+period
  - F8: `UUID_RE.test(storeId)` validates before any `withOrgContext` call; malformed UUID returns 400 + `field: 'storeId'`
  - F13: row typed as `Array<{ exists: boolean | string }>` with `=== true || === 'true'` comparison
  - Missing storeId returns 400; invalid/future reportingDate returns 400
  - `try/catch` returns 500 with `console.error` on unexpected errors
- `upload.test.ts` updated:
  - "writes a snapshot" test: updated `values` assertions to positional checks (index 2 = `/^\d{4}-\d{2}-01$/`)
  - "excludes NaN/negative cost" test: same positional fix
  - New test: supplied `reportingDate=2026-05-15` produces `reporting_period=2026-05-01` at `values[2]`
  - New test: future date `2999-01-01` returns 400, field=reportingDate, no snapshot written (negative idiom)
  - New test: calendar-invalid `2026-02-31` returns 400, field=reportingDate, no snapshot written (negative idiom)
  - New describe block `GET /api/snapshot-exists`: exists:true, missing storeId 400, non-UUID 400 + zero DB calls
  - Total: 25 tests passing (up from 19)

## Verification

- `vitest run upload` — 25 passed, 0 failed
- All acceptance criteria from plan confirmed via grep

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None — all behavior is wired (production code calls `withOrgContext` with real SQL; tests mock it and assert the SQL shape).

## Threat Flags

None — all threat mitigations from the plan's STRIDE register (T-19-07-01 through T-19-07-04) are implemented:
- T-19-07-01: `computeReportingPeriod` validates exact format, rejects calendar-invalid and future dates (F7)
- T-19-07-02: `UUID_RE.test(storeId)` before any DB call (F8); `withOrgContext` enforces RLS org isolation
- T-19-07-03: `orgId` from JWT via `c.get('orgId')` — unchanged
- T-19-07-04: Non-atomic failure mode documented in-code (F4); snapshot-last ordering preserved

## Self-Check: PASSED

- `apps/worker/src/routes/upload.ts` — exists and modified
- `apps/worker/src/__tests__/upload.test.ts` — exists and modified
- Commit 46772bf — confirmed in git log
- Commit c0b2334 — confirmed in git log
- 25 tests passing
