# Phase 19: Dead Stock Scorecard - Context

**Gathered:** 2026-06-01
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver a **free-tier Dead Stock Scorecard** panel that quantifies an org's dead stock exposure and whether it is improving or worsening over time. Four metrics (SCORE-01..04):

1. **Top 5 dead stock SKUs** by total value (per store-holding, ranked org-wide).
2. **Top 5 departments** by total dead stock value (merged org-wide).
3. **All-time trend chart** of total dead stock value over time.
4. **Month-over-month indicator** showing whether total dead stock value rose or fell.

The panel renders on the **home Dashboard** below the existing CTAs, only when the org has dead-stock data.

**Critical scope note (discovered during discussion):** The roadmap/REQUIREMENTS assumed the trend (SCORE-03) and MoM (SCORE-04) could be derived directly from existing `dead_stock.uploaded_at` rows "with no new table." This is **false** — `upload.ts` does `DELETE FROM dead_stock` per store before each insert, so only the *latest* snapshot per store exists and there is **no history to derive a trend from**. This phase therefore introduces a small **`dead_stock_snapshots`** summary table to record history going forward. The "no new table" line in REQUIREMENTS was written before the delete-and-replace behaviour was known and is superseded by the decisions below.

</domain>

<decisions>
## Implementation Decisions

