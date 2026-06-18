---
status: resolved
phase: 19-dead-stock-scorecard
source: 19-01-SUMMARY.md, 19-02-SUMMARY.md, 19-03-SUMMARY.md, 19-04-SUMMARY.md, 19-05-SUMMARY.md
started: 2026-06-09T00:00:00Z
updated: 2026-06-14T00:00:00Z
resolved_by: [19-06, 19-07, 19-08, 19-09]
resolved_note: "Gap-closure plans 19-06..09 delivered all 5 'missing' items (reporting_period column + UNIQUE constraint, UPSERT snapshot write, optional reporting-month input, MoM latest-per-store by reporting_period, replace warning). User-verified live 2026-06-14 (trend renders 2+ periods, MoM real delta after same-day backfill). NOTE: the related_observation pie-chart 'RESOLVED' was premature — pie chart still shows inconsistent store count; tracked in .planning/todos/pending/pie-chart-store-count-flicker.md."
---

## Current Test

[testing complete]

## Tests

### 1. Cold Start Smoke Test
expected: Kill any running worker/web dev servers. Clear ephemeral state (temp DBs, caches, .wrangler local state). Start the app from scratch (worker + web). Server boots without errors, and a primary action — loading the Dashboard while signed in — returns live data with no 500s in the worker logs.
result: pass

### 2. Scorecard Appears on Dashboard (All Tiers)
expected: After at least one dead-stock upload exists, open the Dashboard (route `/`). Below the CTA block, a "Dead Stock Scorecard" panel is visible in a widened container. It appears for every plan tier — including a free-tier account (no upgrade gate hiding it).
result: pass

### 3. MoM Headline with Inverted Colours
expected: The scorecard shows a "Dead Stock Value (Rolling 30 Days)" headline with the current 30-day total in AUD. The month-over-month delta uses inverted colours — a DOWN arrow (▼) in teal when dead-stock value fell (good), an UP arrow (▲) in red when it rose (bad).
result: pass

### 4. No-Prior-Period State
expected: For an org with only one period of history (no prior 30-day window), instead of an arrow/delta the headline shows a muted "No prior period to compare yet" message — no misleading colour or arrow.
result: pass

### 5. Top 5 Dead Stock Holdings List
expected: A "Top 5 Dead Stock Holdings" ranked list shows up to five rows, each with SKU, description, store, and dollar value, ordered by value descending. Holdings with no cost data are excluded (never shown as $0).
result: pass

### 6. Top 5 Departments by Value List
expected: A "Top 5 Departments by Value" list (side by side with holdings) shows up to five departments ranked by total value, merged org-wide. Items with no department appear under a "(No department)" bucket.
result: pass

### 7. All-Time Monthly Trend Chart
expected: With 2+ months of snapshot history, an all-time monthly trend area chart renders in teal. X-axis labels stay readable (first/last always shown) even as months accumulate.
result: issue
reported: "Trend not working. Had an old upload ~30 days ago, then uploaded this month's numbers for 3 stores; re-ran match (worked) but dashboard still shows nothing under trend. Worker logs show all endpoints 200 OK (GET /api/scorecard 200 OK). Side note: on /upload the dead-stock-by-store pie chart only shows ONE store's numbers though 3 stores were uploaded and matched successfully."
severity: major

### 8. Trend Collecting State
expected: With fewer than 2 months of history, instead of a chart the panel shows a muted "Trend builds as you upload over time." message.
result: pass
note: "User sees exact 'Trend builds as you upload over time.' message. Scorecard response confirms monthlyTrend has exactly 1 point (2026-06-01). Behaves as designed for <2 points — confirms test 7 root cause rather than a defect in this state."

### 9. Missing-Cost Amber Notice
expected: If any store lacks cost data (hasCostData false), an amber notice appears telling the user to upload a FRED Stock Valuation report — rather than silently undervaluing the totals.
result: pass
note: "Correctly hidden with hasCostData=true; user has previously viewed the notice appearing when cost data was missing."

### 10. Snapshot History Accrues on Upload
expected: Each successful dead-stock upload records one snapshot per store. Re-running the scorecard after a new upload reflects updated trend/MoM data. A ROU-only upload (no dead-stock file) records no snapshot, and a failed dead-stock upload leaves no snapshot row.
result: pass
note: "User re-ran a single-store dead-stock upload; rolling 30-day MoM total updated on the dashboard, confirming the snapshot write fires per upload. No new trend point appeared — consistent with the test 7 root cause (snapshot_date=NOW() collapses into the current month bucket)."

