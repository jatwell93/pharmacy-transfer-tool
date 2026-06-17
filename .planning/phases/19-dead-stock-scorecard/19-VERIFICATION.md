---
phase: 19-dead-stock-scorecard
verified: 2026-06-14T23:40:00Z
status: passed
human_items_resolved: 2026-06-17  # items 1-4 UAT-confirmed; item 5 (CR-02 index) applied to live NEON 2026-06-15
score: 4/4 must-haves verified
overrides_applied: 0
re_verification: false
human_verification:
  - test: "Trend chart renders with 2+ distinct reporting periods after a same-day backfill upload"
    expected: "The all-time monthly trend AreaChart shows at least 2 distinct month points; a prior-month backfill upload lands in its own (prior) month bucket, not the current month"
    why_human: "Requires live NEON data — the worker's reporting_period bucketing in Q3 is code-verified, but that the live table and migration 003 produce distinct reporting_period rows per store+period needs real upload data. UAT confirms this was live-verified; this item is recorded for completeness."
  - test: "MoM shows a real delta (hasPriorData=true) after same-day prior-month backfill + current-month upload"
    expected: "mom.currentTotal and mom.priorTotal differ and hasPriorData is true — the prior-month upload lands in the prior window (reporting_period-based), not the current window (F1 gap)"
    why_human: "Requires 2 distinct reporting_period rows live in NEON. Code-verified via Q4 SQL assertions in scorecard.test.ts; live UAT was confirmed per phase context. Recorded for completeness."
  - test: "Re-uploading an existing store+period replaces (not duplicates) the snapshot"
    expected: "The UPSERT ON CONFLICT (org_id, store_id, reporting_period) updates the existing row; the trend point value reflects the latest figures; other stores' contributions to that month are unchanged"
    why_human: "Atomicity of ON CONFLICT UPSERT is database-enforced; behaviour with real NEON data (multi-store aggregation) requires a live smoke test. UAT confirmed per phase context."
  - test: "Future reporting month is rejected at the API layer"
    expected: "POST /api/upload with a future reportingDate returns 400 with field: 'reportingDate'; the UploadModal surfaces the error under the month input"
    why_human: "Upload handler logic is code-verified (computeReportingPeriod future guard, CR-03 early validation). Live end-to-end through the modal needs human confirmation."
  - test: "Migration 003 idx_dead_stock_snapshots_period index exists in live NEON"
    expected: "SELECT indexname FROM pg_indexes WHERE tablename = 'dead_stock_snapshots' AND indexname = 'idx_dead_stock_snapshots_period'; returns one row"
    why_human: "The REVIEW.md live_followup explicitly states re-running migration 003 is needed in NEON to create the CR-02 compound index. The index is in schema.sql and migration 003 but per the code review resolution, re-running in NEON is still pending. Cannot verify a live NEON schema from code inspection alone."
---

# Phase 19: Dead Stock Scorecard Verification Report

**Phase Goal:** Users can see a Dead Stock Scorecard panel quantifying their top dead-stock exposures and whether the position is improving or worsening over time (monthly trend + month-over-month), with snapshots captured per store per reporting period (latest-upload-wins) so backfilled historical uploads bucket into the correct month.

