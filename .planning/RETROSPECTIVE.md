# PharmIQ Stock Transfer — Retrospective

## Milestone: v1.1 — Reporting & Tiered Billing

**Shipped:** 2026-05-13
**Phases:** 5 | **Plans:** 8

### What Was Built

- Phase 11: Idempotent NEON v1.1 schema migration — cost_ex, plan_tier, stripe_price_id columns; paid→pro row migration
- Phase 12: Cost Ex parser with header-level absence detection + GET /api/dead-stock-summary FILTER aggregation endpoint
- Phase 13: Recharts 3.8.1 dead stock pie chart (VIZ-01) on UploadPage + PostMatchChart grouped bar (VIZ-02) + Net Units Recovered KPI (VIZ-03) on MatchPage
- Phase 14: CostReport panel — per-store $ cards, SOH % progress bar with amber/red benchmarks, recoverable value KPI
- Phase 15: 3-tier billing system — plans.ts constants, match.ts store gate + atomic run counter, billing.ts multi-price checkout + in-place upgrade + portal, webhook idempotency, 3-tier BillingPage (UAT 9/9 ✓)

### What Worked

- **TDD discipline on backend:** Phase 12 and Phase 14 backend work used RED → GREEN cycles, resulting in 109+ tests passing and zero regressions introduced across the entire test run
- **FILTER aggregation SQL:** Single-query `SUM(cost_ex * soh) FILTER (WHERE ...)` approach for the summary endpoint was elegant and performant — no N+1 queries, clean LEFT JOIN preserves stores with no dead stock
- **Synchronous checkout confirmation pattern:** Designing `GET /billing/checkout-session/:sessionId` as a synchronous fetch on the success redirect page completely eliminated the webhook race condition that would have caused upgrade UX issues (BILLING-09) — this was a proactive architectural decision that paid off immediately in UAT
- **Idempotency via stripe_event_id deduplication table:** The `INSERT ON CONFLICT DO NOTHING RETURNING id` pattern was clean and reliable — same pattern could be reused for any webhook event type
- **UAT as VERIFICATION substitute:** Phase 15's UAT.md with 9 human-verified tests covering all billing scenarios provided stronger evidence than many formal VERIFICATION.md files — practical verification over documentation ceremony

### What Was Inefficient

- **Stale checkboxes carried into milestone close:** REQUIREMENTS.md had 10 stale `[ ]` checkboxes (COST-03, COST-05, BILLING-05..12) that were implemented but not marked complete during execution. Required manual fix before archiving. Root cause: requirement checkbox updates weren't included in the "plan complete" checklist for Phases 14 and 15.
- **Missing VERIFICATION.md files for Phases 11 and 15:** Both phases had strong evidence (SUMMARY + live NEON output for Phase 11; UAT.md 9/9 for Phase 15) but lacked the formal VERIFICATION.md artifact. Minor ceremony gap, no functional impact.
- **Nyquist VALIDATION.md files never progressed from draft:** All 5 v1.1 VALIDATION.md files were created but never had per-task verification maps marked green. Adds noise to audit outputs.
- **Windows rollup optional dep issue:** `@rollup/rollup-win32-x64-msvc` missing caused `npm run build` to fail on Windows during Phase 13 — pre-existing npm bug, not caused by plan changes. A Vite config adjustment or `npm install --force` would have resolved it.

### Patterns Established

- **hasCostData as explicit signal** (not `totalValue === 0`): When a boolean flag can be computed from the DB, use it explicitly rather than inferring from derived values. Cleaner COST-04 implementation.
- **Prop-driven components for cost reporting:** CostReport receives all data as props (no internal hook calls) — testable in isolation, no duplicate API requests when mounted alongside other hooks
- **`isFinite(sohValue) && sohValue > 0` guard for user numeric input:** Structurally prevents Infinity% and NaN% before they can reach the render path
- **`upgrade_to` field in 429/403 responses:** Including the target tier in error responses let the frontend upgrade modal show tier-specific copy without client-side inference logic

### Key Lessons

- **Update requirement checkboxes immediately when a plan completes** — don't defer to a separate docs cleanup phase. One checkbox update per plan is trivial; 10 checkboxes at milestone close is friction.
- **Design for webhook race conditions upfront** — async webhooks are inherently unreliable for immediate UX feedback. Synchronous confirmation endpoints are worth the extra route.
- **UAT.md as first-class verification artifact** — for complex user flows (billing, upgrades, portal), a structured UAT with pass/fail per test case is more valuable than code-path verification alone.
- **Recharts on Windows Vite projects** — check for `@rollup/rollup-win32-x64-msvc` optional dep before running the first build after installing recharts on Windows.

### Cost Observations

- Model mix: primarily Claude Sonnet 4.6 (all phases)
- Sessions: ~8–10 across 5 phases over 28 days
- Notable: Schema migration (Phase 11) was the fastest phase (~8 minutes); Phase 15 3-tier billing was the most complex (2 plans, 36 tests, 7 files modified)

---

## Milestone: v1.2 — Insights & Listings

**Shipped:** 2026-06-17
**Phases:** 4 (16–19) | **Plans:** 16 | **Tasks:** 31

