# PharmIQ Stock Transfer — Milestones

## v1.2 Insights & Listings (Shipped: 2026-06-17)

**Phases completed:** 4 phases, 16 plans, 31 tasks

**Key accomplishments:**

- Department and ranged status added to the full backend stack: parser HEADER_ALIASES + DeadStockRow, schema.sql DDL, upload UNNEST INSERT, matcher.ts type widening, and match.ts SELECT — all 138 Worker tests passing
- MatchResult type mirror updated with isRanged and department, MatchPage.tsx expanded to 11-column table rendering Department and Ranged per result row using Unicode check/dash glyphs
- Dead stock items with zero valid transfer destinations captured as UnmatchedItem[] through matcher.ts, match.ts route, and useMatchRun hook — ready for Ethical Exchange UI in Plan 02
- EthicalExchangePDF portrait A4 component and MatchPage EE section with checkbox candidate table, auto-selection, PDF export, and free-tier teaser panel with ethicalexchange.com.au upgrade CTA
- EE PDF switched to landscape A4, grouped by source store with teal sub-headings, gained SKU and configurable suggested-listing-price columns, plus a discount selector (5/10/15/20/25%, default 20%) in the MatchPage EE section.
- Added the `dead_stock_snapshots` history table (table + 3 indexes + ENABLE/FORCE RLS + idempotent org_isolation policy + extended GRANT) to schema.sql, mirrored it into a re-runnable MIGRATION REQUIRED (Phase 19) comment in upload.ts, and applied it live to NEON as neondb_owner with RLS verified.
- Built the `GET /api/scorecard` Worker route — 5 sequential `withOrgContext` aggregation queries (top-5 SKU holdings, top-5 departments merged org-wide, monthly trend, rolling-30 MoM, hasCostData) returning a single camelCase payload with `Number()` numeric coercion and an explicit `toBool` boolean parser (never `Boolean()`), registered it in `index.ts`, and covered SCORE-01..04 plus the string-'false' boolean trap and null-cost exclusion in `scorecard.test.ts`.
- Built the `useScorecard` hook and the `DeadStockScorecard` panel and wired it into the Dashboard populated state below the CTAs (widened `max-w-4xl` container, no tier gate). The panel renders the rolling-30 MoM headline with inverted colours (down=teal good / up=red bad, muted "No prior period to compare yet" when there is no prior window), Top 5 Dead Stock Holdings and Top 5 Departments by Value side by side, and an all-time monthly trend AreaChart (`interval="preserveStartEnd"`) that degrades to "Trend builds as you upload over time." with <2 points, plus an amber missing-cost notice driven by `hasCostData`. A mocked render test guards the MoM direction/colour, no-prior, trend-collecting, and missing-cost states. The blocking human-verify checkpoint was approved by the user on 2026-06-08.
- REQUIREMENTS.md SCORE-04 and ROADMAP.md Phase 19 criterion 4 reworded from "previous calendar month" to rolling 30-day vs prior 30-day (D-12); snapshot-table contradiction reconciled with D-01
- Q3 trend re-bucketed by canonical reporting_period column and Q4 MoM rewritten to window by latest/prior reporting_period (not upload time), with captured-SQL boundary tests proving the F1 defect is closed

**Milestone audit:** PASSED — 15/15 requirements satisfied, 4/4 phases verified, integration clean (`milestones/v1.2-MILESTONE-AUDIT.md`). All phases 16–19 have passing VERIFICATION.md + VALIDATION.md (17/18 backfilled 2026-06-17). W1 `hasCostData` coercion bug fixed.

**Tech debt carried forward:** 3 pre-accepted Phase-19 backlog items (IN-01, IN-03, WR-02 — Info/Warning, non-blocking).

**Pre-close audit note:** 3 items flagged by `audit-open` (19-UAT resolved/0-pending + 2 quick tasks marked "missing") were verified already complete — acknowledged as metadata false-positives, not deferred work.

---

## v1.1 — Reporting & Tiered Billing

