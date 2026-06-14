---
phase: 19-dead-stock-scorecard
reviewed: 2026-06-14T00:00:00Z
depth: standard
files_reviewed: 8
files_reviewed_list:
  - apps/worker/src/routes/upload.ts
  - apps/worker/src/__tests__/upload.test.ts
  - apps/worker/src/routes/scorecard.ts
  - apps/worker/src/__tests__/scorecard.test.ts
  - apps/worker/src/db/schema.sql
  - apps/worker/src/db/migrations/003-snapshot-reporting-period.sql
  - apps/web/src/components/UploadModal.tsx
  - apps/web/src/components/UploadModal.test.tsx
findings:
  critical: 3
  warning: 5
  info: 3
  total: 11
status: resolved
resolution:
  date: 2026-06-14
  blockers_fixed: [CR-01, CR-02, CR-03]
  commits:
    - "e0c1aaa fix(19): validate reportingDate before any DB write (CR-03)"
    - "1babbff fix(19): dedup migration by reporting_period + add scorecard index (CR-01, CR-02)"
  also_addressed: [IN-02]
  live_followup: "CR-02 index requires re-running migration 003 (idempotent) in NEON as neondb_owner to create idx_dead_stock_snapshots_period; CR-03 ships with the next worker deploy."
  deferred: "WR-01..WR-05, IN-01, IN-03 — minor, not blocking; candidates for backlog."
---

# Phase 19 Gap-Closure: Code Review Report

> **Resolution (2026-06-14):** All 3 blockers fixed (commits e0c1aaa, 1babbff); IN-02 also addressed.
> Live follow-up: re-run migration 003 in NEON to create the CR-02 index. Warnings deferred to backlog.

**Reviewed:** 2026-06-14T00:00:00Z
**Depth:** standard
**Files Reviewed:** 8
**Status:** issues_found

## Summary

This review covers the Phase 19 gap-closure changes: the `reporting_period` UPSERT snapshot write
and `snapshot-exists` endpoint in `upload.ts`, scorecard Q3/Q4 period windowing in `scorecard.ts`,
the single-transaction NEON migration `003-snapshot-reporting-period.sql`, the updated `schema.sql`,
and the `UploadModal` reporting-month input and snapshot-exists warning.

The SQL injection surface is clean — all DB writes use the NEON tagged-template driver with no
string interpolation of user-supplied values. UUID pre-validation on `/snapshot-exists` (F8) is
present and correct. The `computeReportingPeriod` round-trip validation for calendar invalidity
(2026-02-31 etc.) and the UTC normalization (F12) are correct. The UPSERT ON CONFLICT target
matches both the migration and schema UNIQUE constraint. The boolean coercion (`toBool`) and
`Number()` defensive wrappers in `scorecard.ts` are correct.

Three blockers are found: the migration dedup predicate joins on `snapshot_date` month rather than
the freshly-backfilled `reporting_period` column, creating a scenario where the ADD CONSTRAINT
step can fail if any row's `reporting_period` diverges from its `snapshot_date` month. A missing
compound index on `(org_id, store_id, reporting_period, snapshot_date)` makes the DISTINCT ON
queries in both Q3 and Q4 full scans that can time out and produce 500 errors instead of scorecard
data. And `computeReportingPeriod` validation fires after two DB writes (org upsert + store
upsert/insert) have already committed, so a rejected `reportingDate` can silently create a new
store record as a side-effect of a 400 response.

---

## Critical Issues

### CR-01: Migration dedup joins on `snapshot_date` month instead of `reporting_period` — ADD CONSTRAINT can fail

**File:** `apps/worker/src/db/migrations/003-snapshot-reporting-period.sql:39-65`

**Issue:** After the backfill at step 2 (line 26), `reporting_period` is set for every row.
The UNIQUE constraint added in step 6 is on `(org_id, store_id, reporting_period)`. The dedup
DELETE at lines 59–65 must remove all rows that violate that constraint — i.e., all but the
latest row for each `(org_id, store_id, reporting_period)` tuple. Instead the DELETE joins on:

```sql
date_trunc('month', d.snapshot_date)::date = date_trunc('month', keep.snapshot_date)::date
```