**Verified:** 2026-06-14T23:40:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|---------|
| 1 | SCORE-01: User sees top-5 dead-stock SKU holdings | VERIFIED | Q1 in `scorecard.ts:27-49` queries `dead_stock` grouped by store+SKU, HAVING cost NOT NULL, LIMIT 5; `topSkus` rendered in `DeadStockScorecard.tsx:87-105`; `scorecard.test.ts` test 1 and 7 cover |
| 2 | SCORE-02: User sees top-5 departments by total dead-stock value | VERIFIED | Q2 in `scorecard.ts:53-70` queries `dead_stock` grouped by dept with blank/null bucket as "(No department)"; `topDepartments` rendered in `DeadStockScorecard.tsx:113-130`; `scorecard.test.ts` tests 2, 7 cover |
| 3 | SCORE-03: All-time monthly trend derived from `dead_stock_snapshots` history table, bucketed by `reporting_period` (not upload time) | VERIFIED | Q3 in `scorecard.ts:75-96` uses `DISTINCT ON (store_id, reporting_period)` ordered by `reporting_period, snapshot_date DESC` (latest-per-store-per-period); `monthlyTrend` rendered as an AreaChart in `DeadStockScorecard.tsx:143-182` (guarded: only renders if `length >= 2`); snapshot written in `upload.ts:332-343` via UPSERT ON CONFLICT `(org_id, store_id, reporting_period)` |
| 4 | SCORE-04: Rolling MoM comparison (current vs prior reporting_period), with period windows defined by `reporting_period` not upload time (F1 gap) | VERIFIED | Q4 in `scorecard.ts:104-142` defines CURRENT=latest `reporting_period` (rn=1), PRIOR=next-earlier (rn=2) via `ROW_NUMBER() OVER (ORDER BY reporting_period DESC)`; window membership filters on `reporting_period = (SELECT reporting_period FROM cur_period/prior_period)`; `scorecard.test.ts` test 10 (`callSql(3)`) captures emitted SQL and asserts `reporting_period`-based windowing and `ORDER BY store_id, reporting_period DESC, snapshot_date DESC` |
| 5 | Snapshots captured per store per reporting period (latest-upload-wins) via UPSERT | VERIFIED | `upload.ts:332-343`: INSERT ... ON CONFLICT (org_id, store_id, reporting_period) DO UPDATE SET total_value, total_units, snapshot_date; UNIQUE constraint `uq_dead_stock_snapshots_period` in `schema.sql:61` and migration 003 step 6 |
| 6 | Backfilled historical uploads bucket into the correct month (user-supplied `reportingDate`) | VERIFIED | `computeReportingPeriod()` at `upload.ts:71-106` parses YYYY-MM or YYYY-MM-DD, rejects future/invalid, normalises to first-of-month; `reportingDate` sent by UploadModal when month picker is non-empty (`UploadModal.tsx:170`); Q3 and Q4 read from `reporting_period` column not `snapshot_date` |
| 7 | CR-03 fix: `reportingDate` validated BEFORE any DB write | VERIFIED | `upload.ts:145-151` calls `computeReportingPeriod` and returns 400 if null — this is before the first `withOrgContext` at line 155 (org INSERT) |
| 8 | CR-01 fix: Migration 003 deduplicates by `reporting_period` (not `snapshot_date` month) | VERIFIED | `003-snapshot-reporting-period.sql:39-65`: JOIN predicate is `d.reporting_period = keep.reporting_period` with tiebreak on `snapshot_date`; archive INSERT and DELETE use the same predicate |

**Score:** 4/4 REQUIREMENTS truths verified (see Requirements Coverage section)

---

### Deferred Items

