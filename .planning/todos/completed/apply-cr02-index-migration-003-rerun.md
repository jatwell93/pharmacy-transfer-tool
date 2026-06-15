---
type: ops-followup
created: 2026-06-14
source: 19-REVIEW.md CR-02 + 19-VERIFICATION.md item 5
area: NEON database (dead_stock_snapshots)
severity: medium
resolves_phase: 19
---

# Apply CR-02 scorecard index to NEON (re-run migration 003)

The compound index `idx_dead_stock_snapshots_period (org_id, store_id, reporting_period,
snapshot_date DESC)` exists in `apps/worker/src/db/schema.sql` and migration 003 but is
NOT yet in the live NEON database. Without it, scorecard Q3/Q4 run as full org scans and
may approach the Cloudflare Worker CPU budget once an org accrues significant snapshot history.

**Action:** In the NEON SQL editor as `neondb_owner`, re-run
`apps/worker/src/db/migrations/003-snapshot-reporting-period.sql` (now idempotent and
re-run-safe after the CR-01 fix). It skips the already-present column/constraint and runs
`CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_period ...`.

**Verify:**
`SELECT indexname FROM pg_indexes WHERE tablename = 'dead_stock_snapshots' AND indexname = 'idx_dead_stock_snapshots_period';`
→ expects one row.

Also redeploy the worker so the CR-03 fix (reportingDate validated before any DB write) goes live.
