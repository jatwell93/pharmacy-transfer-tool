---
phase: 19-dead-stock-scorecard
plan: "01"
subsystem: database
tags: [postgres, neon, rls, schema, migration, dead-stock, snapshots, row-level-security]

# Dependency graph
requires:
  - phase: 16-schema-delivery
    provides: schema.sql DDL + migration-comment convention (run as neondb_owner), pharmiq_app role + org_isolation RLS pattern
provides:
  - dead_stock_snapshots table (history) live in NEON with RLS enforced
  - canonical dead_stock_snapshots DDL in schema.sql mirroring the dead_stock block
  - idempotent (DO $$ pg_policies guard) org_isolation policy for the new table
  - MIGRATION REQUIRED (Phase 19) comment block in upload.ts header
affects:
  - 19-02: writes dead_stock_snapshots rows on upload (the snapshot WRITE)
  - 19-dead-stock-scorecard: SCORE-03 trend / SCORE-04 MoM read from this table

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Idempotent RLS policy: wrap CREATE POLICY in DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_policies WHERE policyname=... AND tablename=...) THEN ... END IF; END $$; — CREATE POLICY has no IF NOT EXISTS, so the guard makes the Phase 19 migration safe to re-run"
    - "Schema-delivery convention (Phase 16): canonical DDL lives in schema.sql; the same SQL is mirrored verbatim into a MIGRATION REQUIRED comment block run manually as neondb_owner (pharmiq_app has no DDL rights)"

key-files:
  created: []
  modified:
    - apps/worker/src/db/schema.sql
    - apps/worker/src/routes/upload.ts

key-decisions:
  - "New dead_stock_snapshots org_isolation policy is wrapped in a DO $$ pg_policies guard (idempotent re-run) while the pre-existing bare CREATE POLICY lines for the other tables were left untouched — honours the file's run-once convention for existing tables while making the Phase 19 re-run claim truthful (D-01: new history table, D-04: Phase 16 schema-delivery convention)"
  - "Extended the existing single GRANT line to include dead_stock_snapshots rather than adding a second GRANT — matches every other app table, grants only SELECT/INSERT/UPDATE/DELETE (no DDL) per threat T-19-02"
  - "Migration run as neondb_owner (BYPASSRLS) — DDL only; pharmiq_app role created none of it. RLS ENABLE + FORCE both set so even the table owner is subject to org_isolation (mitigates T-19-01 information disclosure)"

patterns-established:
  - "Pattern: new RLS tables added after Phase 16 wrap their CREATE POLICY in a DO $$ pg_policies guard so migrations stay re-runnable without weakening the policy"

requirements-completed: [SCORE-03, SCORE-04]

# Metrics
duration: ~1 day (spanned human-action checkpoint)
completed: 2026-06-04
---

# Phase 19 Plan 01: dead_stock_snapshots Schema + NEON Migration Summary

**Added the `dead_stock_snapshots` history table (table + 3 indexes + ENABLE/FORCE RLS + idempotent org_isolation policy + extended GRANT) to schema.sql, mirrored it into a re-runnable MIGRATION REQUIRED (Phase 19) comment in upload.ts, and applied it live to NEON as neondb_owner with RLS verified.**

## Performance

- **Tasks:** 2 (1 auto, 1 human-action checkpoint)
- **Files modified:** 2
- **Completed:** 2026-06-04

## Accomplishments

- `schema.sql` now carries the canonical `dead_stock_snapshots` DDL, mirroring the `dead_stock` block: table (`id`, `org_id`, `store_id`, `snapshot_date`, `total_value`, `total_units`), three indexes (`_org`, `_store`, `_date`), `ENABLE`/`FORCE ROW LEVEL SECURITY`, an idempotent `org_isolation` policy, and the extended GRANT.
- The new `org_isolation` policy is wrapped in a `DO $$ ... pg_policies ... END $$;` guard so re-running the Phase 19 migration produces no errors — the Phase 19 "safe to re-run" claim is genuinely true.
- `upload.ts` header gained the `MIGRATION REQUIRED (Phase 19)` comment block carrying the exact SQL (CREATE TABLE, 3 indexes, ENABLE/FORCE, the DO $$ policy guard, and GRANT), matching the Phase 7/16 documentation style. No upload.ts logic changed — the snapshot WRITE is Plan 19-02.
- **MIGRATION APPLIED 2026-06-04 (run as neondb_owner):** the live `dead_stock_snapshots` table exists in NEON with `relrowsecurity` and `relforcerowsecurity` both true and the `org_isolation` policy present (human-verified at the checkpoint), mirroring the Phase 16 "MIGRATION APPLIED" state convention.