This is the `snapshot_date` month, NOT the `reporting_period` column. These are equivalent only
when `reporting_period` was always derived from `snapshot_date`. But as of Phase 19, users can
supply a `reportingDate` different from the upload date — and even before Phase 19, if any row
was manually corrected or imported with a `reporting_period` value that doesn't match its
`snapshot_date` month, the DELETE predicate will fail to find and remove those duplicates.
When `ADD CONSTRAINT` then runs in step 6, it hits those surviving duplicates and raises a
unique-violation error, rolling back the entire transaction and leaving the table unmodified.

The archive INSERT (lines 48–55) has the same predicate, so it also archives the wrong set.

**Fix:** Replace the `snapshot_date`-based join in the losers count, the archive INSERT, and the
DELETE with a join on the constraint column itself:

```sql
-- In the DO $$ losers count:
SELECT count(*) INTO losers
  FROM dead_stock_snapshots d
  JOIN dead_stock_snapshots keep
    ON d.org_id = keep.org_id
   AND d.store_id = keep.store_id
   AND d.reporting_period = keep.reporting_period
  WHERE d.snapshot_date < keep.snapshot_date
     OR (d.snapshot_date = keep.snapshot_date AND d.id < keep.id);

-- Archive INSERT and DELETE — same join predicate change:
JOIN dead_stock_snapshots keep
  ON d.org_id = keep.org_id
 AND d.store_id = keep.store_id
 AND d.reporting_period = keep.reporting_period
WHERE d.snapshot_date < keep.snapshot_date
   OR (d.snapshot_date = keep.snapshot_date AND d.id < keep.id)
```

---

### CR-02: Missing index on `reporting_period` — DISTINCT ON in Q3 and Q4 is a full org scan

**File:** `apps/worker/src/db/schema.sql:99-101` / `apps/worker/src/db/migrations/003-snapshot-reporting-period.sql`

**Issue:** The schema indexes `dead_stock_snapshots` on `(org_id)`, `(store_id)`, and
`(snapshot_date)` individually. Both Q3 (`scorecard.ts:82-95`) and Q4 (`scorecard.ts:111-142`)
use `DISTINCT ON (store_id, reporting_period) ORDER BY store_id, reporting_period, snapshot_date DESC`
with a `WHERE org_id = ?` filter. Without a compound index covering
`(org_id, store_id, reporting_period, snapshot_date)`, Postgres must read every snapshot row for
the org, sort it in memory, and then deduplicate. For an org with many stores and months of
history, this exceeds `work_mem` and spills to disk. Under Cloudflare Worker's CPU time budget
this can produce a query timeout. A timeout propagates as a 500 error with the static message
"Failed to load scorecard" — the scorecard silently fails to load rather than showing a partial
result. This is a correctness risk (feature unavailability) rather than a performance preference.

Neither migration 003 nor `schema.sql` adds this index.

**Fix:** Add to `schema.sql` alongside the existing snapshot indexes, and add to migration 003
before the COMMIT:

```sql
-- In schema.sql:
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_period
  ON dead_stock_snapshots(org_id, store_id, reporting_period, snapshot_date DESC);

-- In migration 003 before COMMIT:
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_period
  ON dead_stock_snapshots(org_id, store_id, reporting_period, snapshot_date DESC);
```

---

### CR-03: `computeReportingPeriod` validation fires after two DB writes — invalid date creates a new store as a side-effect of a 400

**File:** `apps/worker/src/routes/upload.ts:261-267`

**Issue:** `reportingPeriod` is validated at line 261. By that point the following DB writes have
already committed: the org upsert (line 143), the store SELECT (line 150), and — if the store did
not yet exist — the store INSERT (lines 168–175). If a new-store upload carries an invalid
`reportingDate` and a dead-stock file, the handler returns 400 but the store row created at line
168 is permanent. On the next upload attempt the store exists (returning `existing[0]`) rather
than being created, which is benign functionally but means:

1. A 400 response has an observable DB side-effect (store creation).
2. Any code that audits stores to infer "uploads attempted" will count this phantom store.
3. The `store_number` from a rejected request is silently persisted.

**Fix:** Move the `computeReportingPeriod` call and its null-check immediately after the file size
checks and before any DB interaction (before line 143). Since `reportingDate` is only sent with a
dead-stock file, gate the validation on `dsFile instanceof File`:

```typescript
// After size checks, before any withOrgContext calls:
let reportingPeriodForSnapshot: string | null = null;
if (dsFile instanceof File) {
  reportingPeriodForSnapshot = computeReportingPeriod(reportingDateRaw);
  if (reportingPeriodForSnapshot === null) {
    return c.json(
      { error: 'Reporting date is invalid or in the future. Use YYYY-MM or YYYY-MM-DD in the current month or earlier.', field: 'reportingDate' },
      400,
    );
  }
}
```

