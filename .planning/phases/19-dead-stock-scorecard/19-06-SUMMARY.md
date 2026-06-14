---
phase: 19-dead-stock-scorecard
plan: "06"
subsystem: worker/db
tags: [migration, reporting-period, unique-constraint, schema, gap-closure, SCORE-03, SCORE-04]
requirements: [SCORE-03, SCORE-04]

dependency-graph:
  requires:
    - "19-07 upsert worker deployed first (F3 deploy ordering)"
  provides:
    - "dead_stock_snapshots.reporting_period DATE NOT NULL column (first-of-month, live DEFAULT)"
    - "uq_dead_stock_snapshots_period UNIQUE (org_id, store_id, reporting_period) — ON CONFLICT target for 19-07 upsert"
    - "migration 003-snapshot-reporting-period.sql (single locked transaction, archive + dedup, idempotent)"
  affects:
    - "apps/worker/src/db/schema.sql"
    - "apps/worker/src/db/migrations/003-snapshot-reporting-period.sql"
    - "apps/worker/src/routes/upload.ts"

tech-stack:
  added: []
  patterns:
    - "Single-transaction migration holding SHARE ROW EXCLUSIVE to close the dedup->constraint race (F5)"
    - "Archive-before-delete for recoverable dedup (dead_stock_snapshots_dedup_archive) (F5)"
    - "Stored DATE column (not STABLE date_trunc functional index) so a plain UNIQUE constraint can back ON CONFLICT"
    - "Table-scoped constraint guard via conrelid = 'dead_stock_snapshots'::regclass (F10)"
    - "Live DEFAULT mirrors schema.sql to avoid DEFAULT drift (F6)"
    - "Deploy-before-migrate ordering documented in upload.ts header (F3)"

key-files:
  created:
    - apps/worker/src/db/migrations/003-snapshot-reporting-period.sql
  modified:
    - apps/worker/src/db/schema.sql
    - apps/worker/src/routes/upload.ts

decisions:
  - "Stored reporting_period DATE column chosen over a functional UNIQUE index on date_trunc('month', snapshot_date) because date_trunc(timestamptz) is STABLE not IMMUTABLE and cannot reliably back an ON CONFLICT target"
  - "No standalone idx_dead_stock_snapshots_period added (F14) — the UNIQUE composite index leads with org_id, which every scorecard query already binds, so a single-column period index would be redundant"
  - "Migration run manually as neondb_owner via NEON SQL editor (pharmiq_app has no DDL rights)"
  - "depends_on 19-07 so the backward-compatible upsert worker is live before the UNIQUE constraint lands (F3)"

metrics:
  duration: "~12 minutes (incl. human-action migration checkpoint)"
  completed: "2026-06-14"
  tasks: 2
  files: 3
---

# Phase 19 Plan 06: reporting_period Column + Migration 003 Summary

**One-liner:** Adds the stored `reporting_period DATE NOT NULL` column + table-scoped `uq_dead_stock_snapshots_period` UNIQUE constraint to `dead_stock_snapshots` (schema.sql + a single locked, archiving, idempotent migration), the ON CONFLICT target that makes 19-07's last-write-wins upsert possible.

## Tasks Completed

| # | Name | Commit | Files |
|---|------|--------|-------|
| 1 | Add reporting_period column (+ live DEFAULT) + table-scoped UNIQUE to schema.sql, create single-transaction migration 003, document deploy ordering in upload.ts | a2d20fa | apps/worker/src/db/schema.sql, apps/worker/src/db/migrations/003-snapshot-reporting-period.sql, apps/worker/src/routes/upload.ts |
| 2 | checkpoint:human-action — deploy upsert worker (19-07) first, then run migration 003 in NEON SQL editor as neondb_owner | (live DDL — no code commit) | NEON live database |

## What Was Built

### Task 1 — schema + migration authoring