None.

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `apps/worker/src/db/schema.sql` | `dead_stock_snapshots` DDL, UNIQUE constraint, compound index, RLS enable/force, idempotent policy, GRANT | VERIFIED | Lines 53-62: table with `reporting_period DATE NOT NULL DEFAULT`, `CONSTRAINT uq_dead_stock_snapshots_period UNIQUE (org_id, store_id, reporting_period)`. Lines 99-103: 3 single-col indexes + CR-02 compound index `idx_dead_stock_snapshots_period`. Lines 115-116: ENABLE/FORCE RLS. Lines 131-137: DO $$ idempotent `org_isolation` policy. Line 145: GRANT includes `dead_stock_snapshots` |
| `apps/worker/src/db/migrations/003-snapshot-reporting-period.sql` | One-transaction migration: ADD COLUMN, backfill, dedup by reporting_period, NOT NULL, UNIQUE constraint, CR-02 compound index | VERIFIED | Full transaction (BEGIN/COMMIT), LOCK TABLE, ADD COLUMN IF NOT EXISTS, backfill NULLs only, archive losers, DELETE losers by `reporting_period` join, SET NOT NULL, ADD CONSTRAINT uq_dead_stock_snapshots_period (DO $$ guard), CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_period |
| `apps/worker/src/routes/scorecard.ts` | GET /scorecard — 5 queries returning topSkus, topDepartments, monthlyTrend (reporting_period bucketed), mom (reporting_period windowed), hasCostData | VERIFIED | 178 lines, all 5 queries present and substantive, response built at lines 160-170, registered in `index.ts:37` as `app.route('/api', scorecardRoute)` |
| `apps/worker/src/routes/upload.ts` | POST /upload snapshot UPSERT, GET /snapshot-exists, computeReportingPeriod with CR-03 early validation | VERIFIED | `computeReportingPeriod` at lines 71-106, CR-03 call+guard at 145-151, UPSERT at 332-343, `GET /snapshot-exists` at 407-436 with UUID_RE validation (F8) |
| `apps/web/src/components/DeadStockScorecard.tsx` | Panel with MoM headline, top-5 SKUs, top-5 departments, AreaChart trend, hasCostData notice | VERIFIED | 221 lines — all four dataset sections rendered with real data from `useScorecard()`; AreaChart only renders when `monthlyTrend.length >= 2`; MoM renders inverted-colour delta when hasPriorData is true |
| `apps/web/src/hooks/useScorecard.ts` | Fetches GET /api/scorecard via useFetch, returns scorecard/loading/error/refetch | VERIFIED | 44 lines, `fetchApi('/api/scorecard')`, parses as `ScoreData`, complete type-safe |
| `apps/web/src/pages/Dashboard.tsx` | DeadStockScorecard mounted in populated state | VERIFIED | Line 4 imports, line 83 renders `<DeadStockScorecard />` inside the `hasStores` branch |
| `apps/web/src/components/UploadModal.tsx` | Reporting-month input (local-time max, YYYY-MM placeholder), reportingDate in FormData, snapshot-exists warning (existing-store mode, F9) | VERIFIED | All 6 acceptance criteria patterns confirmed: `formData.append('reportingDate'` (1 match), `/api/snapshot-exists` (1), `type="month"` (1), `localCurrentMonth` (2+), `placeholder="YYYY-MM"` (1), `uploading will replace it` (1); F9 limitation documented at line 116 |
| `apps/worker/src/__tests__/scorecard.test.ts` | Tests for all 4 SCORE requirements including reporting_period SQL assertions | VERIFIED | 166 worker tests passing; test 10 (`Q4 windows membership by reporting_period`) captures emitted SQL and asserts the F1/F2 boundary fix |
| `apps/web/src/components/UploadModal.test.tsx` | Tests: reportingDate in FormData, no-reportingDate path, snapshot-exists warning, future-date error, local-time max | VERIFIED | File exists, 19 web tests passing |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `scorecard.ts` | GET `/api/scorecard` | `scorecardRoute.get('/scorecard', ...)` | WIRED | Registered: `index.ts:37` `app.route('/api', scorecardRoute)` |
| `upload.ts` | POST `/api/upload` snapshot UPSERT | `withOrgContext` INSERT ... ON CONFLICT | WIRED | Lines 332-343; ON CONFLICT target `(org_id, store_id, reporting_period)` matches schema UNIQUE constraint |
| `upload.ts` | GET `/api/snapshot-exists` | `uploadRoute.get('/snapshot-exists', ...)` | WIRED | Lines 407-436; registered via uploadRoute in `index.ts:33` |
| `DeadStockScorecard.tsx` | `useScorecard` hook | `import { useScorecard } from '../hooks/useScorecard'` | WIRED | Line 10 import, line 30 call, all 5 dataset fields destructured and rendered |
| `useScorecard.ts` | GET `/api/scorecard` | `fetchApi('/api/scorecard')` | WIRED | Line 30 in hook; response parsed as `ScoreData` |
| `Dashboard.tsx` | `DeadStockScorecard` | `import { DeadStockScorecard }` + `<DeadStockScorecard />` | WIRED | Lines 4 and 83 |
| `UploadModal.tsx` | POST `/api/upload` reportingDate | `formData.append('reportingDate', reportingDate)` | WIRED | Line 170; gated on `dsFile && reportingDate` |
| `UploadModal.tsx` | GET `/api/snapshot-exists` | `fetchApi('/api/snapshot-exists?...')` | WIRED | Lines 123 in useEffect; existing-store mode only (F9) |
| `schema.sql` UNIQUE constraint | UPSERT ON CONFLICT target in `upload.ts` | `CONSTRAINT uq_dead_stock_snapshots_period UNIQUE (org_id, store_id, reporting_period)` | WIRED | Schema line 61; upload.ts line 338 ON CONFLICT clause matches |

