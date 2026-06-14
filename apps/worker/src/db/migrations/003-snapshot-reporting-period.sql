-- Migration 003 — Phase 19 gap closure: snapshot reporting period (one row per store+period, latest wins)
-- Run via the NEON SQL editor as neondb_owner. Do NOT use DATABASE_URL (pharmiq_app has no DDL rights).
-- DEPLOY ORDERING (F3): deploy the Phase 19 upsert worker (plan 19-07) BEFORE running this migration, so the
--   old plain-INSERT worker can never hit the new UNIQUE constraint after dead_stock was already replaced.
-- Safe to re-run — every statement is guarded (IF NOT EXISTS / table-scoped DO $$ guard on the constraint).
-- Runs in ONE transaction holding SHARE ROW EXCLUSIVE so a concurrent upload cannot recreate a duplicate
-- between the dedup DELETE and the ADD CONSTRAINT. Archives deleted losers to dead_stock_snapshots_dedup_archive.

BEGIN;

-- Block concurrent INSERT/UPDATE/DELETE on the table for the duration of this migration (but allow it to
-- proceed quickly). SHARE ROW EXCLUSIVE conflicts with the row-write locks an upload takes, closing the
-- dedup→constraint race window (F5). Released automatically at COMMIT/ROLLBACK.
LOCK TABLE dead_stock_snapshots IN SHARE ROW EXCLUSIVE MODE;

-- 1. Add the column nullable first so the backfill can populate it before NOT NULL is enforced.
ALTER TABLE dead_stock_snapshots
  ADD COLUMN IF NOT EXISTS reporting_period DATE;

-- 1b. Apply the live DEFAULT so the migrated schema matches schema.sql exactly (F6 — no DEFAULT drift).
ALTER TABLE dead_stock_snapshots
  ALTER COLUMN reporting_period SET DEFAULT date_trunc('month', now())::date;

-- 2. Backfill existing rows from snapshot_date (first-of-month). Idempotent: only fills NULLs.
UPDATE dead_stock_snapshots
  SET reporting_period = date_trunc('month', snapshot_date)::date
  WHERE reporting_period IS NULL;

-- 3. Preflight + archive (F5): record how many rows exist and copy the to-be-deleted "loser" duplicates
--    into an audit table BEFORE deleting, so the collapse is recoverable. Idempotent (archive table guarded,
--    only ever-once inserts the losers that still exist this run). RAISE NOTICE logs the preflight count.
CREATE TABLE IF NOT EXISTS dead_stock_snapshots_dedup_archive (LIKE dead_stock_snapshots);
DO $$
DECLARE total_before bigint; losers bigint;
BEGIN
  SELECT count(*) INTO total_before FROM dead_stock_snapshots;
  SELECT count(*) INTO losers
    FROM dead_stock_snapshots d
    JOIN dead_stock_snapshots keep
      ON d.org_id = keep.org_id AND d.store_id = keep.store_id
     AND d.reporting_period = keep.reporting_period
    WHERE (d.snapshot_date < keep.snapshot_date
           OR (d.snapshot_date = keep.snapshot_date AND d.id < keep.id));
  RAISE NOTICE 'Migration 003 preflight: % total rows, % duplicate losers to archive+delete', total_before, losers;
END $$;

-- (Archive the losers — same predicate as the DELETE in step 4.)
INSERT INTO dead_stock_snapshots_dedup_archive
  SELECT d.*
  FROM dead_stock_snapshots d
  JOIN dead_stock_snapshots keep
    ON d.org_id = keep.org_id AND d.store_id = keep.store_id
   AND d.reporting_period = keep.reporting_period
  WHERE (d.snapshot_date < keep.snapshot_date
         OR (d.snapshot_date = keep.snapshot_date AND d.id < keep.id));

-- 4. Collapse the duplicates for the same (org_id, store_id, reporting_period) keeping the latest
--    snapshot_date — otherwise the UNIQUE constraint below would fail to add.
DELETE FROM dead_stock_snapshots d
  USING dead_stock_snapshots keep
  WHERE d.org_id = keep.org_id
    AND d.store_id = keep.store_id
    AND d.reporting_period = keep.reporting_period
    AND (d.snapshot_date < keep.snapshot_date
         OR (d.snapshot_date = keep.snapshot_date AND d.id < keep.id));

-- 5. Enforce NOT NULL now that all rows are populated.
ALTER TABLE dead_stock_snapshots
  ALTER COLUMN reporting_period SET NOT NULL;

-- 6. Add the UNIQUE constraint (the ON CONFLICT target for the upsert in upload.ts). The guard is scoped to
--    THIS table via conrelid = 'dead_stock_snapshots'::regclass so a same-named constraint on another table
--    cannot satisfy it (F10). DO $$ guard = re-runnable.
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint
    WHERE conname = 'uq_dead_stock_snapshots_period'
      AND conrelid = 'dead_stock_snapshots'::regclass
  ) THEN
    ALTER TABLE dead_stock_snapshots
      ADD CONSTRAINT uq_dead_stock_snapshots_period UNIQUE (org_id, store_id, reporting_period);
  END IF;
END $$;

-- 7. (CR-02) Compound index covering the scorecard Q3/Q4 access pattern:
--    DISTINCT ON (store_id, reporting_period) ... WHERE org_id = ? ORDER BY ..., snapshot_date DESC.
--    The UNIQUE constraint above indexes (org_id, store_id, reporting_period) but not snapshot_date, so
--    the latest-per-period tie-break still sorts in memory. This index serves the full ORDER BY and keeps
--    Q3/Q4 off a sequential scan within the Worker CPU budget. Idempotent (IF NOT EXISTS).
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_period
  ON dead_stock_snapshots (org_id, store_id, reporting_period, snapshot_date DESC);

COMMIT;
