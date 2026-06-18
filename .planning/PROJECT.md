# PharmIQ Stock Transfer

## What This Is

A dead-stock matching tool for Australian pharmacy groups. Pharmacy managers upload ROU (Rate of Usage) and dead-stock reports exported from FRED Office for each store. The system identifies which stores hold dead stock that other stores in the network can sell, recommends transfers capped at a user-defined months-cover limit to prevent receiving stores from becoming overstocked, and shows managers their dead stock dollar exposure with benchmark indicators and recoverable value estimates. Part of the PharmIQ platform ("Smart Ops. Better Margins.").

## Core Value

A pharmacy manager uploads all store reports and instantly sees exactly which stores should exchange dead stock — with a months-cover cap so receiving stores never become overstocked.

## Current State: v1.2 SHIPPED ✅

**Shipped:** 2026-06-17
**Stack:** Cloudflare Workers (Node/TypeScript) + Pages (React/Vite) + NEON Postgres + Clerk auth + Stripe billing
**Test coverage:** 166 Worker tests + 24 web Vitest tests passing; all 4 phases verified (VERIFICATION + VALIDATION), milestone audit passed (15/15 requirements)

**New in v1.2:**
- Department + Ranged columns parsed from FRED export and surfaced in the 11-column match results table
- Four-way result filters (ranged toggle, department multi-select, source/destination store, min transfer value) + responsive/tablet layout with sticky SKU/Description columns
- Ethical Exchange export (Pro): unmatched dead stock auto-flagged → reviewable candidate list → landscape PDF grouped by store with SKU + configurable discount/suggested-price columns; Free-tier teaser with upgrade CTA
- Dead Stock Scorecard (Dashboard): top-5 SKUs, top-5 departments, all-time monthly trend (from a new `dead_stock_snapshots` history table bucketed by reporting period), and rolling-30-day MoM comparison

## Current Milestone: v1.3 FRED API Integration

**Goal:** Let Pro/Enterprise pharmacies connect their FRED Office account and pull stock, cost, department, and derived ROU data directly via the FRED API — eliminating manual CSV/XLSX export — while feeding the existing matching engine unchanged.

**Target features:**
- FRED account connection — per-org encrypted `FredApiKey` storage, store selection, connection test/status
- Item + stock pull (`/items-async` / `hqid-async`) → stock, cost, department, price mapped onto the existing `dead_stock` schema
- ROU derivation from `/sales-async` over a configurable window (default 12 months): `ROU = Σ saleQty / months`, fed into `rou_data`
- Async job handling — FRED's initiate→poll (202/200) pattern adapted to Cloudflare Workers (no held-open requests)
- On-demand "Sync from FRED" UI that lands data exactly like an upload, with progress/status feedback
- Tier gating — Pro + Enterprise only; Free tier keeps manual upload

**Scope decisions:**
- **Augments, does not replace** manual upload — Free tier and fallback preserved. Reverses the prior "manual export only" stance *for paid tiers only*.
- **On-demand pull only** in v1.3 — scheduled/background sync deferred to avoid cron + job-persistence scope creep.
- Builds against the FRED QAT environment (`api-qat.fred.com.au`); auth via `FredApiKey` header.
- Phase numbering continues from v1.2 — v1.3 starts at **Phase 20**.

<details>
<summary>Previous State: v1.1 SHIPPED ✅ (2026-05-13)</summary>

