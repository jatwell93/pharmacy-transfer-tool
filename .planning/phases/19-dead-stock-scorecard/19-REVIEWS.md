---
phase: 19
reviewers: [gemini, codex]
reviewed_at: 2026-06-01T13:53:31Z
plans_reviewed: [19-01-PLAN.md, 19-02-PLAN.md, 19-03-PLAN.md, 19-04-PLAN.md, 19-05-PLAN.md]
skipped: [claude (self — running inside Claude Code), qwen (OAuth free tier discontinued 2026-04-15), coderabbit/opencode/cursor (not installed)]
---

# Cross-AI Plan Review — Phase 19: Dead Stock Scorecard

## Gemini Review

# Cross-AI Plan Review: Phase 19 — Dead Stock Scorecard

This review evaluates the implementation plans (19-01 through 19-05) for the Dead Stock Scorecard phase.

## 1. Summary
The implementation plans for Phase 19 are exceptionally robust, exhibiting a deep understanding of the project's existing architecture and data lifecycle. The critical decision to introduce a `dead_stock_snapshots` table (Plan 19-01) correctly addresses a fundamental limitation in the current "delete-and-replace" upload logic, enabling meaningful trend analysis (SCORE-03) and MoM comparisons (SCORE-04). The plans follow a logical, tiered execution order (Wave 1: Schema/Docs, Wave 2: Logic/API, Wave 3: UI) that respects both data availability and functional dependencies.

## 2. Strengths
*   **Architectural Foresight:** Identifying that historical data was not being preserved and proactively adding a snapshot table demonstrates superior technical analysis.
*   **Domain-Specific UI Logic:** Correctly implementing inverted semantic colors (Teal/Green for decrease, Red for increase) aligns the tool with the primary user goal: reducing dead stock.
*   **Strict Pattern Adherence:** The plans leverage "Analog-Driven Development" by explicitly referencing and mirroring existing files (`dead-stock-summary.ts`, `CostReport.tsx`), which minimizes cognitive load and ensures code consistency.
*   **Exhaustive SQL Aggregation:** The use of `DISTINCT ON` for monthly trends and `AVG` for rolling windows provides accurate metrics that account for multiple uploads within a single period.
*   **Defensive Engineering:** Explicitly addressing the NEON driver's string-serialization quirk via numeric/boolean coercion in the Worker route is a high-signal detail that prevents silent NaN failures in the frontend.

## 3. Concerns
*   **Initial Empty State (LOW):** Both the Trend chart and MoM indicator will show "collecting" messages until enough data is gathered (at least two uploads across multiple periods). While the UI handles this gracefully, users may initially find the dashboard less "alive."
*   **Sequential Query Latency (LOW):** The `/api/scorecard` route executes 5 sequential database calls. Given the low complexity of the individual queries and the RLS-scoped indexing, the impact should be negligible (estimated <200ms overhead), but it is a point to monitor if org data grows significantly.
*   **Manual Migration Checkpoint (MEDIUM):** The success of the entire phase hinges on the manual execution of the NEON DDL. Plan 19-01 includes a blocking human-action checkpoint, which is appropriate, but any deviation from the provided SQL will break the Wave 2 implementation.
*   **X-Axis Label Collision (LOW):** On the AreaChart, as data accumulates over many months, X-axis labels may eventually overlap. `recharts` typically handles this, but the chart configuration might require `interval="preserveStartEnd"` if the range extends beyond 12-18 months.

## 4. Suggestions
*   **Metric Card Min-Width:** Add a `min-width` to the metric cards in `DeadStockScorecard.tsx` to prevent layout "jank" when the value switches between loading/collecting states and actual currency values.
*   **Last Updated Indicator:** Consider surfacing the `snapshot_date` of the most recent snapshot in the MoM card (e.g., "Last updated: 2 hours ago") to give the user confidence in the data's freshness.
*   **Snapshot Write Resilience:** In `upload.ts`, ensure the snapshot write is wrapped in the same transaction context (via `withOrgContext`) so that an upload cannot partially succeed (i.e., data is uploaded but no snapshot is recorded).

## 5. Risk Assessment
**Overall Risk: LOW**