**Shipped:** 2026-05-13
**Phases:** 11–15 (5 phases, 8 plans)
**Commits:** 86 | **Files changed:** 93 | **Lines:** +16,811 / −2,123
**Timeline:** 2026-04-15 → 2026-05-13 (28 days)
**UAT:** 9/9 passed (Phase 15)

### Delivered

Gave pharmacy managers visual insight into their dead stock position and unlocked revenue growth with 3 pricing tiers:

1. **NEON v1.1 schema migration** — cost_ex (DOUBLE PRECISION), plan_tier (NOT NULL DEFAULT 'free'), stripe_price_id columns added; existing paid→pro row migration; idempotent DDL
2. **Cost Ex parser + summary endpoint** — dead stock upload accepts optional Cost Ex column with header-level detection; GET /api/dead-stock-summary returns per-store totalUnits/totalValue/hasCostData via FILTER aggregation SQL
3. **Dead stock charts** — Recharts 3.8.1 PieChart (VIZ-01) on UploadPage showing units per store; PostMatchChart grouped bar (VIZ-02) and Net Units Recovered KPI card (VIZ-03) on MatchPage
4. **Cost Report UI** — CostReport panel with per-store dead stock $ cards, SOH $ input, dead stock % progress bar (amber 10–25%, red >25%), recoverable value KPI post-match (COST-03, COST-05)
5. **3-tier billing system** — plans.ts constants (Free/Pro/Enterprise); atomic store-gate + run-limit enforcement in match.ts; multi-price Stripe Checkout + in-place Pro→Enterprise upgrade (BILLING-08); synchronous checkout confirmation eliminating webhook race (BILLING-09); webhook idempotency via stripe_event_id; 3-tier BillingPage (UAT 9/9 ✓)

### Requirements

- 16/16 v1.1 requirements: all complete (VIZ-01..03, COST-01..05, BILLING-05..12)
- 26/26 v1 requirements: all complete (carried from v1.0)

### Archives

- `.planning/milestones/v1.1-ROADMAP.md`
- `.planning/milestones/v1.1-REQUIREMENTS.md`
- `.planning/milestones/v1.1-MILESTONE-AUDIT.md`

### Known Tech Debt at Close

- Phase 11 and Phase 15 VERIFICATION.md files missing — documentation artifacts only; Phase 11 SUMMARY confirms live NEON migration; Phase 15 UAT.md 9/9 provides sufficient evidence
- All 5 v1.1 VALIDATION.md files remain in `status: draft` — Nyquist task-level verification maps not marked during execution; no functional impact

---

## v1.0 — MVP

**Shipped:** 2026-04-13
**Phases:** 1–10 (10 phases, 18 plans)

### Delivered

Full-stack rebuild of the PharmIQ Stock Transfer tool from Django+SQLite prototype onto Cloudflare Workers + NEON Postgres + Clerk production stack:

1. Infrastructure, Clerk auth, NEON schema with RLS, authenticated API skeleton
2. Algorithm audit — Django matching logic documented with full test cases
3. Multi-store FRED CSV/XLSX upload pipeline with SheetJS, NEON bulk insert, store card grid UI
4. TypeScript matching algorithm port with months-cover cap and virtualized results table
5. Freemium billing — atomic Postgres usage counter, Stripe Checkout, webhook handler
6. PharmIQ brand design system (teal/amber/navy), dark mode, PDF export via @react-pdf/renderer
7. is_ranged schema fix — ROU uploads now store ranged status; match results show ranged-first sort
8. Phase 04 formal verification — VERIFICATION.md with evidence for all 8 MATCH/RESULTS requirements
9. Requirements and roadmap documentation sync — all 26 v1 requirements confirmed Complete
10. Schema + DX fixes — schema.sql accuracy, .dev.vars.example completeness, webhook test fixes

### Archives

- `.planning/milestones/v1.0-ROADMAP.md` (if archived)

---

*Last updated: 2026-05-13 after v1.1 milestone*