---

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| `DeadStockScorecard.tsx` | `scorecard` (topSkus, topDepartments, monthlyTrend, mom) | `useScorecard()` → `fetchApi('/api/scorecard')` → Q1-Q5 DB queries | Yes — 5 substantive SQL queries against `dead_stock` and `dead_stock_snapshots` tables | FLOWING |
| `scorecard.ts` Q3 | `monthlyTrend` array | `dead_stock_snapshots` WHERE org_id, DISTINCT ON (store_id, reporting_period) | Yes — real rows written by upload UPSERT | FLOWING |
| `scorecard.ts` Q4 | `mom` (currentTotal, priorTotal, hasPriorData) | `dead_stock_snapshots` partitioned by `ROW_NUMBER() OVER (ORDER BY reporting_period DESC)` | Yes — window-based aggregation of real snapshot rows | FLOWING |
| `UploadModal.tsx` | `periodSnapshotExists` | GET `/api/snapshot-exists` → DB EXISTS query | Yes — queries `dead_stock_snapshots` scoped by org_id+store_id+reporting_period | FLOWING |

---

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Worker tests — all scorecard + upload tests pass | `cd apps/worker && npx vitest run` | 166 passed (10 files) | PASS |
| Web tests — UploadModal.test.tsx + scorecard coverage | `cd apps/web && npx vitest run` | 19 passed (4 files) | PASS |
| Worker TypeScript — no type errors | `cd apps/worker && npx tsc --noEmit` | No output (clean) | PASS |
| Web TypeScript — no type errors | `cd apps/web && npx tsc --noEmit` | No output (clean) | PASS |
| scorecard.ts: Q3 uses DISTINCT ON (store_id, reporting_period) | grep | Match at line 83 | PASS |
| scorecard.ts: Q4 windows by reporting_period (not snapshot_date) | scorecard.test.ts test 10 + grep `ROW_NUMBER() OVER (ORDER BY reporting_period DESC)` | SQL assertion verified | PASS |
| upload.ts: CR-03 fix — computeReportingPeriod before first DB write | Line ordering check (145 vs 155) | computeReportingPeriod call and null-guard precede `INSERT INTO orgs` | PASS |
| schema.sql: CR-02 compound index present | grep `idx_dead_stock_snapshots_period` in schema.sql | 1 match at line 103 | PASS |
| migration 003: CR-01 fix — dedup by reporting_period column | grep in 003-snapshot-reporting-period.sql | `d.reporting_period = keep.reporting_period` join predicate confirmed | PASS |
| Live NEON: idx_dead_stock_snapshots_period created by re-run of migration 003 | Cannot verify programmatically | N/A — live DB check | SKIP (see Human Verification item 5) |

---

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|---------|
| SCORE-01 | 19-02, 19-03 | Top-5 dead-stock SKU holdings by value | SATISFIED | Q1 in scorecard.ts; topSkus rendered in DeadStockScorecard.tsx; scorecard.test.ts tests 1, 7 |
| SCORE-02 | 19-02, 19-03 | Top-5 departments by total dead-stock value | SATISFIED | Q2 in scorecard.ts; topDepartments rendered; scorecard.test.ts tests 2, 7 |
| SCORE-03 | 19-01, 19-02, 19-03, 19-06, 19-07, 19-08 | All-time trend chart from dead_stock_snapshots history, bucketed by reporting_period | SATISFIED | dead_stock_snapshots table with reporting_period column; UPSERT in upload.ts; Q3 uses DISTINCT ON (store_id, reporting_period); monthlyTrend AreaChart in DeadStockScorecard.tsx |
| SCORE-04 | 19-02, 19-03, 19-06, 19-07, 19-08 | Rolling MoM comparison (current vs prior reporting_period window) | SATISFIED | Q4 in scorecard.ts windows by reporting_period (ROW_NUMBER); MoMDelta component renders inverted-colour delta; scorecard.test.ts test 10 asserts SQL boundary |

---

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `apps/worker/src/routes/upload.ts` | 71-102 | `computeReportingPeriod` calls `new Date()` up to 3 times (IN-01 from code review) | Info | Midnight boundary inconsistency risk — minor; deferred to backlog per code review resolution |
| `apps/web/src/components/UploadModal.tsx` | 129 | `// eslint-disable-next-line react-hooks/exhaustive-deps` comment present but `fetchApi` IS in the dep array (IN-03 from code review) | Info | Misleading comment; no functional issue; deferred to backlog per code review resolution |
| `apps/worker/src/routes/upload.ts` | 319-331 | Non-atomic dead_stock replace + snapshot UPSERT comment (WR-02) | Warning | Acknowledged in code with atomicity note; failure path leaves stale (not phantom) snapshot; self-heals on re-upload; deferred to backlog per code review resolution |