**Justification:** The plans are additive rather than destructive. They introduce a new, isolated table for history and a single new API route. The logic uses verified idioms from the existing codebase. The inclusion of TDD for both the upload computation and the backend aggregation ensures that any regressions or logic errors will be caught during the execution phase. The only operational risk is the manual DB migration, which is adequately gated by checkpoints.

**Verdict:** The plans are approved for execution. Proceed with Wave 1.

---

## Codex Review

## Summary

The Phase 19 plans are generally well-structured, traceable to decisions D-01..D-17, and split the work into sensible waves: docs/schema first, backend capture/API next, frontend last. The biggest risks are not scope or architecture, but a few correctness details that could create misleading scorecard data: boolean coercion in the API, ranking queries that may surface null-cost rows despite D-13, and snapshot writes happening before the upload replacement succeeds.

## Strengths

- Clear dependency ordering: schema/docs in Wave 1, snapshot/API in Wave 2, frontend in Wave 3.
- Good recognition that `dead_stock.uploaded_at` cannot support history because uploads delete-and-replace.
- Strong RLS/security posture: new table gets RLS, `org_isolation`, app-role grants, and route queries use `withOrgContext`.
- Good test intent, especially for snapshot totals, call order, ROU-only uploads, route coercion, and static 500 errors.
- UI plan covers all required empty/collecting states: no prior MoM data, insufficient trend points, missing cost data.
- D-17 requirements/doc reconciliation is correctly planned, which should prevent verifier conflict.

## Concerns

- **HIGH: `Boolean("false")` bug in Plan 03.**
  The route plan says booleans should be coerced with `Boolean(r.field)`, but `Boolean("false") === true`. If NEON returns boolean aggregates as strings, `hasPriorData` and `hasCostData` can be wrong. This directly affects SCORE-04 and the missing-cost notice.

- **HIGH: Snapshot write can record failed uploads.**
  Plan 02 writes `dead_stock_snapshots` before `DELETE` and before the final `dead_stock` insert. If the later delete/insert fails, the upload returns 500 but the snapshot row remains, creating false trend/MoM history. The context allows "immediately after the new insert" as long as totals come from incoming rows, which would avoid this inconsistency.

- **MEDIUM: Top ranking SQL may include null-cost groups.**
  Query 1 and Query 2 use `FILTER` inside `SUM`, but do not exclude groups whose value is entirely null. Those groups sink via `NULLS LAST`, then the response maps `Number(null)` to `0`, so zero-value/unvalued rows can appear if there are fewer than five valued rows. D-13 says null `cost_ex` rows are excluded from value rankings.

- **MEDIUM: Re-runnable migration claim is not fully true.**
  `CREATE POLICY org_isolation ON dead_stock_snapshots ...` has no `IF NOT EXISTS`. If the migration is run twice, table/index creation is safe, but policy creation will error. Plan 01 says re-runs are safe because of `IF NOT EXISTS`, which is incomplete.

- **MEDIUM: Manual migration checkpoint blocks automation.**
  Plan 01 is `autonomous: false`, and Plan 04 has a manual UI gate. That is acceptable operationally, but it means the phase cannot complete unattended. If this is intended, fine; if the execution system expects autonomous waves, this will stall.

- **LOW: Top SKU grouping may split one holding by description.**
  Query 1 groups by `d.store_id, s.name, d.sku, d.description`. If FRED rows ever contain the same SKU/store with inconsistent descriptions, one holding can split into multiple ranked rows. Probably low risk if source data is one row per SKU.

- **LOW: Plan 04 has no automated UI tests.**
  It relies on `tsc`, `vite build`, and human verification. That may be enough for this milestone, but layout regressions and no-prior/trend states are user-visible and only manually checked.

## Suggestions

- Replace boolean coercion with explicit parsing:
  ```ts
  const toBool = (v: unknown) => v === true || v === 'true';
  ```
  Use this for `hasPriorData` and `hasCostData`.

- Move the snapshot insert to after the successful `dead_stock` insert, still computing totals from incoming `rows`. If possible, put snapshot/delete/insert in one transaction; otherwise, after-insert is safer than before-delete for history integrity.

- Update ranking queries to exclude unvalued groups:
  ```sql
  HAVING SUM(d.cost_ex * d.soh) FILTER (
    WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL
  ) IS NOT NULL
  ```
  Or put `WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL` in the ranking queries if unvalued rows should never participate.

