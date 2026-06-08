---
phase: 19-dead-stock-scorecard
plan: "04"
subsystem: web-frontend
tags: [react, recharts, scorecard, dashboard, dead-stock, mom, area-chart, vitest, human-verify]

# Dependency graph
requires:
  - phase: 19-dead-stock-scorecard
    provides: GET /api/scorecard route returning topSkus, topDepartments, monthlyTrend, mom, hasCostData (Plan 19-03)
provides:
  - useScorecard hook (fetches GET /api/scorecard, ScoreData typing)
  - DeadStockScorecard panel (MoM headline with inverted colours, two Top-5 ranked lists, all-time trend AreaChart, collecting-state messages, amber missing-cost notice)
  - Dashboard populated-state wiring (scorecard below CTAs in a widened max-w-4xl container, no plan-tier gate)
  - DeadStockScorecard.test.tsx mocked render test (MoM direction/colour, no-prior, trend collecting, missing-cost)
affects:
  - Phase 19 goal: the four SCORE outcomes are now user-visible on the Dashboard for all tiers

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Self-contained data component: DeadStockScorecard calls useScorecard() internally; Dashboard just renders <DeadStockScorecard /> (no prop drilling, mirrors the dead-stock-summary pattern)"
    - "Inverted MoM colour semantics — dead stock DOWN = teal #0F766E (good), UP = red #DC2626 (bad); arrow char in aria-hidden span with a separate screen-reader phrase (increased/decreased)"
    - "recharts AreaChart with interval=\"preserveStartEnd\" thins interior x-axis ticks while always keeping first/last, preventing label crowding once the monthly series grows past ~12-18 points"
    - "Collecting-state degradation: monthlyTrend.length < 2 and mom.hasPriorData === false render muted messages instead of a chart/arrow, so thin history never produces a misleading visual"

key-files:
  created:
    - apps/web/src/hooks/useScorecard.ts
    - apps/web/src/components/DeadStockScorecard.tsx
    - apps/web/src/components/DeadStockScorecard.test.tsx
  modified:
    - apps/web/src/pages/Dashboard.tsx

key-decisions:
  - "No plan-tier gate (D-08): the scorecard is visible to every tier including free. grep confirms no plan_tier/planTier/isPro reference in the component."
  - "Inverted MoM colours (D-12): down=teal/good, up=red/bad — opposite of typical finance dashboards because a falling dead-stock value is the desired outcome."
  - "hasCostData notice reuses the Plan 03 signal (D-13): when any store lacks cost data an amber notice tells the user to upload a FRED Stock Valuation report, rather than silently undervaluing."
  - "LOW review item #6 (snapshot_date freshness label) remains DEFERRED — the /api/scorecard contract exposes no real snapshot timestamp; revisit if such a field is added."

requirements-completed: [SCORE-01, SCORE-02, SCORE-03, SCORE-04]

# Metrics
duration: ~40 min build + human verification
completed: 2026-06-08
---

# Phase 19 Plan 04: Dead Stock Scorecard UI on Dashboard — Summary

**Built the `useScorecard` hook and the `DeadStockScorecard` panel and wired it into the Dashboard populated state below the CTAs (widened `max-w-4xl` container, no tier gate). The panel renders the rolling-30 MoM headline with inverted colours (down=teal good / up=red bad, muted "No prior period to compare yet" when there is no prior window), Top 5 Dead Stock Holdings and Top 5 Departments by Value side by side, and an all-time monthly trend AreaChart (`interval="preserveStartEnd"`) that degrades to "Trend builds as you upload over time." with <2 points, plus an amber missing-cost notice driven by `hasCostData`. A mocked render test guards the MoM direction/colour, no-prior, trend-collecting, and missing-cost states. The blocking human-verify checkpoint was approved by the user on 2026-06-08.**

## Performance

- **Tasks:** 4 (3 auto, 1 blocking human-verify)
- **Files created:** 3; **modified:** 1
- **Completed:** 2026-06-08

## Accomplishments

- `useScorecard.ts` mirrors `useDeadStockSummary.ts`: `useFetch()` → `GET /api/scorecard`, throws `Failed to load scorecard` on `!res.ok`, exports `ScoreData` and returns `{ scorecard, loading, error, refetch }`.
- `DeadStockScorecard.tsx` (`export function DeadStockScorecard()`) is self-contained — it calls `useScorecard()` internally; Dashboard only renders `<DeadStockScorecard />`. Implements, per 19-UI-SPEC:
  - MoM headline "Dead Stock Value (Rolling 30 Days)" with `formatAUD(mom.currentTotal)`, inverted ▼ teal `#0F766E` / ▲ red `#DC2626` delta, muted no-prior label, arrow in an `aria-hidden` span.
  - Two `grid-cols-2` ranked lists (Top 5 Holdings: SKU + description + store + value; Top 5 Departments incl. "(No department)").
  - Trend AreaChart (`#0F766E` stroke/fill, `isAnimationActive={false}`, `interval="preserveStartEnd"`) or the collecting message when `<2` points.
  - Amber `hasCostData === false` notice; loading (`aria-busy`) and error states.
