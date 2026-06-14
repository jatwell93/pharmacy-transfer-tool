---
phase: 19
scope: gap-closure (plans 19-06 .. 19-09)
reviewers: [gemini, codex]
reviewed_at: 2026-06-14T00:00:00Z
plans_reviewed: [19-06-PLAN.md, 19-07-PLAN.md, 19-08-PLAN.md, 19-09-PLAN.md]
note: Supersedes the original Phase 19 plan review. This run reviews ONLY the gap-closure plans that fix UAT test 7 (trend chart never renders). Qwen was unavailable (free tier discontinued); Claude skipped (self).
---

# Cross-AI Plan Review — Phase 19 (Gap Closure)

## Gemini Review

This review evaluates the **GAP-CLOSURE** implementation plans (19-06 through 19-09) designed to resolve the failure of the all-time dead-stock trend chart (UAT Test 7).

### 1. Summary
Plans 19-06 through 19-09 provide a comprehensive and technically sound resolution to the trend chart defect. By transitioning from a timestamp-based snapshot (`NOW()`) to a deterministic `reporting_period` (first-of-month), the plans enable historical backfills and enforce a "latest-upload-wins" rule. The strategy of using a stored `DATE` column with a `UNIQUE` constraint is robust, as it provides a stable target for `ON CONFLICT` upserts. The coordination between schema, backend, and frontend ensures that the data remains consistent across all views (Trend vs. MoM) while providing necessary guardrails in the UI.

### 2. Strengths
- **Idempotent Migration Strategy:** Plan 19-06 includes a critical pre-deduplication step in the migration (`DELETE FROM dead_stock_snapshots d USING ...`) which ensures the `UNIQUE` constraint can be added to existing data without a key collision error.
- **Consistent Source of Truth:** Plan 19-08 correctly refactors the MoM query (Q4) to move from `AVG` to `DISTINCT ON (store_id)`, ensuring the dashboard's headline metrics align with the "latest-wins" logic shown in the trend chart.
- **Defensive Validation:** Plan 19-07 implements future-date rejection both in the `upload` and `snapshot-exists` handlers.
- **UX Guardrails:** `GET /api/snapshot-exists` (Plan 19-07/09) allows the UI to warn users before they overwrite a period's data, mimicking existing safety patterns.
- **Testing Rigor:** Non-vacuous negative tests (Plan 19-07, Task 2c) verify a failure to write data when validation fails.

### 3. Concerns
- **[LOW] Default Value Drift:** In Plan 19-06, `schema.sql` adds a `DEFAULT` using `date_trunc('month', now())::date`. Postgres `now()` (UTC) and the application's definition of "now" must remain aligned to avoid snapshots landing in the wrong month near UTC midnight.
- **[LOW] Manual DDL Coordination:** As `pharmiq_app` has no DDL rights, the Wave 5 automated tests depend on the developer having completed the blocking manual checkpoint in 19-06.

### 4. Suggestions
- **UTC Documentation:** In `computeReportingPeriod` (Plan 19-07), add a comment explaining UTC normalization keeps "first-of-month" identical regardless of Worker timezone.
- **UI Input Fallback:** Add `placeholder="YYYY-MM"` to the `type="month"` input for browsers without a native month picker.
- **Migration Log:** Run `SELECT count(*)` before/after the `DELETE` step to confirm how many duplicates were collapsed.

### 5. Risk Assessment
**Overall Risk: LOW.** The stored `reporting_period` column is the most stable path for Postgres `ON CONFLICT` targets. The dependency chain (Schema → Backend → Frontend) is logically ordered.

---

## Codex Review

### Summary
Plans 19-06/07/09 should make the all-time trend render by introducing a canonical monthly `reporting_period`, enforcing one row per org/store/period, upserting replacements, and exposing the period in the upload UI. However, plan 19-08 does **not** fully close the MoM defect: Q4 still filters by `snapshot_date` (upload time). A prior-month backfill uploaded today remains in the current 30-day window, so `hasPriorData` can still be false. The trend fix is viable, but the complete plan set should not proceed unchanged.