## Summary

total: 10
passed: 9
issues: 1
pending: 0
skipped: 0
blocked: 0

## Gaps

- truth: "All-time monthly trend chart renders when 2+ months of snapshot history exist"
  status: resolved
  reason: "User reported: trend shows nothing after an old (~30-day) upload + this month's 3-store upload + successful re-match; scorecard returns 200 OK. Side observation: /upload dead-stock-by-store pie chart shows only 1 of 3 uploaded stores."
  severity: major
  test: 7
  root_cause: "dead_stock_snapshots.snapshot_date is written as NOW() (upload.ts:258), i.e. the upload timestamp, not the report's reporting period. The trend query buckets by date_trunc('month', snapshot_date), so every upload today — including re-uploaded historical files — collapses into the current calendar month (2026-06-01). Result: monthlyTrend always has exactly 1 point until a real new calendar month passes, so the chart never renders. Same cause makes MoM hasPriorData=false (all snapshots within last 30 days)."
  artifacts:
    - path: "apps/worker/src/routes/upload.ts"
      line: 258
      issue: "snapshot_date set to NOW() instead of a reporting-period date; historical re-uploads cannot build trend/MoM history"
  decision: |
    DECIDED (user, 2026-06-14): make snapshot identity consistent across the whole app —
    EXACTLY ONE snapshot per (org, store, reporting period/month), LATEST UPLOAD WINS.
    (a) Default reporting period = NOW() (current behaviour preserved for normal monthly uploads).
    (b) Add an OPTIONAL user-supplied reporting date on the upload form so a missed/wrong month can be
        backfilled or corrected; when provided it sets the snapshot's reporting period, else NOW().
    (c) Re-uploading for a store+period REPLACES the existing snapshot (upsert / last-write-wins) rather
        than stacking a second row — mirrors the dead_stock table, which is already delete-and-replace so
        live holdings always reflect only the most recent file.
    (d) Warn on upload when a snapshot already exists for that store+period (e.g. "Balwyn already has a
        May snapshot — uploading will replace it with the new figures").
  consistency_note: |
    Current queries DISAGREE on source-of-truth and must be unified to latest-per-store:
    - Trend (scorecard.ts Q3, lines 81-94): already latest-per-store-per-month via
      DISTINCT ON (store_id, date_trunc('month', snapshot_date)) ORDER BY ... snapshot_date DESC. Correct.
    - MoM (scorecard.ts Q4, lines 106-126): uses AVG(total_value) over the rolling 30/60-day windows, so
      multiple in-window uploads are AVERAGED, not last-write-wins — inconsistent with the trend.
    With one-row-per-(store,period) enforced at write time, MoM should switch from AVG(...) to the latest
    snapshot per store in each window so both views agree. Trend's DISTINCT ON then becomes belt-and-suspenders.
  missing:
    - "Schema: add a UNIQUE constraint on dead_stock_snapshots (org_id, store_id, reporting_period) where reporting_period = date_trunc('month', snapshot_date) (or a dedicated reporting_period column); ship as a re-runnable migration + mirror in schema.sql per the Phase 16/19 convention. Update the MIGRATION REQUIRED block in upload.ts."
    - "upload.ts (line ~257): change the snapshot INSERT to an UPSERT (ON CONFLICT (org_id, store_id, reporting_period) DO UPDATE SET total_value=..., total_units=..., snapshot_date=...) so latest upload wins; one row per store per period."
    - "Add an optional 'reporting date/month' input to the dead-stock upload UI (apps/web); default empty = today. Plumb it through the upload request; server uses it for the snapshot period when present, else NOW(). Validate server-side; reject future dates."
    - "scorecard.ts Q4 (MoM): replace AVG(total_value) per store with latest-snapshot-per-store within each rolling window so MoM is consistent with the trend's latest-wins rule."
    - "Upload UX: detect when a snapshot already exists for the chosen store+period and warn the user that uploading will replace it (matches the delete-and-replace behaviour of dead_stock)."
  related_observation: "RESOLVED — /upload pie chart showed only one store due to stale single-store state; after re-upload it loaded all 3 stores. Not a persistent defect. topSkus showing only Sunshine is plausible (per-store-SKU ranking; Sunshine holds the top 5 by value), not a scoping bug."
  design_question: resolved