No stub anti-patterns found. All `return null` occurrences in upload.ts are input-validation early returns inside `computeReportingPeriod` (not rendering stubs). No hardcoded empty arrays or objects flowing to rendering paths.

---

### Human Verification Required

#### 1. Trend chart renders with 2+ distinct reporting periods (live NEON)

**Test:** Upload a dead-stock file for an existing store with "Reporting month" set to a prior month (e.g. last month). Then upload again for the same or another store with "Reporting month" blank (current month). Open the Dashboard.

**Expected:** The all-time monthly trend AreaChart renders with at least 2 distinct month points. The prior-month backfill upload appears as its own (earlier) bucket — it does not collapse into the current month.

**Why human:** Requires live NEON rows with distinct `reporting_period` values. Code path is fully verified. Per phase context, UAT was already run and confirmed; this item is recorded for audit trail completeness.

---

#### 2. MoM shows a real delta after same-day backfill + current-month upload (F1 gap)

**Test:** After the uploads in item 1, confirm the MoM headline card shows a non-zero ▲/▼ delta with `hasPriorData = true`.

**Expected:** `currentTotal` and `priorTotal` differ; the inverted-colour arrow renders. The prior-month upload populates the prior window (rn=2 by `reporting_period`) — even though both uploads happened today.

**Why human:** Window correctness depends on live `reporting_period` rows in NEON. The Q4 SQL is code-verified and test 10 in scorecard.test.ts asserts the boundary at the SQL level. Per phase context, UAT confirmed this live.

---

#### 3. Re-upload replaces snapshot (not duplicates) without disturbing other stores

**Test:** Re-upload a dead-stock file for an existing store+period. Confirm the modal shows "already has a snapshot for that month — uploading will replace it." After upload, verify the trend point value reflects the new figures and other stores' contributions to that month are unchanged.

**Expected:** UPSERT ON CONFLICT updates one row; no duplicate rows for that (org_id, store_id, reporting_period); multi-store sum is correct.

**Why human:** UPSERT correctness against live NEON data with multi-store setup. Per phase context, UAT confirmed this live.

---

#### 4. Future reporting month is rejected end-to-end

**Test:** In the upload modal, set "Reporting month" to next month and attempt to upload a dead-stock file.

**Expected:** The server returns 400 with `field: 'reportingDate'`; the modal renders the error text under the month input (via `errors.reportingDate`).

**Why human:** The `max` attribute on the month input provides client-side convenience; the server-side `computeReportingPeriod` future guard is code-verified. End-to-end modal error display needs a live smoke test.

---

#### 5. CR-02 compound index exists in live NEON (migration 003 re-run)

**Test:** In the NEON SQL editor connected as `neondb_owner`, run:
```sql
SELECT indexname FROM pg_indexes
WHERE tablename = 'dead_stock_snapshots' AND indexname = 'idx_dead_stock_snapshots_period';
```

**Expected:** Returns exactly one row with `indexname = 'idx_dead_stock_snapshots_period'`.

**Why human:** The code review resolution (`19-REVIEW.md` `live_followup`) explicitly states migration 003 must be re-run in NEON to create this index. The index is present in `schema.sql` (line 103) and `003-snapshot-reporting-period.sql` (line 90-91) — but a second run of migration 003 is required since CR-02 was added after the first NEON run. Cannot verify a live database index from code inspection.

---

### Gaps Summary

No code-level gaps found. All four SCORE requirements are implemented, wired, and tested:

- SCORE-01 and SCORE-02 (top-5 SKUs and departments): substantive SQL queries, rendered in the component, test-covered.
- SCORE-03 (monthly trend from dead_stock_snapshots bucketed by reporting_period): snapshot table exists in schema.sql, upload UPSERT writes per (org, store, reporting_period), Q3 reads with DISTINCT ON (store_id, reporting_period), AreaChart renders.
- SCORE-04 (MoM by reporting_period windows): Q4 uses ROW_NUMBER() OVER (ORDER BY reporting_period DESC) to identify current and prior periods; test 10 asserts this at the SQL level.

The five human-verification items are all live-environment checks that cannot be resolved programmatically — four are confirmations of UAT already performed (per phase context), and one (CR-02 index re-run) is an explicit pending follow-up noted in the code review resolution.

---

_Verified: 2026-06-14T23:40:00Z_
_Verifier: Claude (gsd-verifier)_
