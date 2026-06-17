---
phase: 18
slug: ethical-exchange-export
status: validated
nyquist_compliant: false
wave_0_complete: true
created: 2026-06-17
verification_of_record: 18-UAT.md + matcher.test.ts + new EE tests
---

# Phase 18 — Validation Strategy (retroactive)

> Reconstructed by /gsd-validate-phase on 2026-06-17 during v1.2 milestone audit. Phase shipped 2026-06-01 without a VALIDATION.md. Hybrid scope: high-value EE logic automated; PDF visuals manual-only.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 4.x — worker (node) + web (jsdom + @testing-library/react) |
| **Config file** | `apps/worker/vitest.config.ts`, `apps/web/vitest.config.ts` |
| **Quick run command** | `cd apps/web && npx vitest run src/components/EthicalExchangePDF.test.tsx` |
| **Full suite command** | `cd apps/web && npx vitest run` (+ `cd apps/worker && npx vitest run`) |
| **Estimated runtime** | ~5s web · ~6s worker |

---

## Per-Task Verification Map

| Requirement | Behavior | Test Type | Automated Command | File | Status |
|-------------|----------|-----------|-------------------|------|--------|
| EE-01 | Unmatched dead-stock detection (no qualifying destination) | unit | `cd apps/worker && npx vitest run` | `apps/worker/src/__tests__/matcher.test.ts` (`describe("unmatched capture")`, 6 tests) | ✅ green |
| EE-04 | Free-tier sees teaser; Pro/Enterprise see candidate table + Export PDF | integration | `cd apps/web && npx vitest run src/pages/MatchPage.ee-gate.test.tsx` | `apps/web/src/pages/MatchPage.ee-gate.test.tsx` (2 tests) | ✅ green |
| EE-02 | Candidate table presence + per-item rows (selection) | integration | (same as EE-04 — candidate table + SKU rows asserted in Pro case) | `MatchPage.ee-gate.test.tsx` | ✅ green (presence) / manual (checkbox toggling) |
| EE-03, EE-05..09 | Suggested Price = cost × (1 − discount/100); header "Suggested Price (X% off)" reflects basis | unit (component tree) | `cd apps/web && npx vitest run src/components/EthicalExchangePDF.test.tsx` | `apps/web/src/components/EthicalExchangePDF.test.tsx` (3 tests: 20%, 10%, 15% non-round) | ✅ green |
| EE-03, EE-05..09 | PDF visual layout: landscape A4, group-by-store sub-headings, column order, blank fill-in cells | manual | — | — | manual-only |

*Status: ✅ green · manual-only*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| PDF visual layout — landscape orientation, per-store grouping with teal sub-heading bands, 10-column order, muted `____` pharmacist fill-in cells | EE-03, EE-05..09 | `@react-pdf/renderer` emits a FlateDecode-compressed stream; laid-out visual output is not assertable in jsdom. The price/discount *logic* is automated (above); only pixel/layout fidelity is manual. | Run a match as Pro, pick a discount, Export PDF; confirm landscape, store grouping, SKU + Suggested Price columns, and underscore fill-in cells. See 18-UAT.md. |
| Candidate checkbox toggling + Select all/Deselect all + Export-PDF disabled at 0 selected | EE-02 | Presence/gating is automated; interactive Set-based selection state (`sku::sourceStore` keys) toggling is manual to avoid brittle fireEvent chains on the large page. | Deselect items, confirm count heading updates and Export disables at 0. See 18-UAT.md. |
| Free-tier Upgrade CTA posts to `/api/billing/create-checkout` and redirects to Stripe | EE-04 | External Stripe checkout redirect — live integration, not unit-testable. | As a free user, click "Upgrade to Pro"; confirm Stripe checkout opens. |

**Verification of record:** `18-UAT.md` + `matcher.test.ts` (EE-01) + the two new EE test files (EE-03/04/05..09). Cross-phase wiring independently confirmed by the v1.2 integration checker (gating on `usage.plan_tier`, unmatched from the same match run).

---

## Validation Audit 2026-06-17

| Metric | Count |
|--------|-------|
| Requirements in phase | EE-01..09 (9) |
| Already covered (pre-audit) | 1 (EE-01, matcher.test.ts) |
| Gaps automated this audit | EE-03, EE-04, EE-05..09 (price/discount calc + free-tier gate) — 5 new tests |
| Manual-only (UAT-anchored) | PDF visual layout, checkbox toggling, Stripe redirect |
| Escalated (infeasible) | 0 |

---

## Validation Sign-Off

- [x] Every requirement classified (automated or manual-only with reason)
- [x] EE core logic (detection, gating, price calc) has automated regression coverage
- [x] Manual-only items anchored to UAT + reasoned (PDF visual / external integration)
- [ ] `nyquist_compliant: true` — NOT set: PDF visual layout and Stripe redirect remain manual-only by necessity. Core logic is automated.

**Approval:** validated 2026-06-17 (hybrid: core logic automated, visuals UAT-anchored)