### Strengths
- The dedicated `reporting_period DATE` column is preferable to a timezone-sensitive functional index on `TIMESTAMPTZ`.
- `UNIQUE (org_id, store_id, reporting_period)` exactly models the locked identity rule and is a valid `ON CONFLICT` target.
- Migration ordering is correct: add nullable column, backfill, deduplicate, set `NOT NULL`, then add uniqueness.
- The upsert correctly updates totals and `snapshot_date`, giving deterministic latest-upload-wins behavior.
- Q3 correctly moves from upload-time bucketing to `reporting_period`.
- Q4 removes `AVG(total_value)` and adopts latest-per-store selection.
- `orgId` remains JWT-derived; the existence query runs through `withOrgContext`.
- The upload negative assertion scans every SQL callback, making the "no snapshot written" check meaningful.
- The final human checkpoint covers the original UAT scenario, replacement behavior, warning, and future-period rejection.

### Concerns
- **[HIGH] Q4 still uses upload time.** Both windows filter on `snapshot_date`. Backfilling May and June on the same day puts both rows in the current window. The plan 19-09 expectation that this produces `hasPriorData=true` is therefore incorrect.
- **[HIGH] Q4 may choose the wrong period for a store.** Because it orders by `snapshot_date DESC`, a historical month backfilled after a current-month upload can supersede the current period inside the same window.
- **[HIGH] Migration/deployment compatibility gap.** Once the unique constraint is installed, the old worker still performs a plain `INSERT`. Re-uploading the same store/current period before 19-07 is deployed will fail after live `dead_stock` data has already been replaced.
- **[MEDIUM] Snapshot and live-data replacement are not atomic.** The DELETE/INSERT and the snapshot upsert use separate `withOrgContext` calls. A failed upsert can leave current holdings changed while snapshot history stays stale.
- **[MEDIUM] Migration is vulnerable to concurrent uploads.** A write between deduplication and constraint creation can recreate a duplicate and fail `ADD CONSTRAINT`. No transaction/lock/maintenance window is specified.
- **[MEDIUM] Existing duplicate deletion is irreversible.** Rows sharing an upload month may be intended historical reports whose true periods are unknowable. The migration silently deletes all but one without archive or preflight report.
- **[MEDIUM] Live schema will not match `schema.sql`.** Migration 003 never runs `ALTER COLUMN ... SET DEFAULT`, so canonical and migrated schemas diverge.
- **[MEDIUM] Date parsing too permissive.** `new Date(raw)` accepts formats outside the contract and normalizes invalid calendar dates. Require an exact format and round-trip-valid date.
- **[MEDIUM] Existence warning only works in existing-store mode.** A new-store flow that resolves to an existing store cannot query by `store.id`, so replacement may occur without the promised warning.
- **[MEDIUM] Scorecard tests do not prove query behavior.** Mocked rows and source-text inspection cannot demonstrate correct row selection at window boundaries; they would not catch the `snapshot_date` semantic error.
- **[LOW] Constraint guard insufficiently scoped.** Checking only `pg_constraint.conname` could match a same-named constraint on another table/schema.
- **[LOW] Standalone `reporting_period` index may be redundant** given the unique index starting with `org_id`.
- **[LOW] Browser month calculation uses UTC.** `new Date().toISOString().slice(0,7)` can show the previous month near local month boundaries in Australia/Sydney.
- **[LOW] Endpoint type declares `exists: boolean` but compares to `'true'`.** Type as `boolean | string` or use the project's DB-boolean helper.

### Suggestions
- Rewrite Q4 to filter and order by reporting semantics, not upload semantics: use `reporting_period` for window membership and `reporting_period DESC, snapshot_date DESC` for latest-per-store selection.
- Define rolling-30 boundary behavior for a month-granularity field (30/31-day months, exact boundary dates).
- Add a test: a May backfill uploaded in June contributes to the prior window while June contributes to the current window.
- Add a test: an older period uploaded later than the current period must still select the current period.
- Run migration 003 in a transaction with an appropriate lock, or document a short upload maintenance window.
- Coordinate migration and worker deployment as one operation, or deploy backward-compatible upsert code first.
- Archive deduplicated rows or produce a preflight duplicate report before deleting.
- Add the live-column default in migration 003 so schemas match.
- Validate `reportingDate` with an exact `YYYY-MM-DD`/`YYYY-MM` parser; reject normalized invalid dates.
- Validate `storeId` as a UUID so malformed queries return 400, not a DB-driven 500.
- Replace source-file grep tests with captured SQL assertions; add a focused Postgres integration test for Q3/Q4.
- Compute the input's `max` from the browser's local year/month, not UTC.
- Verify multi-store aggregation explicitly: replacing one store/month must not remove or double another store's contribution.

