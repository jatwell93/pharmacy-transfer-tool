---
phase: 19-dead-stock-scorecard
plan: "09"
subsystem: web/upload-modal
tags: [react, upload-modal, reporting-period, snapshot-exists, gap-closure, SCORE-03, SCORE-04]
requirements: [SCORE-03, SCORE-04]

dependency-graph:
  requires:
    - "19-07 POST /api/upload reportingDate field + GET /api/snapshot-exists"
    - "19-06 reporting_period column + UNIQUE constraint (live in NEON)"
    - "19-08 trend/MoM bucketed + windowed by reporting_period"
  provides:
    - "Optional 'Reporting month' input on the dead-stock upload modal (local-time max + YYYY-MM placeholder)"
    - "reportingDate plumbed into the upload FormData (YYYY-MM-01) when a DS file + month are set"
    - "Existing-store snapshot-exists replace warning (advisory, F9 existing-store-only)"
    - "reportingDate field error surfaced under the month input"
  affects:
    - "apps/web/src/components/UploadModal.tsx"
    - "apps/web/src/components/UploadModal.test.tsx"

tech-stack:
  added: []
  patterns:
    - "Local-time current-month computation for input max (F11) — avoids toISOString UTC month-boundary drift"
    - "Cancellable useEffect snapshot-exists lookup gated on existing-store mode (F9)"
    - "Server-authoritative date validation; client max= is UX convenience only"

key-files:
  created:
    - apps/web/src/components/UploadModal.test.tsx
  modified:
    - apps/web/src/components/UploadModal.tsx

decisions:
  - "snapshot-exists warning is existing-store-only (F9) — new-store mode has no store.id to query pre-upload; server still replaces via upsert, only the advisory pre-warning is scoped"
  - "month input max computed from LOCAL getFullYear/getMonth (F11), not toISOString().slice(0,7) which is UTC"
  - "reportingDate appended only when both a DS file and a month are present — empty month preserves the unchanged normal monthly flow"

metrics:
  duration: "~6 minutes (code) + live human-verify checkpoint"
  completed: "2026-06-14"
  tasks: 3
  files: 2
---

# Phase 19 Plan 09: UploadModal Reporting-Month Input Summary

**One-liner:** Optional local-time-capped "Reporting month" input on the dead-stock upload modal that sends `reportingDate`, warns (existing-store mode) when a snapshot already exists for that store+period, and surfaces the server's future/invalid date error — closing the user-facing half of the trend/MoM gap.

## Tasks Completed

| # | Name | Commit | Files |
|---|------|--------|-------|
| 1 | Add reporting-month input (local-time max + placeholder), send reportingDate, render existing-store snapshot-exists warning | f8bccc9 | apps/web/src/components/UploadModal.tsx |
| 2 | Add UploadModal.test.tsx covering reportingDate plumbing + snapshot-exists warning + local-time max | 9860543 | apps/web/src/components/UploadModal.test.tsx |
| 3 | checkpoint:human-verify — live end-to-end trend + MoM (F1 backfill) verification | (live UAT — no code commit) | running app |

## What Was Built

### Task 1 — UploadModal.tsx

- New state: `reportingMonth` (YYYY-MM from `<input type="month">`, '' = current period) and `periodSnapshotExists`, both reset on modal open
- `localCurrentMonth` helper computes the input `max` from LOCAL year/month (F11), and `reportingDate` derives `YYYY-MM-01`
- Cancellable `useEffect` queries `GET /api/snapshot-exists?storeId=&reportingDate=` in existing-store mode only (F9), setting the replace-warning flag
- New reporting-month field markup (mirrors store-number field styling) with `placeholder="YYYY-MM"`, `max={localCurrentMonth}`, and a `reportingDate` field-error slot
- Amber period-replace warning rendered when a snapshot exists for the existing store+period
- `handleUpload` appends `reportingDate` to FormData only when a DS file + month are both present
- `FieldErrors` interface extended with `reportingDate`

### Task 2 — UploadModal.test.tsx (new)

- reportingDate appended (`2026-05` → `2026-05-01`) when DS file + month set
- reportingDate omitted (null) when month empty
- snapshot-exists replace warning renders in existing-store mode (async, waitFor)
- future-date 400 `{ field: 'reportingDate' }` surfaces an alert under the month input
- month input `max` equals the LOCAL current month + `placeholder="YYYY-MM"` (F11)

### Task 3 — live human-verify checkpoint

User confirmed all acceptance criteria against the running app (worker + web, migration 003 applied):
- Trend area chart renders with 2+ distinct reporting periods; a prior-month upload lands in last month's bucket (UAT test 7 closed)
- MoM shows a real delta with `hasPriorData` true after a same-day prior-month backfill + current-month upload (F1 closed — backfill in the PRIOR window)
- Re-uploading an existing store+period shows the replace warning and replaces (not duplicates) the point without disturbing other stores' contributions
- A future reporting month is rejected
- F9 new-store-mode limitation behaves as documented (no pre-warning; server still replaces via upsert)

## Verification

- `npx tsc --noEmit` — passes (apps/web)
- `npx vitest run src/components/UploadModal.test.tsx` — 5 passed, 0 failed
- All Task 1/2 acceptance-criteria greps confirmed
- Live human-verify checkpoint: PASSED (user typed "verified")

## Deviations from Plan

None — plan executed as written; checkpoint verified live.

## Known Stubs

None.

## Known Limitations

- F9 (by design): the snapshot-exists replace warning is existing-store-only. In new-store mode the modal has no `store.id` to query pre-upload, so no advisory warning fires even if the typed name later resolves to an existing store. The server still replaces correctly via the upsert. A name-resolution pre-warning would be a follow-up, not a regression.

## Follow-up Captured

- Upload-page pie chart shows an inconsistent store count (sometimes 3, sometimes 2 or 1 filling 100%) — captured as `.planning/todos/pending/pie-chart-store-count-flicker.md` during this UAT. Out of scope for Phase 19; suspected data-loading/render-timing bug.

## Threat Flags

None — STRIDE mitigations hold:
- T-19-09-01: client `max`/date derivation are UX-only; server (19-07) exact-format validates and rejects future/invalid dates
- T-19-09-02: snapshot-exists warning is RLS-scoped + UUID-validated server-side; new-store mode fires no query (F9), so nothing leaks

## Self-Check: PASSED

- `apps/web/src/components/UploadModal.tsx` — modified
- `apps/web/src/components/UploadModal.test.tsx` — created
- Commit f8bccc9 — confirmed in git log
- Commit 9860543 — confirmed in git log
- 5 tests passing; tsc clean
- Live human-verify checkpoint passed
