# Phase 19: Dead Stock Scorecard - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-01
**Phase:** 19-Dead Stock Scorecard
**Areas discussed:** Trend data source (history), Scorecard placement, Ranking & value rules, Month-over-month display

---

## Trend Data Source (History)

Surfaced a blocking discovery first: `upload.ts` does `DELETE FROM dead_stock` per store before insert, so no history exists to derive SCORE-03/04 from — contradicting the roadmap's "no new table" assumption.

| Option | Description | Selected |
|--------|-------------|----------|
| Snapshot table | Add `dead_stock_snapshots`; write a summary row per upload before the delete | ✓ |
| Stop deleting dead_stock | Keep all snapshots in dead_stock; make match.ts use latest per store | |
| Scope down to 'from now' | Accept history accrues only once recording begins | |

**User's choice:** Snapshot table

### Follow-ups
| Question | Options | Selected |
|----------|---------|----------|
| Granularity | Per store per upload ✓ / Org-level per upload | Per store, per upload |
| Trend axis | By calendar month ✓ / By upload event / By day | By calendar month |
| Empty state | Show current + 'collecting' note ✓ / Hide trend until data | Show current + collecting note |

**Notes:** Snapshot row = (org_id, store_id, snapshot_date, total_value, total_units). Computed from incoming rows so it matches dead-stock-summary right after upload. REQUIREMENTS "no new table" line is superseded.

---

## Scorecard Placement

| Option | Description | Selected |
|--------|-------------|----------|
| Home Dashboard | Render on Dashboard.tsx populated state | ✓ |
| MatchPage near CostReport | Place alongside existing CostReport | |
| New /scorecard route | Dedicated page + nav item | |

**User's choice:** Home Dashboard

### Follow-ups
| Question | Options | Selected |
|----------|---------|----------|
| Layout | MoM headline + 2 lists + trend ✓ / Trend-first / Compact stat cards | MoM headline + 2 lists + trend |
| Coexist with CTAs | Below CTAs, widen page ✓ / Replace populated copy | Below CTAs, widen page, show only when data exists |

---

## Ranking & Value Rules

| Question | Options | Selected |
|----------|---------|----------|
| SKU merge | Merge org-wide / Keep per store ✓ | Keep per store (show source store) |
| No cost data | Exclude from value + note ✓ / Treat as $0 | Exclude, show missing-cost note |
| Blank department | Group as '(No department)' ✓ / Exclude blanks | Group as '(No department)' |

**Notes:** Top-5 SKUs ranked per store-holding; Top-5 Departments merged org-wide (deliberate asymmetry). Value = cost_ex × soh.

---

## Month-over-Month Display

| Question | Options | Selected |
|----------|---------|----------|
| Month total method | Latest snapshot per store in month / Average of snapshots in month ✓ | Average of snapshots |
| MoM compare | Current vs previous calendar month / Rolling 30 vs prior 30 ✓ | Rolling 30 vs prior 30 |
| No prior data | Neutral 'no comparison yet' ✓ / Show as +100% | Neutral 'no comparison yet' |

**Reconciliation (conflict with locked SCORE-04):**
| Option | Description | Selected |
|--------|-------------|----------|
| Keep rolling 30, update requirement | Reword SCORE-04 + ROADMAP criterion #4 to rolling-30 | ✓ |
| Switch MoM back to calendar month | Honour locked wording | |

**User's choice:** Keep rolling 30, update requirement (D-17 action). ▲/▼ with $ and %, green on decrease. Trend chart stays monthly; MoM headline uses rolling windows.

---

## Claude's Discretion

- Dashboard container restructure (widened scorecard vs narrow CTA column).
- Trend chart type (Line vs Area, recharts).
- Currency formatting helper (follow CostReport).
- Ranked lists as `<ul>` vs cards.
- New `GET /api/scorecard` route vs extending dead-stock-summary (recommend new route).

## Deferred Ideas

- Per-store trend breakdown / store toggle on trend chart (granularity supports it later).
- Department/SKU-level trend over time.
- Historical backfill — impossible; history accrues from deploy.