Then use `reportingPeriodForSnapshot` (non-null asserted) in the snapshot UPSERT instead of
re-calling `computeReportingPeriod` at line 261.

---

## Warnings

### WR-01: `snapshot-exists` effect depends on `fetchApi` which may be unstable — potential spurious repeated requests

**File:** `apps/web/src/components/UploadModal.tsx:117-129`

**Issue:** The `useEffect` at line 117 lists `fetchApi` in its dependency array (line 129). `fetchApi`
comes from `useFetch()` at line 21. If `useFetch` returns a new function reference on every render
(no `useCallback` memoization inside the hook), the effect re-fires on every render cycle while
the modal is open with a DS file selected, even when no user-visible state has changed. The
`cancelled` flag prevents stale state writes, but the GET `/api/snapshot-exists` requests are
issued unnecessarily on every render.

The ESLint suppression at line 128 (`// eslint-disable-next-line react-hooks/exhaustive-deps`)
does not actually suppress anything here because `fetchApi` IS in the array — so the comment is
misleading (see IN-03).

**Fix:** Either ensure `useFetch` memoizes its return value with `useCallback`, or remove `fetchApi`
from the dependency array (keeping the suppression comment to explain the omission):

```typescript
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [isOpen, store, dsFile, reportingMonth]);
```

---

### WR-02: Non-atomic dead_stock replace + snapshot UPSERT — failed snapshot UPSERT leaves period missing from trend/MoM

**File:** `apps/worker/src/routes/upload.ts:280-339`

**Issue:** The code comment at lines 319–327 acknowledges the atomicity gap but understates the
consequence for a first-time upload to a new `reporting_period`. After the dead_stock DELETE
(line 280) and INSERT (line 299) commit successfully, if the snapshot UPSERT (line 328) fails
(e.g., NEON transient error on a separate HTTP round-trip), the state is:

- New dead-stock rows are live and served to Q1/Q2 (ranked lists).
- No `dead_stock_snapshots` row exists for this `(org_id, store_id, reporting_period)`.
- Q3 (trend) and Q4 (MoM) silently exclude this store for the period.

The comment says "leaving this period's snapshot history stale (not falsely written)" — that is
only true when a prior snapshot exists for the period. For a brand-new period the result is absence,
not staleness: the store is invisible to all trend and MoM calculations until the user re-uploads.
Since the user sees a 500 error (not a partial-success message), they may not know to re-upload.

**Fix (immediate — improve the 500 message to guide recovery):**

```typescript
return c.json({
  error: 'Upload failed — database error. Please try again. If this error persists, re-uploading the same file will restore the scorecard history for this period.',
}, 500);
```

**Fix (correct — wrap in one transaction):** Extend `withOrgContext` to accept an array of query
callbacks and issue them atomically, then wrap the DELETE, INSERT, and UPSERT into a single call.

---

### WR-03: `scorecard.ts` Q4 returns `currentTotal: 0` when no snapshots exist — indistinguishable from real $0 inventory

**File:** `apps/worker/src/routes/scorecard.ts:164-167`

**Issue:** When `dead_stock_snapshots` has no rows for the org, Q4 returns an empty set
(`q4 = []`). Lines 165–167 apply:

```typescript
currentTotal: Number(q4[0]?.current_total ?? 0),
priorTotal:   Number(q4[0]?.prior_total   ?? 0),
hasPriorData: toBool(q4[0]?.has_prior_data),
```

`q4[0]` is `undefined`, so `currentTotal` and `priorTotal` are both `0` and `hasPriorData` is
`false`. This is identical to a real org that has $0 of dead stock and no prior period. The
frontend cannot distinguish "no data yet" from "genuinely zero inventory." If the MoM card renders
"No change from prior month" for `hasPriorData: false`, that message is shown to a brand-new user
with no uploads rather than a "no data yet" prompt.

**Fix:** Add a `hasCurrentData` flag:

```typescript
mom: {
  currentTotal:    Number(q4[0]?.current_total ?? 0),
  priorTotal:      Number(q4[0]?.prior_total   ?? 0),
  hasPriorData:    toBool(q4[0]?.has_prior_data),
  hasCurrentData:  q4.length > 0,
},
```

---

### WR-04: `handleUpload` does not reset `uploadedCounts` at the start of a new attempt