- `apps/worker/src/db/schema.sql`: `dead_stock_snapshots` CREATE TABLE block gains
  `reporting_period DATE NOT NULL DEFAULT date_trunc('month', now())::date` and
  `CONSTRAINT uq_dead_stock_snapshots_period UNIQUE (org_id, store_id, reporting_period)`. No standalone period index added (F14).
- `apps/worker/src/db/migrations/003-snapshot-reporting-period.sql`: one `BEGIN/COMMIT` transaction that
  (1) takes `LOCK TABLE … IN SHARE ROW EXCLUSIVE MODE` (F5), (2) adds the column nullable, (3) applies the
  live DEFAULT (F6), (4) backfills from `snapshot_date`, (5) preflight `RAISE NOTICE` + archives duplicate
  losers to `dead_stock_snapshots_dedup_archive` before deleting them (F5), (6) collapses duplicates keeping
  latest `snapshot_date`, (7) `SET NOT NULL`, (8) adds the UNIQUE constraint behind a `conrelid`-scoped guard (F10).
  Every statement is idempotent/re-runnable.
- `apps/worker/src/routes/upload.ts`: a `MIGRATION REQUIRED (Phase 19 — reporting_period)` header block with the
  `DEPLOY ORDERING (F3)` note. No executable code changed in this task (the upsert is 19-07).

### Task 2 — live migration (human-action checkpoint)

User deployed the 19-07 upsert worker first (F3 honored), then ran migration 003 as `neondb_owner` in the NEON SQL editor. Confirmed results:

- `reporting_period`: `is_nullable = NO`, `column_default = (date_trunc('month'::text, now()))::date` (F6 — matches schema.sql)
- `uq_dead_stock_snapshots_period` constraint present on `dead_stock_snapshots`
- `count(*) WHERE reporting_period IS NULL` = **0** (backfill succeeded)
- `dead_stock_snapshots_dedup_archive` = **5 rows** (5 duplicate losers collapsed and preserved — F5 recoverability)

## Verification

- `npx tsc --noEmit` — passes (apps/worker)
- `npx vitest run upload.test.ts scorecard.test.ts` — 36 passed, 0 failed (no executable change this plan)
- All Task 1 acceptance-criteria greps confirmed (schema column + constraint, migration lock/BEGIN/COMMIT, live DEFAULT, archive, RAISE NOTICE, conrelid guard, ADD COLUMN/CONSTRAINT, upload.ts header + deploy ordering)
- Live NEON checkpoint verified by user (column NOT NULL + default, constraint present, zero NULLs, archive count 5)

## Deviations from Plan

None — migration file matches the plan's specified SQL verbatim; checkpoint executed in the F3-mandated order.

## Known Stubs

None — schema, migration, and live database are all in sync.

## Threat Flags

None — all STRIDE mitigations implemented and exercised:
- T-19-06-01: backfill + dedup before ADD CONSTRAINT inside one SHARE ROW EXCLUSIVE transaction (F5) — constraint added with no failure
- T-19-06-02: column added nullable, backfilled, then SET NOT NULL — zero rejected rows (0 NULLs confirmed)
- T-19-06-03: 5 losers archived + preflight RAISE NOTICE before DELETE — collapse auditable/recoverable (F5)
- T-19-06-04: upsert worker (19-07) deployed before the constraint landed (F3, user-confirmed)
- T-19-06-05: constraint guard scoped via conrelid = 'dead_stock_snapshots'::regclass (F10)

## Self-Check: PASSED

- `apps/worker/src/db/schema.sql` — modified (reporting_period column + UNIQUE constraint)
- `apps/worker/src/db/migrations/003-snapshot-reporting-period.sql` — created
- `apps/worker/src/routes/upload.ts` — modified (migration header + deploy ordering)
- Commit a2d20fa — confirmed in git log
- Live migration confirmed by user (column, constraint, zero NULLs, archive=5)
- 36 tests passing