- `Dashboard.tsx`: CTA block wrapped in `max-w-xl`, scorecard added below in `max-w-4xl`, outer container neutralised so empty/loading states keep their original narrow width. No plan-tier gate (D-08).
- `DeadStockScorecard.test.tsx`: a React test harness exists in `apps/web` (vitest + @testing-library/react + jsdom), so the full mocked test was written (mocks `useScorecard`) covering no-prior, delta-down teal ▼, delta-up red ▲, trend-collecting, and missing-cost.

## Task Commits

1. **Tasks 1-3 (hook + component + Dashboard wiring + test)** — `513de6c` (feat 19-04), merged to main via `84c04e0` (`merge(19): wave 3`).
2. **Task 4 (human-verify checkpoint)** — approved by the user on 2026-06-08 (no code commit; gate only).

**Plan metadata:** this SUMMARY commit (docs).

## Files Created/Modified

- `apps/web/src/hooks/useScorecard.ts` — new hook, `ScoreData` typing, fetches `/api/scorecard`.
- `apps/web/src/components/DeadStockScorecard.tsx` — new panel (MoM headline, two ranked lists, trend AreaChart, collecting + missing-cost states).
- `apps/web/src/components/DeadStockScorecard.test.tsx` — new mocked render test.
- `apps/web/src/pages/Dashboard.tsx` — render scorecard in populated branch below CTAs in widened container; container width restructure; no tier gate.

## Decisions Made

- **No tier gate (D-08):** scorecard free to all tiers; grep confirms `plan_tier|planTier|isPro` count is 0 in the component.
- **Inverted MoM colours (D-12):** down=teal good, up=red bad.
- **`hasCostData` reuse (D-13):** amber missing-cost notice instead of silent undervaluation.
- **Freshness label deferred (LOW #6):** no real snapshot_date in the contract; revisit if added.

## Deviations from Plan

None — all three auto-tasks executed as written; the human-verify checkpoint was approved.

## Post-Approval Wrap-Up (folded in at user request)

After approval, two pre-existing (pre-Phase-19) test defects surfaced while running the full regression suite and were fixed so the regression gate is clean:

- **`apps/worker/src/__tests__/webhook.test.ts:11`** — `mockSql.transaction = mockTransaction` failed tsc (`Property 'transaction' does not exist on type 'Mock'`). Fixed with `Object.assign(vi.fn().mockResolvedValue([]), { transaction: mockTransaction })`, preserving the Mock type. Commit `f3816b3`.
- **`apps/web/src/__tests__/UpgradeModal.test.tsx`** — the `defaultMatchRunReturn` mock omitted `unmatched` (added by the Phase 17 EE feature), crashing `MatchPage`'s `useMemo` on `undefined.filter`. Fixed by adding `unmatched: []` to the mock. Commit `f3816b3`.

Separately, a UI-navigation gap the user noticed during verification (no sidebar element to reach the Dashboard route `/`) was handled as quick task **260608-t8q** (commits `6072fe4` code, `d1155ce` docs): a Dashboard `NavItem` + clickable logo in `AppShell.tsx`.

## User Setup Required

None.

## Verification

- `npx tsc --noEmit` (apps/web) — passes, 0 errors.
- `npx tsc --noEmit` (apps/worker) — passes, 0 errors (the previously-documented `webhook.test.ts:11` error is now fixed).
- `npx vitest run` (apps/web) — **3 files / 14 tests green** (incl. DeadStockScorecard + the repaired UpgradeModal).
- `npx vitest run` (apps/worker) — **10 files / 158 tests green** (incl. the repaired webhook test).
- Component acceptance greps all pass: `preserveStartEnd`=1, `#0F766E`>=1, `#DC2626`>=1, `AreaChart`>=1, tier-gate=0, Dashboard `<DeadStockScorecard`=1, `max-w-4xl`=1.
- **Human-verify checkpoint (Task 4): APPROVED by user on 2026-06-08.**

## Self-Check: PASSED

| Check | Result |
|-------|--------|
| `useScorecard.ts` exports ScoreData + hook, fetches /api/scorecard | PASS |
| `DeadStockScorecard.tsx` exists with MoM headline, two ranked lists, AreaChart | PASS |
| Inverted MoM colours (#0F766E down / #DC2626 up); preserveStartEnd | PASS |
| No plan-tier gate in component (D-08) | PASS |
| Dashboard renders `<DeadStockScorecard />` below CTAs in max-w-4xl | PASS |
| `DeadStockScorecard.test.tsx` exists and passes | PASS |
| Human-verify checkpoint approved | PASS |
| apps/web tsc + full suite green (14/14) | PASS |
| apps/worker tsc + full suite green (158/158) | PASS |

---
*Phase: 19-dead-stock-scorecard*
*Completed: 2026-06-08*