### History Capture (SCORE-03, SCORE-04)
- **D-01:** Add a new NEON table **`dead_stock_snapshots`**. Columns: `org_id` (uuid/text, FK to orgs), `store_id` (uuid, FK to stores), `snapshot_date TIMESTAMPTZ NOT NULL DEFAULT now()`, `total_value DOUBLE PRECISION NOT NULL`, `total_units DOUBLE PRECISION NOT NULL`. One row **per store, per dead-stock upload**.
- **D-02:** The snapshot is written **inside the per-store dead-stock branch of `upload.ts`, BEFORE the `DELETE FROM dead_stock`** (or immediately after the new insert — but it must capture the *incoming* upload's position, not the soon-to-be-deleted prior rows). Compute totals from the just-parsed `rows`: `total_value = Σ(cost_ex × soh)` over rows where `cost_ex` is non-null; `total_units = Σ(soh)`. This makes a snapshot equal what `dead-stock-summary` reports immediately after the upload.
- **D-03:** Snapshots are written **only on dead-stock uploads**, never on ROU uploads.
- **D-04:** Schema delivery follows the Phase 16 convention: (a) add the `CREATE TABLE` DDL + index + RLS enable + `org_isolation` policy + `GRANT` to `pharmiq_app` in `apps/worker/src/db/schema.sql`, and (b) add a `-- MIGRATION REQUIRED (Phase 19)` comment block in `upload.ts` with the exact `CREATE TABLE IF NOT EXISTS dead_stock_snapshots (...)` + `ALTER TABLE ... ENABLE/FORCE ROW LEVEL SECURITY` + `CREATE POLICY org_isolation ...` + `GRANT` statements to run in the NEON SQL editor as `neondb_owner` before deploy. RLS `org_isolation` policy MUST match the existing pattern (`org_id = current_setting('request.jwt.claims', true)::json->>'org_id'`).
- **D-05:** Trend chart aggregates **by calendar month**: one point per month = sum across stores of each store's **latest** snapshot within that month. (Chart axis is monthly even though the MoM headline uses rolling windows — see D-12.)
- **D-06:** **Empty/collecting state:** Top-5 SKUs and Top-5 Departments work immediately from the current `dead_stock` (latest snapshot). The **trend chart and MoM indicator** show a muted "Trend builds as you upload over time" / "No prior period to compare yet" message until there are ≥2 data points / a prior window exists. Do not fake a 0% or an arrow.

### Scorecard Placement & Layout (SCORE-01..04 UI)
- **D-07:** Renders on **`apps/web/src/pages/Dashboard.tsx`**, in the **populated state** (org has ≥1 store with dead-stock data), **below** the existing "Ready to run a match" heading + CTA buttons. Keep the existing brand-new-org empty state unchanged. Widen the page container beyond the current `max-w-xl` to give the scorecard room (CTAs can stay narrow or move into the wider container — Claude's discretion on exact container structure).
- **D-08:** Free-tier — visible to **all plan tiers** (no Pro gate). Do not import a `plan_tier` gate for this panel.
- **D-09:** Vertical layout, scannable top-to-bottom:
  1. **MoM headline** — prominent total dead stock value with ▲/▼ vs prior period.
  2. **Two side-by-side ranked lists** — Top 5 SKUs (left) | Top 5 Departments (right).
  3. **Full-width monthly trend chart** below.

### Ranking & Value Rules (SCORE-01, SCORE-02)
- **D-10:** **Top 5 SKUs are ranked per store-holding, NOT merged across stores.** Each row is a `(store, sku)` holding showing **SKU + description + source store + value**. The same SKU can appear from multiple stores. Ranked by value descending, take top 5. (This is a deliberate read of "top dead stock SKUs across the org" — it surfaces the single biggest transferable holdings, which fits a transfer tool. Planner/checker: this is intentional, not a requirements miss.)
- **D-11:** **Top 5 Departments are merged org-wide** — sum value across all stores grouped by department name, ranked descending, top 5. (Departments are categories, not store-specific holdings, so org-wide merge matches "top departments across the org." Deliberate asymmetry vs D-10.)
- **D-12-value:** Value everywhere = **`cost_ex × soh`** (cost_ex is per-unit; matches the `dead-stock-summary` `totalValue` definition exactly — `SUM(cost_ex * soh) FILTER (WHERE cost_ex IS NOT NULL AND soh IS NOT NULL)`).
- **D-13:** **Null `cost_ex` rows are excluded** from value rankings (can't be valued). If any store lacks cost data, surface a small note — reuse the existing `hasCostData` signal from `dead-stock-summary` ("Some items have no cost — upload FRED Stock Valuation to value them").
- **D-14:** **Blank/null department** → bucket into a single **"(No department)"** entry that ranks like any other department. Honest about uncategorised exposure.

### Month-over-Month (SCORE-04)
- **D-12:** MoM compares **rolling 30 days vs the prior 30 days** (NOT calendar month — see Requirements Action below). The headline shows current 30-day total value with a **▲/▼**, plus both the **$ change and % change**. Colour semantics: **green when value DROPS** (less dead stock = good), **red when it RISES**.
- **D-15:** A period's total = **average-of-snapshots method**: within each 30-day window, for each store average that store's snapshots in the window, then sum across stores. (Applies to both the current and prior 30-day windows.)
- **D-16:** **No prior-window data** → show the current period's total value with a muted "No prior period to compare yet — check back as you upload" label instead of an arrow.

### ⚠ Requirements Action (must be done so verification passes)
- **D-17:** User chose rolling-30 (D-12) which conflicts with the **locked** wording in `REQUIREMENTS.md` SCORE-04 and `ROADMAP.md` Phase 19 success criterion #4 ("previous **calendar month**"). The plan MUST include a task to **reword both** from "previous calendar month" to "rolling 30-day vs prior 30-day" so the plan-checker and final verifier don't flag a requirements miss. This is an approved, user-confirmed change — not scope creep.

### Claude's Discretion
- Exact Dashboard container restructure (how the widened scorecard coexists with the narrow CTA column).
- Trend chart type for a time series — a `LineChart` or `AreaChart` (recharts) is appropriate; `DeadStockChart.tsx` is a PieChart so it's a style reference, not a direct reuse. Use hex brand colours (CSS vars don't work in SVG fill) per the existing chart convention.
- Currency/number formatting helper (e.g. `toLocaleString` with AUD) — follow whatever CostReport already uses.
- Whether the two ranked lists are simple `<ul>`s or small card components — follow existing CSS-variable design system.
- New API route shape (likely `GET /api/scorecard`) vs extending `dead-stock-summary` — recommend a **new route** since the data (rankings + monthly trend + rolling MoM) is materially different; planner decides.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Database & Migration
- `apps/worker/src/db/schema.sql` — Canonical DDL. Add `dead_stock_snapshots` table, index, RLS enable/force, `org_isolation` policy, and `GRANT ... TO pharmiq_app`. Mirror the existing `dead_stock` block exactly (lines ~40-50 for table, ~85-87 indexes, ~96-98 RLS, ~112 policy, ~120 grant).
- `apps/worker/src/routes/upload.ts` — Dead-stock branch (`DELETE FROM dead_stock` at line ~180, `INSERT INTO dead_stock` at ~200). Add snapshot write here + a `-- MIGRATION REQUIRED (Phase 19)` comment block (follow the Phase 16 comment at line 13). Migration must be run as `neondb_owner`.

### Backend Aggregation (reference for the new scorecard query/route)
- `apps/worker/src/routes/dead-stock-summary.ts` — **Closest analog.** Same Hono + `withOrgContext` + `FILTER (WHERE ... IS NOT NULL)` + `COALESCE(..., 0)` + `Number()`/`Boolean()` defensive coercion patterns. `totalValue = SUM(cost_ex * soh)` is the canonical value definition (D-12-value). `hasCostData` is the canonical missing-cost signal (D-13).
- `apps/worker/src/db/client.ts` — `withOrgContext` wrapper used by every query.
- `apps/worker/src/index.ts` — Route registration (`app.route('/api', summaryRoute)` at line 35); register the new scorecard route the same way.

### Frontend
- `apps/web/src/pages/Dashboard.tsx` — Target page. Currently CTA-only (`max-w-xl`); add scorecard in the populated branch below the CTAs (D-07).
- `apps/web/src/components/DeadStockChart.tsx` — recharts **style reference** (brand hex colours, ResponsiveContainer, custom tooltip using CSS vars). It's a PieChart; the trend needs a Line/Area chart.
- `apps/web/src/components/CostReport.tsx` — Existing dead-stock $ presentation on MatchPage; reference for currency formatting and list/table density.
- `apps/web/src/hooks/useDeadStockSummary.ts` — Hook pattern (useFetch + loading/error/refetch + camelCase typed response). Model the new `useScorecard` hook on this.
- `apps/web/src/hooks/useFetch.ts` — Auth'd fetch wrapper used by all hooks.

### Requirements & Roadmap
- `.planning/REQUIREMENTS.md` — SCORE-01..04 acceptance criteria (lines 26-31). **SCORE-04 must be reworded** (D-17). Note line 47 "New NEON snapshot/history table" exclusion is **superseded** by D-01.
- `.planning/ROADMAP.md` Phase 19 — Success criteria (4 items). **Criterion #4 must be reworded** (D-17). Note: Phase 19 `Depends on: Phase 16` (department column) — Phase 16 shows In-progress in ROADMAP; confirm it is delivered before relying on `department` for SCORE-02.

### Prior Phase Context
- `.planning/phases/16-department-ranged-column-parsing/16-CONTEXT.md` — `department` column origin (nullable TEXT, blank when absent — drives D-14).
- `.planning/phases/18-ethical-exchange-export/18-CONTEXT.md` — Recent MatchPage/CostReport/plan_tier patterns and PDF/brand conventions.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `dead-stock-summary.ts` query — Directly reusable SQL idioms for the scorecard's value math: `SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL)` and `COUNT(d.cost_ex) FILTER (...) > 0` for `hasCostData`.
- `withOrgContext` — RLS-scoped query wrapper; every new query uses it. RLS auto-scopes to the JWT org, so the new `dead_stock_snapshots` table needs its own `org_isolation` policy or queries will return nothing.
- recharts is already a dependency (`DeadStockChart`, `PostMatchChart`) — no new chart lib needed for the trend.
- `useFetch` + `useDeadStockSummary` — template for the new scorecard hook.

### Established Patterns
- `-- MIGRATION REQUIRED (Phase N)` comment in `upload.ts` (Phase 16 at line 13) — follow exactly for the snapshot table DDL.
- Defensive numeric coercion (`Number(r.total_value)`) — the NEON HTTP driver may serialize numerics/booleans as strings.
- CSS-variable design system (`--color-teal`, `--color-text-secondary`, `--color-surface`, `--color-border-light`) for the panel; **hex literals** for SVG `fill` in charts.

### Integration Points
- Snapshot write hooks into the existing per-store loop in `upload.ts` — it must compute totals from the parsed `rows` (same `cost_ex`/`soh`/null rules as the insert, computed in-memory) and write the snapshot INSERT AFTER the successful `dead_stock` INSERT (D-02 "immediately after the new insert" option — issued last so a failed upload records no false history), so history accrues from this phase forward.
- New `GET /api/scorecard` route registered in `index.ts` alongside `summaryRoute`; consumed by a new `useScorecard` hook rendered in `Dashboard.tsx`.

</code_context>

<specifics>
## Specific Ideas

- MoM colour semantics are inverted from typical finance dashboards: **down = green** (less dead stock is good), **up = red**.
- Top-5 SKU rows show the **source store** so the user knows where the exposure sits (transfer-tool framing).
- "(No department)" is a real, rankable bucket — not hidden.
- Trend chart x-axis = calendar months; MoM headline = rolling 30/prior-30. These two intentionally use different windows (chart = readable long-term story; headline = responsive recent change).
- Snapshot represents the **uploaded position** (computed from incoming rows), so a snapshot taken right after an upload equals what `dead-stock-summary` reports.

</specifics>

<deferred>
## Deferred Ideas

- Per-store trend breakdown / store toggle on the trend chart (Phase 18-style per-store toggle) — the per-store snapshot granularity (D-02) makes this possible later, but it's out of scope for Phase 19.
- Department-level or SKU-level trend over time (not just total value) — future enhancement.
- Backfilling historical snapshots — impossible (no prior data exists); history starts accruing from this phase's deploy.

None beyond the above — discussion stayed within phase scope.

</deferred>

---

*Phase: 19-Dead Stock Scorecard*
*Context gathered: 2026-06-01*