## Task Commits

1. **Task 1: Add dead_stock_snapshots DDL to schema.sql and migration comment to upload.ts** — `eeaaa4a` (feat)
2. **Task 2: Run the Phase 19 migration in the NEON SQL editor** — human-action checkpoint (no code commit; DDL applied live to NEON, confirmed "migrated")

**Plan metadata:** this SUMMARY commit (docs)

## Files Created/Modified

- `apps/worker/src/db/schema.sql` — added the dead_stock_snapshots block: table + 3 indexes + ENABLE/FORCE RLS + idempotent DO $$ org_isolation policy + extended GRANT (single line, now includes dead_stock_snapshots)
- `apps/worker/src/routes/upload.ts` — added the MIGRATION REQUIRED (Phase 19) comment block (verbatim DDL with the DO $$ policy guard) to the file header; no logic change

## Decisions Made

- **Idempotent policy for the new table only:** the new `dead_stock_snapshots` `org_isolation` policy is wrapped in a `DO $$` `pg_policies` guard so the Phase 19 migration is genuinely re-runnable, while the pre-existing bare `CREATE POLICY` lines for orgs/stores/dead_stock/etc. were left untouched (the file's run-once convention). Per **D-01** (new dead_stock_snapshots history table) and **D-04** (Phase 16 schema-delivery convention: schema.sql DDL + migration comment run as neondb_owner).
- **Single extended GRANT, not a second GRANT line:** dead_stock_snapshots was folded into the existing app-tables GRANT, giving pharmiq_app only SELECT/INSERT/UPDATE/DELETE (no DDL) — matching every other app table (threat T-19-02 accepted).
- **ENABLE + FORCE RLS:** both set so even the table owner is subject to org_isolation, closing the silent-bypass risk in T-19-01.

## Deviations from Plan

None — plan executed exactly as written. Task 2 was a blocking human-action checkpoint (only `neondb_owner` can run DDL); the human ran the migration in the NEON SQL editor and confirmed with "migrated".

## Issues Encountered

None. The migration applied cleanly; the human confirmed table existence, `relrowsecurity`/`relforcerowsecurity` both true, and the `org_isolation` policy present.

## User Setup Required

None — the one manual step (running the Phase 19 migration as neondb_owner) was completed at the Task 2 checkpoint on 2026-06-04.

## Next Phase Readiness

- The history table is live with org-isolation RLS enforced — **Plan 19-02** can now implement the snapshot WRITE on upload.
- SCORE-03 (trend) and SCORE-04 (MoM) have their schema foundation; the actual reads land once 19-02 begins populating snapshots.

## Verification

- `npx tsc --noEmit` passed and `npx vitest run` stayed green at Task 1 (comment + schema-only change, no behavioural change to upload.ts).
- Live table existence + RLS (`relrowsecurity`/`relforcerowsecurity` both true) + `org_isolation` policy confirmed by the human at the Task 2 checkpoint.
- Migration is idempotent — the DO $$ pg_policies guard means a second run produces no errors.

## Self-Check: PASSED

| Check | Result |
|-------|--------|
| Task 1 committed as `eeaaa4a` | PASS |
| `CREATE TABLE IF NOT EXISTS dead_stock_snapshots` in schema.sql | PASS |
| `CREATE POLICY org_isolation ON dead_stock_snapshots` wrapped in DO $$ guard | PASS |
| GRANT line extended to include dead_stock_snapshots (single line) | PASS |
| `MIGRATION REQUIRED (Phase 19)` block in upload.ts | PASS |
| `npx tsc --noEmit` / `npx vitest run` green at Task 1 | PASS |
| Live NEON table + RLS + org_isolation policy (human-verified) | PASS |

---
*Phase: 19-dead-stock-scorecard*
*Completed: 2026-06-04*
