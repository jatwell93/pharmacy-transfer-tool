---
phase: 18-ethical-exchange-export
plan: "02"
subsystem: ui
tags: [typescript, react, pdf, ethical-exchange, unmatched, react-pdf, tailwind]

# Dependency graph
requires:
  - phase: 18-01-unmatched-detection
    provides: UnmatchedItem type and unmatched array from useMatchRun hook
  - phase: 17-table-filters-responsive-layout
    provides: MatchPage infrastructure, useUsage hook, plan_tier gate pattern
provides:
  - EthicalExchangePDF portrait A4 PDF component with 8-column D-13 layout
  - Ethical Exchange section in MatchPage with candidate table, checkboxes, and export
  - Free-tier teaser panel with ethicalexchange.com.au link and Upgrade CTA
affects:
  - 18-03 (if any): consumes EthicalExchangePDF component
  - 19-dead-stock-scorecard: follows same section pattern in MatchPage

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Lazy PDF import pattern: Promise.all([import('@react-pdf/renderer'), import('../components/EthicalExchangePDF')]) for code-split PDF components"
    - "EE candidate key pattern: `${sku}::${sourceStore}` composite key for Set-based checkbox selection"
    - "Auto-select useEffect: setEeSelectedKeys(new Set(unmatched.map(...))) resets selection on every new match run"
    - "Plan-tier gate: usage?.plan_tier === 'pro' || usage?.plan_tier === 'enterprise' guards EE table; ternary falls through to free teaser"

key-files:
  created:
    - apps/web/src/components/EthicalExchangePDF.tsx
  modified:
    - apps/web/src/pages/MatchPage.tsx

key-decisions:
  - "EthicalExchangePDF uses portrait A4 (no orientation prop) — landscape would misalign D-13 column widths given flex ratios"
  - "colMuted color for blank cells is #94A3B8 (lighter than TransferReportPDF #475569 colMuted) — signals pharmacist fill-in fields"
  - "Free-tier upgrade button calls /api/billing/create-checkout with tier: 'pro' directly (not via handleUpgrade which depends on upgradeTo state being non-null from a 429/403 error)"
  - "EthicalExchangePDF is a separate lazy chunk (EthicalExchangePDF-D3rRPANy.js) — Vite code-splits it automatically via dynamic import in handleEeExportPdf"

patterns-established:
  - "Candidate selection via sku::sourceStore composite key in a Set<string> — reusable pattern for any future multi-row selection UI"
  - "Auto-select useEffect: mirrors unmatched changes into selection state — all new match runs start fully selected"

requirements-completed: [EE-01, EE-02, EE-03, EE-04]

# Metrics
duration: 3min
completed: 2026-05-16
---

# Phase 18 Plan 02: Ethical Exchange Export UI Summary

**EthicalExchangePDF portrait A4 component and MatchPage EE section with checkbox candidate table, auto-selection, PDF export, and free-tier teaser panel with ethicalexchange.com.au upgrade CTA**

## Performance

- **Duration:** 3 min
- **Started:** 2026-05-16T03:43:16Z
- **Completed:** 2026-05-16T03:47:15Z
- **Tasks:** 3
- **Files modified:** 2 (1 created, 1 modified)

## Accomplishments

- `EthicalExchangePDF.tsx` created: portrait A4 PDF with 8 columns per D-13 — Item Name (pre-filled from description), Qty (pre-filled from soh), Price ex GST (pre-filled from cost); Strength, Units/Pkt, Expiry, State, Cold Chain shown as `____` in muted grey (#94A3B8) to signal pharmacist fill-in
- `MatchPage.tsx` extended with EE state (`eeSelectedKeys`, `eePdfLoading`), auto-select `useEffect`, `eeSelectedUnmatched` derived array, and `handleEeExportPdf` lazy PDF export callback
- EE section renders after match run: Pro/enterprise users see candidate table with checkboxes, Select all/Deselect all toggle, item+selected counts heading, and teal Export PDF button (disabled when 0 selected)
- Free-tier users see teaser panel with Lock icon, ethicalexchange.com.au link, and amber Upgrade to Pro button that posts directly to `/api/billing/create-checkout`

## Task Commits

Each task was committed atomically:

1. **Task 1: Create EthicalExchangePDF.tsx component** - `8cfca89` (feat)
2. **Task 2: Add EE state and handlers to MatchPage.tsx** - `c0b2f3a` (feat)
3. **Task 3: Add EE section UI to MatchPage.tsx** - `dafadcc` (feat)

**Plan metadata:** (docs commit follows this summary)

## Files Created/Modified

- `apps/web/src/components/EthicalExchangePDF.tsx` - Portrait A4 PDF document component; 8-column D-13 layout; named export `EthicalExchangePDF`; Helvetica only (no CDN fonts); teal header, footer with pharmiq.com.au and page numbers
- `apps/web/src/pages/MatchPage.tsx` - Added `unmatched` destructure, EE state, auto-select useEffect, eeSelectedUnmatched derived value, handleEeExportPdf callback, and full EE section JSX (pro candidate table + free teaser)

## Decisions Made

- Portrait A4 (no `orientation` prop on `<Page>`) — the plan explicitly specifies portrait; landscape TransferReportPDF uses `orientation="landscape"`. Portrait maximises rows per page for EE listing.
- Blank cells use `colMuted` with color `#94A3B8` (lighter than TransferReportPDF's `#475569`) to visually signal pharmacist-fillable fields vs data fields
- Free-tier upgrade button fires directly to `/api/billing/create-checkout` with `tier: 'pro'` — avoids dependency on `upgradeTo` state which is only populated after a 429/403 error, not on page load
- `EthicalExchangePDF` is dynamically imported alongside `@react-pdf/renderer` in `handleEeExportPdf` — ensures it is code-split as a separate bundle chunk (confirmed: `EthicalExchangePDF-D3rRPANy.js` in build output)

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered

None.

## User Setup Required

None - no external service configuration required.

## Next Phase Readiness

- All four EE requirements (EE-01..EE-04) delivered and verified
- Phase 18 is complete — both plans executed and all EE requirements satisfied
- Phase 19 (Dead Stock Scorecard) can begin; MatchPage section pattern (heading + section + pro/free gate) established in this plan

## Self-Check: PASSED

| Check | Result |
|-------|--------|
| `apps/web/src/components/EthicalExchangePDF.tsx` exists | FOUND |
| `EthicalExchangePDF` named export | PASS |
| Portrait A4 (no orientation prop) | PASS |
| `unmatched` destructured from useMatchRun | PASS |
| `eeSelectedKeys` Set<string> state | PASS |
| `eePdfLoading` boolean state | PASS |
| `useEffect` auto-selects unmatched on change | PASS |
| `eeSelectedUnmatched` derived value | PASS |
| `handleEeExportPdf` callback | PASS |
| EE section only renders when `hasRun` | PASS |
| Free-tier teaser with Lock icon and ethicalexchange.com.au link | PASS |
| Commit `8cfca89` (Task 1) | FOUND |
| Commit `c0b2f3a` (Task 2) | FOUND |
| Commit `dafadcc` (Task 3) | FOUND |
| TypeScript — zero errors | PASS |
| Production build — success | PASS |
| Worker tests — 144/144 passed | PASS |

---
*Phase: 18-ethical-exchange-export*
*Completed: 2026-05-16*
