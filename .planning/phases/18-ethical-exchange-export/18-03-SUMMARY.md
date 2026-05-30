---
phase: 18-ethical-exchange-export
plan: "03"
subsystem: ui
tags: [typescript, react, pdf, ethical-exchange, react-pdf, tailwind, landscape, grouping]

# Dependency graph
requires:
  - phase: 18-02-ethical-exchange-ui
    provides: EthicalExchangePDF component and MatchPage EE section with candidate table + export
provides:
  - EthicalExchangePDF landscape A4 layout grouped by source store
  - SKU column and configurable suggested-listing-price column in EE PDF
  - Discount selector (5/10/15/20/25%, default 20%) in MatchPage EE section
affects:
  - 19-dead-stock-scorecard: follows same MatchPage section pattern

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "react-pdf grouped rendering: groupByStore() returns sorted [store, items][] tuples; each group is a wrap=false View with a teal sub-heading band then item rows"
    - "Column metadata drives both header and cell render: COLUMNS array with {key, header, flex, prefilled}; cellValue()/headerLabel() switch on key"
    - "Button-group selector: inline-flex bordered group, active option bg-[#0F766E] white, aria-pressed for a11y"

key-files:
  created: []
  modified:
    - apps/web/src/components/EthicalExchangePDF.tsx
    - apps/web/src/pages/MatchPage.tsx

key-decisions:
  - "Landscape A4 (orientation='landscape') with re-balanced 10-column flex ratios — reverses 18-02's portrait decision, which is the explicit goal of this plan"
  - "Suggested Price = cost * (1 - discount/100) — a discounted offload price BELOW cost, matching the UAT-6 'configurable % off cost' request; basis shown in header as 'Suggested Price (X% off)'"
  - "Pre-filled columns (SKU, Item Name, Qty, Price ex GST, Suggested Price) render first; blank pharmacist fill-in columns (Strength, Units/Pkt, Expiry, State, Cold Chain) follow, keeping muted #94A3B8 underscores"
  - "Store groups use wrap={false} so a store's sub-heading + rows stay together on one page where possible"
  - "Discount selector placed on its own row above the table (not inline with Export PDF) per user direction"

patterns-established:
  - "groupByStore + column-metadata render keeps the PDF document declarative and easy to extend with more columns"

requirements-completed: [EE-05, EE-06, EE-07, EE-08, EE-09]

# Metrics
duration: ~10min
completed: 2026-05-30
---

# Phase 18 Plan 03: EthicalExchangePDF Enhancements Summary

**EE PDF switched to landscape A4, grouped by source store with teal sub-headings, gained SKU and configurable suggested-listing-price columns, plus a discount selector (5/10/15/20/25%, default 20%) in the MatchPage EE section.**

## Accomplishments

- `EthicalExchangePDF.tsx` overhauled: `orientation="landscape"`, new 10-column layout, `groupByStore()` grouping with per-store teal sub-heading bands, SKU column (col 1), and a Suggested Price column pre-filled as `cost × (1 − discount/100)` with the discount surfaced in the header (`Suggested Price (20% off)`)
- Column rendering is now metadata-driven via the `COLUMNS` array + `cellValue()`/`headerLabel()` helpers, replacing per-cell hardcoded JSX
- `MatchPage.tsx`: added `eeDiscount` state (default 20), a bordered `[5% 10% 15% 20% 25%]` button group on its own row above the candidate table, and passed `discount={eeDiscount}` through `handleEeExportPdf` → `EthicalExchangePDF`

## Task Commits

Both tasks committed together (the required `discount` prop couples the two files, so a single commit keeps `main` compiling):

1. **Tasks 1 + 2** — `feat(18-03): EthicalExchangePDF landscape grouped layout + discount selector`

## Files Modified

- `apps/web/src/components/EthicalExchangePDF.tsx` — landscape, grouping, SKU + suggested price columns, metadata-driven render
- `apps/web/src/pages/MatchPage.tsx` — `eeDiscount` state, discount button group, `discount` prop wired through export

## Decisions Made

- Landscape with re-balanced flex ratios (reverses 18-02 portrait — the explicit goal of this plan)
- Suggested price is below cost (a discount off cost), per UAT-6 wording; header shows the basis
- Discount selector on its own row; header label shows `(X% off)` — both per user answers during execution gate

## Deviations from Plan

None — executed as planned, with the two user-confirmed UX choices (selector on own row, discount shown in PDF header) folded in.

## Issues Encountered

None.

## Next Phase Readiness

- EE-05..EE-09 delivered; Phase 18 fully complete (EE-01..EE-09)
- Phase 19 (Dead Stock Scorecard) can begin

## Self-Check: PASSED

| Check | Result |
|-------|--------|
| `orientation="landscape"` on `<Page>` | PASS |
| `groupByStore` grouping with store sub-heading | PASS |
| SKU column present (col 1) | PASS |
| Suggested Price = cost × (1 − discount/100) | PASS |
| Header shows `Suggested Price (X% off)` | PASS |
| `eeDiscount` state default 20 | PASS |
| Discount button group `[5,10,15,20,25]` above table | PASS |
| `discount` prop passed to EthicalExchangePDF | PASS |
| `npx tsc --noEmit` — zero errors | PASS |

---
*Phase: 18-ethical-exchange-export*
*Completed: 2026-05-30*