- Make the migration policy creation idempotent, for example with a `DO $$ BEGIN IF NOT EXISTS (...) THEN CREATE POLICY ...; END IF; END $$;` block, or document that rerunning after policy creation will produce a harmless duplicate-policy error.

- Add one frontend component test or lightweight mocked render test for `DeadStockScorecard` covering: no prior period, delta down = teal/down arrow, delta up = red/up arrow, trend `<2` points message, missing cost notice.

- In Plan 03 tests, assert `"false"` string handling specifically, not only `"true"`.

- Consider using `COALESCE(MAX(d.description), '')` and grouping only by `store_id`, `store_name`, `sku` for Top SKU holdings if duplicate SKU rows per store are possible.

## Risk Assessment

**Overall risk: MEDIUM.**

The architecture is sound and the plans should achieve SCORE-01..04, but there are a few data correctness traps that would be hard to notice after release because the UI would still render plausible numbers. Fixing boolean parsing, null-cost ranking exclusion, and snapshot write timing before execution would reduce the phase to low risk.

---

## Consensus Summary

Both reviewers independently endorse the **architecture** — the `dead_stock_snapshots` table as the correct fix for the delete-and-replace data lifecycle, the three-wave dependency ordering, the RLS/`withOrgContext` security posture, and the analog-driven adherence to existing files. Where they diverge is risk rating: **Gemini rated LOW**, **Codex rated MEDIUM**, because Codex surfaced two HIGH-severity data-correctness bugs that Gemini did not catch.

### Agreed Strengths
- **Snapshot table is the right architectural call** — both flagged that `dead_stock.uploaded_at` cannot support history under delete-and-replace, and both praised the proactive fix.
- **Sound wave-based dependency ordering** (schema/docs → backend → UI).
- **Strong, consistent RLS/security model** inherited from established patterns.
- **Precise SQL aggregation** (`DISTINCT ON` for monthly, averaging for rolling windows).
- **Good test intent** and comprehensive empty/collecting-state UI coverage.
- **D-17 docs reconciliation** correctly planned to avoid verifier conflict.

### Agreed Concerns (highest priority — raised by both)
1. **Manual migration dependency (MEDIUM ×2):** Entire phase hinges on manual NEON DDL execution; any deviation breaks Wave 2. Both note the checkpoint is appropriate but fragile.
2. **Snapshot write integrity (Codex HIGH / Gemini suggestion):** Both independently landed on the same fix — the snapshot write must be transaction-safe. Codex specifically warns that writing the snapshot *before* the DELETE records false history if the upload then fails; Gemini frames it as "wrap in the same transaction context." **Strongest cross-reviewer signal — address before execution.**
3. **Sequential query latency (LOW ×2):** Five sequential DB calls in `/api/scorecard`; negligible now, monitor as org data grows.
4. **X-axis label collision (LOW ×2):** Both recommend `interval="preserveStartEnd"` on the AreaChart `XAxis` for long time ranges.
5. **"Last updated" signal (suggestion ×2):** Both suggest surfacing the latest `snapshot_date` in the MoM card for data-freshness confidence.

### Divergent Views (worth investigating — Codex-only HIGH findings)
- **`Boolean("false") === true` coercion bug (Codex HIGH):** If NEON returns boolean aggregates as strings, `Boolean(r.field)` makes `hasPriorData`/`hasCostData` always true, directly corrupting SCORE-04 and the missing-cost notice. Gemini praised the coercion as "defensive engineering" without spotting this trap. **Recommend the explicit `toBool` parser before execution.**
- **Null-cost groups leaking into Top-5 rankings (Codex MEDIUM):** `FILTER`-inside-`SUM` doesn't exclude fully-null groups; `NULLS LAST` + `Number(null) → 0` can surface zero-value rows when fewer than 5 valued items exist, contradicting D-13. Add a `HAVING ... IS NOT NULL` guard.
- **Migration idempotency overstated (Codex MEDIUM):** `CREATE POLICY` lacks `IF NOT EXISTS`, so Plan 01's "re-runs are safe" claim is incomplete; a second run errors on policy creation.

**Net recommendation:** Architecture approved. Before Wave 2 execution, fix the three Codex-identified correctness traps (boolean parsing, snapshot write timing, null-cost ranking exclusion) and make the migration policy idempotent — these are the items that would silently produce plausible-but-wrong scorecard numbers.