**File:** `apps/web/src/components/UploadModal.tsx:162-198`

**Issue:** `setErrors({})` is called at line 164 when `handleUpload` begins, but
`setUploadedCounts(null)` is not. After a successful upload, `uploadedCounts` is set (line 190)
and the button row switches to "Done." If a user somehow triggers a second upload attempt before
the DOM settles — or if future code removes the "Done"-only branch — stale row counts from the
first upload would remain visible while the second upload is in progress.

**Fix:**

```typescript
async function handleUpload() {
  setIsUploading(true);
  setErrors({});
  setUploadedCounts(null);   // reset before new attempt
  // ...
}
```

---

### WR-05: `schema.sql` RLS policy for `dead_stock_snapshots` is idempotency-guarded but all other table policies are not — re-run hazard

**File:** `apps/worker/src/db/schema.sql:125-135`

**Issue:** The `org_isolation` policy for `orgs`, `stores`, `rou_data`, and `dead_stock` is
created with bare `CREATE POLICY` statements (lines 125–128). The same policy for
`dead_stock_snapshots` was wrapped in a `DO $$ IF NOT EXISTS` guard when it was added in Phase 19
(lines 129–135). The inconsistency means `schema.sql` cannot be safely re-run in full against an
existing database — the bare `CREATE POLICY` statements will fail with "policy already exists" for
all tables except `dead_stock_snapshots`. This undermines the file's usefulness as a reference
schema for NEON branch setup.

**Fix:** Either wrap all `CREATE POLICY` statements in `IF NOT EXISTS` guards for consistency and
safe re-runs, or add a prominent comment at the top of `schema.sql` warning that it is run-once
and must not be re-executed against an existing database.

---

## Info

### IN-01: `computeReportingPeriod` instantiates `new Date()` up to three times — minor midnight-boundary inconsistency

**File:** `apps/worker/src/routes/upload.ts:75-103`

**Issue:** The function creates a fresh `new Date()` at line 75 (default branch), line 93 (future
guard for YYYY-MM-DD), and line 98 (future guard for YYYY-MM). A request that arrives within a
millisecond of UTC midnight could compare against two different UTC dates. The UTC normalization
commentary (F12) correctly documents the concern for the output value, but does not address the
multi-snapshot issue for the guard comparisons.

**Fix:** Capture `new Date()` once at the top of the function and reuse it throughout:

```typescript
function computeReportingPeriod(raw: string | null): string | null {
  const now = new Date();  // single snapshot for consistent comparison
  // ...replace all other `new Date()` calls with `now`
}
```

---

### IN-02: Upload test future-date assertion hardcodes `calls.length === 2` — fragile to call-sequence changes

**File:** `apps/worker/src/__tests__/upload.test.ts:572`

**Issue:** `expect(calls.length).toBe(2)` asserts an exact internal call count (org upsert + store
SELECT). The meaningful assertion — that no snapshot INSERT was issued — is already tested at lines
569–571. The call-count assertion will spuriously fail if the handler call ordering changes (e.g.,
if CR-03 is fixed and `reportingDate` is validated before any DB calls, reducing `calls.length`
to 0).

**Fix:** Remove line 572 or replace with a comment explaining the expected count is tied to current
handler ordering.

---

### IN-03: ESLint suppression comment at `UploadModal.tsx:128` does not suppress anything — misleading

**File:** `apps/web/src/components/UploadModal.tsx:128`

**Issue:** `// eslint-disable-next-line react-hooks/exhaustive-deps` appears on the line before the
closing of the `useEffect` dependency array. `react-hooks/exhaustive-deps` fires when a variable
used inside the effect is MISSING from the array. Since `fetchApi` is currently listed in the
array, the rule would not fire here regardless of the comment. The comment misleads future
maintainers into thinking a known violation was intentionally suppressed, when no violation exists
at that point.

**Fix:** If `fetchApi` is intentionally included in the array (to react to hook reference changes),
remove the suppression comment. If `fetchApi` is intentionally excluded to prevent spurious
re-runs (see WR-01), remove `fetchApi` from the array and keep the comment to explain why:

```typescript
// fetchApi excluded: useFetch does not guarantee a stable reference; including it
// would cause spurious snapshot-exists fetches on every render.
// eslint-disable-next-line react-hooks/exhaustive-deps
}, [isOpen, store, dsFile, reportingMonth]);
```

---

_Reviewed: 2026-06-14T00:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