### What Was Built

- Phase 16: Department + Ranged columns threaded through the full stack (parser → schema → upload UNNEST → matcher → match SELECT → 11-column MatchPage table)
- Phase 17: Four-way result filters (ranged, department multi-select, store, min transfer value) + responsive table with sticky SKU/Description columns
- Phase 18: Ethical Exchange export — unmatched-stock capture, reviewable candidate list, landscape PDF grouped by store with SKU + configurable discount/suggested-price, Free-tier teaser gated on `plan_tier` (delivered EE-01..09, exceeding the EE-01..04 contract)
- Phase 19: Dead Stock Scorecard — top-5 SKUs/departments, all-time monthly trend from a new `dead_stock_snapshots` history table, rolling-30 MoM, all bucketed by `reporting_period` (not upload time) so backfilled uploads land in the right month

### What Worked

- **Independent integration audit as evidence:** the gsd-integration-checker verified all 15 requirements WIRED against live code, giving the milestone audit a strong second source beyond per-phase docs — it's what made retroactive verification trustworthy rather than circular.
- **Verifier caught real nuances, didn't rubber-stamp:** retroactive VERIFICATION surfaced the EE-02 onChange fix and the EE-03 "units per pack can't be pre-filled (no FRED pack data)" spec-vs-data gap.
- **`reporting_period` bucketing (F1 fix):** windowing the trend/MoM by a canonical period column instead of upload timestamp, with captured-SQL boundary tests, closed a subtle defect where same-day backfills collapsed into one bucket.
- **`toBool` discipline:** the explicit `v === true || v === 'true'` parser (vs `Boolean()`) caught the NEON-string-"false" trap — and the same pattern flagged the W1 bug in dead-stock-summary at audit time.

### What Was Inefficient

- **Phases 17 & 18 shipped without VERIFICATION.md or VALIDATION.md** — both passed UAT but skipped the verification artifacts, leaving 9 requirements "orphaned" at milestone audit. Required retroactive verify + validate at close (this session). Higher-cost version of v1.1's deferred-docs lesson.
- **The v1.1 stale-checkbox lesson recurred** — REQUIREMENTS.md traceability sat entirely at "Pending/TBD" despite full delivery. The v1.1 retro explicitly called this out; it wasn't institutionalized into the per-plan completion step.
- **Manual NEON migrations drift from code** — the CR-02 index lived in schema.sql + migration 003 but not in live NEON until a hand re-run (caught only because Phase 19 verification flagged it). No automated migration runner.
- **Empty SUMMARY one-liners** (plans 19-06/07/09) produced placeholder "One-liner:" noise in the auto-generated MILESTONES entry, needing manual cleanup.

### Patterns Established

- **Stale-while-revalidate for data views:** keep a chart/component mounted across refetches; don't collapse to a loading state and remount a layout-sensitive library (recharts pie flicker fix).
- **Snapshot-on-upsert history:** `INSERT ... ON CONFLICT (org, store, reporting_period) DO UPDATE` gives latest-wins history without a cron — derive trends from upload data.
- **Hybrid Nyquist validation:** automate the logic (price calc, plan-tier gate), record CSS layout + PDF visuals as manual-only anchored to UAT — an honest `nyquist_compliant: false` beats a brittle green.

### Key Lessons

- **Generate VERIFICATION.md + VALIDATION.md at phase close, every phase** — not at milestone close. Backfilling 2 phases retroactively cost a full session; doing it inline is minutes.
- **Add requirement-checkbox + traceability updates to the per-plan completion checklist** — this is the second milestone burned by the same omission.
- **Treat live DB schema as code that can drift** — a migration in the repo is not a migration in NEON; verify the live object exists, don't assume the file ran.

### Cost Observations

- Model mix: closeout session on Claude Opus 4.8 (orchestration) with Sonnet subagents (integration checker, nyquist auditor, 2× verifiers)
- Notable: the milestone *delivery* (phases 16–19) spanned May–June; the milestone *closeout* (audit → validate → verify → tidy → archive) was a single focused session and surfaced more process debt than code debt.

---

## Cross-Milestone Trends

| Metric | v1.0 | v1.1 | v1.2 |
|--------|------|------|------|
| Phases | 10 | 5 | 4 |
| Plans | 18 | 8 | 16 |
| Requirements | 26 | 16 | 15 (+5 beyond scope) |
| Test suite growth | 89 tests | 109+ tests | 166 worker + 24 web |
| UAT | Informal | Formal (9/9 Phase 15) | Formal (17: 11/11, 18, 19) |
| Docs tech debt at close | High (gap closure phases 7–9) | Low (stale checkboxes only) | Medium (2 phases missing VERIFICATION + VALIDATION; backfilled) |

**Trend:** Code quality and test depth keep climbing (190 total tests), but **verification-artifact discipline regressed in v1.2** — phases shipped on UAT alone and skipped formal VERIFICATION/VALIDATION, and the v1.1 stale-traceability lesson recurred. The actionable fix for v1.3 is process, not code: enforce per-phase verification + checkbox updates at plan close so milestone audits start green.