**Stack:** Cloudflare Workers + Pages + NEON + Clerk + Stripe
**What's live:**
- Multi-store FRED CSV/XLSX upload (ROU + dead stock) with SheetJS parsing and NEON persistence
- Dead stock matching algorithm with months-cover cap, sell-through filter, ranged-first sort
- Virtualized results table with PDF export (@react-pdf/renderer)
- Dead stock charts: pie chart per store (pre-match) + projected change bar chart + Net Units Recovered KPI (post-match)
- Cost Report panel: per-store dead stock $ cards, SOH $ input, dead stock % with amber/red benchmarks, recoverable value KPI
- 3-tier billing: Free (1 match/mo, 3 stores), Pro ($10/mo AUD, 10 matches/mo, 10 stores), Enterprise ($100/mo AUD, unlimited)
- Stripe Checkout + in-place upgrade + Customer Portal + synchronous checkout confirmation + webhook idempotency
- PharmIQ brand (teal #0F766E / amber #D97706 / navy #0F172A, Space Grotesk + Inter) with dark mode

</details>

## Requirements

### Validated — v1.0

- ✓ AUTH-01..03: Clerk auth + org-scoped data isolation — v1.0
- ✓ UPLOAD-01..06: FRED ROU + dead stock upload (CSV/XLSX), NEON persistence, store card grid — v1.0
- ✓ MATCH-01..07: Matching algorithm with months-cover cap, sell-through filter, ranged sort, is_ranged parsing, NaN handling — v1.0
- ✓ RESULTS-01..02: Virtualized results table + PDF export — v1.0
- ✓ BILLING-01..04: Free tier (1 match/mo), Stripe paid plan, atomic usage counter — v1.0
- ✓ BRAND-01..02: PharmIQ brand guide, dark mode — v1.0
- ✓ AUDIT-01..02: Django algorithm audit + TypeScript port with full unit test coverage — v1.0

### Validated — v1.1

- ✓ VIZ-01..03: Dead stock pie chart, post-match grouped bar chart, Net Units Recovered KPI — v1.1
- ✓ COST-01..05: Cost Ex column parsing, per-store dollar values, SOH % report with benchmarks, recoverable value KPI — v1.1
- ✓ BILLING-05..12: 3-tier billing (Free/Pro/Enterprise), server-side enforcement, Stripe multi-price checkout, synchronous confirmation, webhook idempotency, BillingPage — v1.1

### Validated — v1.2

- ✓ TABLE-01..02: Department + Ranged columns parsed from FRED export, shown in match results — v1.2
- ✓ TABLE-03: Responsive/tablet match table with sticky SKU/Description columns — v1.2
- ✓ TABLE-04..07: Ranged toggle, department multi-select, store filter, min transfer value filter — v1.2
- ✓ EE-01..04: Unmatched auto-flagged, reviewable candidates, pre-filled PDF listing, Free-tier teaser (Pro-gated) — v1.2
- ✓ EE-05..09 (beyond original scope): SKU column, configurable discount/suggested-price, landscape A4, group-by-store, per-store sub-headings — v1.2
- ✓ SCORE-01..02: Top-5 dead stock SKUs + top-5 departments by value — v1.2
- ✓ SCORE-03: All-time monthly trend from `dead_stock_snapshots` history (bucketed by reporting period) — v1.2
- ✓ SCORE-04: Rolling 30-day vs prior 30-day MoM comparison — v1.2

### Active (v1.3 — FRED API Integration)

- (requirements being defined — see REQUIREMENTS.md once scoped)
- Themes: FRED account connection, item/stock pull, ROU derivation from sales, async job handling, on-demand sync UI, Pro/Enterprise gating

### Deferred (post v1.2)

- [ ] Role-based access within org (owner vs staff) — AUTH scope
- [ ] CSV/XLSX export of match results — RESULTS scope
- [ ] Usage / audit history (upload log, match run log) — AUDIT scope
- [ ] Multi-store comparison view (SKU across all stores) — RESULTS scope
- [ ] Custom sell-through threshold (instead of hard-coded 12 months) — MATCH scope

### Out of Scope

- Django/Python backend — replaced entirely by Cloudflare Workers (Node/TypeScript)
- SQLite — replaced by NEON Postgres
- ~~Direct FRED Office API integration — manual CSV/XLSX export remains the upload mechanism~~ — **revisited in v1.3**: direct FRED API pull added for Pro/Enterprise as an *additional* source; manual export retained for Free tier and as fallback
- Scheduled/automatic background FRED sync — v1.3 ships on-demand pull only (deferred)
- Real-time collaboration / simultaneous multi-user editing — not needed
- Mobile native app — web responsive is sufficient
- Demand forecasting or predictive analytics
- Custom RBAC / permission systems in v1

## Context

**FRED Office reports** are the data source — standard pharmacy POS system used widely in Australian pharmacies. Export format is CSV or XLSX with flexible column naming (header aliasing implemented in parser.ts).

**Brand identity**: PharmIQ brand guide at `brand-identity-pharma-apps/brand-identity/brand-guidelines.md`. Primary teal `#0F766E`, accent amber `#D97706`, dark base navy `#0F172A`. Font: Space Grotesk / Inter. Aligned with companion use-by dates app.

**Related product**: A companion app (use-by dates tracker) already deployed on Cloudflare Pages + Workers + NEON + Clerk. Stock transfer tool shares the same design system and auth provider.

**Known issues / tech debt:**
- v1.2 carries 3 pre-accepted Phase-19 backlog items (IN-01 `new Date()` called 3x; IN-03 misleading eslint-disable comment; WR-02 non-atomic dead_stock replace + snapshot UPSERT — self-heals on re-upload). All Info/Warning; none block a flow.
- EE-03 nuance: FRED export carries no pack-size data, so "units per pack" is a manual PDF fill-in field (not pre-filled); suggested-price is pre-filled instead.
- v1.1 legacy: Phase 11/15 VERIFICATION.md still absent (UAT + SUMMARY provide evidence); v1.1 VALIDATION.md files in `status: draft`. (v1.2 phases 16–19 all have passing VERIFICATION.md + VALIDATION.md as of 2026-06-17.)
- Manual ops: NEON DDL migrations are run by hand as `neondb_owner` (no automated migration runner) — migration 003 applied 2026-06-15.

## Constraints

- **Stack**: Cloudflare Workers (Node) + Pages (React) + NEON Postgres + Clerk — must match companion app stack
- **Auth**: Clerk — already integrated in companion app, users will be the same
- **Data**: NEON Postgres — replaces SQLite; must support multi-tenant (per-org) data scoping
- **Deployment**: Cloudflare Pages/Workers — no traditional server, no Python
- **Business model**: 3 tiers — Free (1 match/mo, 3 stores), Pro ($10/mo AUD, 10 matches/mo, 10 stores), Enterprise ($100/mo AUD, unlimited); enforced in backend via atomic counters and store-count gating
- **Market**: Australian pharmacies — FRED Office export formats are the integration surface

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Rebuild on Cloudflare/NEON/Clerk instead of migrating Django | Same stack as companion app; Django has no auth, SQLite can't scale, no deployment config | ✓ v1.0 complete |
| Net months-cover allocation (subtract existing SOH) | Prevents receiving store overstocking; aligns with how buyers think | ✓ Phase 04 |
| Separate product (not embedded in companion app) | Freemium lead-gen; distinct brand page; cross-markets both products | ✓ Deployed |
| 3-tier pricing: Free / Pro $10 / Enterprise $100 AUD | Replaces binary free/paid — Pro adds 10 matches+10 stores, Enterprise is unlimited | ✓ Phase 15 (UAT ✓) |
| In-place subscription update for tier upgrades | Stripe subscription update avoids double-billing; synchronous confirmation avoids webhook race (BILLING-08/09) | ✓ Phase 15 |
| Preserve FRED export format support | Users already know how to export; no workflow change needed | ✓ v1.0 |
| `hasCostData` as explicit COST-04 signal (not `totalValue === 0`) | Store can have `totalValue === 0` with zero-cost items; `hasCostData` is unambiguous | ✓ Phase 12 |
| Synchronous checkout confirmation (`GET /billing/checkout-session/:sessionId`) | Webhook arrives 1–5s after redirect; synchronous fetch prevents race condition on upgrade | ✓ Phase 15 |
| New `dead_stock_snapshots` history table (supersedes "no new table") | upload.ts delete-and-replaces `dead_stock` per upload, leaving no history to derive a trend from (D-01) | ✓ Phase 19 |
| Snapshots keyed by `reporting_period` (not upload time), latest-upload-wins UPSERT | Backfilled historical uploads must bucket into the correct month for the trend + MoM windows (F1) | ✓ Phase 19 |
| Explicit `toBool` parser everywhere (never `Boolean()`) | NEON HTTP driver serializes SQL `false` as the string `"false"`, which `Boolean()` reads as truthy | ✓ Phase 19 + W1 fix |
| Ethical Exchange gated on `usage.plan_tier` (Pro/Enterprise) | Pro-only feature with Free-tier teaser as upsell surface | ✓ Phase 18 |
| Stale-while-revalidate for the upload pie chart | Unmounting recharts on every refetch remeasured at width 0 and rendered a degenerate pie (flicker) | ✓ 2026-06-16 fix |

---
*Last updated: 2026-06-18 — v1.3 FRED API Integration milestone started. Requirements being scoped.*

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd:transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state