### Risk Assessment
**HIGH.** Schema and trend architecture are mostly correct, but Q4 retains the original upload-time/reporting-time confusion, so the documented end-to-end MoM verification can still fail after all four plans ship. Migration concurrency, deployment ordering, and non-atomic writes add operational risk. Fixing the Q4 time basis and migration rollout would reduce the set to ~MEDIUM/LOW.

---

## Consensus Summary

Both reviewers agree the **schema design is sound** and the **trend chart (SCORE-03) fix will work**. They diverge sharply on overall risk (Gemini LOW vs Codex HIGH), and the divergence is driven by one substantive finding Gemini missed: **Q4 (MoM, SCORE-04) still windows by `snapshot_date`, not `reporting_period`.**

### Agreed Strengths
- Stored `reporting_period DATE` column over a timezone-sensitive functional index — a valid, stable `ON CONFLICT` target (both).
- `UNIQUE (org_id, store_id, reporting_period)` exactly models the locked identity rule (both).
- Idempotent migration ordering: add nullable → backfill → dedup → NOT NULL → UNIQUE (both).
- Q3 trend correctly re-buckets by `reporting_period` (both).
- Q4 drops `AVG` for latest-per-store selection (both — though Codex notes the window basis is still wrong).
- `orgId` stays JWT-derived; queries run through `withOrgContext` (both).
- The `snapshot-exists` warning UX mirrors existing dead-stock safety patterns (both).
- Final human-verify checkpoint covers the original UAT scenario (both).

### Agreed Concerns
- **[HIGH — single most important] Q4 rolling windows still filter by `snapshot_date`.** Codex flags this as HIGH; it directly contradicts the gap's purpose (decoupling reporting period from upload time). A backfilled prior month uploaded today stays in the *current* 30-day window, so `hasPriorData` can remain false and 19-09's end-to-end MoM verification can still fail. **The plan-checker did not catch this — it accepted Q4 because AVG was removed, but the window membership semantics were never corrected.** Fix: window Q4 by `reporting_period`, and order latest-per-store by `reporting_period DESC, snapshot_date DESC`.
- **[LOW, both] UTC / timezone month-boundary drift** in `computeReportingPeriod` (server) and the browser month input (`toISOString().slice(0,7)`) for Australia/Sydney — could place a snapshot or the UI default in the wrong month near midnight. Document/normalize explicitly; compute the input `max` from local time.

### Divergent Views (worth investigating)
- **Overall risk: Gemini LOW vs Codex HIGH.** Resolve in Codex's favor on the Q4 point — it is a concrete, testable defect, not a stylistic preference.
- **Deployment/migration operational safety (Codex only, HIGH/MEDIUM):** old worker's plain `INSERT` breaks after the UNIQUE constraint lands (deploy ordering); migration lacks a transaction/lock against concurrent uploads; dedup `DELETE` is irreversible with no preflight/archive. Gemini treated manual-DDL coordination as merely LOW. These are real for a live multi-tenant DB and cheap to address (coordinate migration+deploy, wrap migration in a txn/lock, add a pre-DELETE count/archive).
- **Test depth (Codex only, MEDIUM):** source-text grep / mocked-row tests don't prove window-boundary query behavior. Consider captured-SQL assertions or a focused Q3/Q4 integration test — this is exactly what would have caught the Q4 defect.

### Recommended action
Re-plan with feedback before executing: `/gsd-plan-phase 19 --reviews`. Priority fixes — (1) Q4 window basis → `reporting_period`; (2) add the two backfill/late-upload boundary tests; (3) migration+deploy coordination and a transaction/lock + pre-DELETE archive/count; (4) document UTC handling and tighten `reportingDate`/`storeId` validation.
