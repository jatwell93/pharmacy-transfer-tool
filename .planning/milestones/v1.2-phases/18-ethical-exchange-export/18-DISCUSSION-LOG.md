# Phase 18: Ethical Exchange Export - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-16
**Phase:** 18-ethical-exchange-export
**Areas discussed:** Unmatched item source, Units per pack field, EE panel placement, PDF format + blank fields

---

## Unmatched Item Source

| Option | Description | Selected |
|--------|-------------|----------|
| Extend /api/match response | matcher.ts adds `unmatched` array; match.ts aggregates; single request | ✓ |
| Separate /api/unmatched endpoint | New route, decoupled but extra round-trip per match run | |
| Frontend derives from dead stock upload | Dead stock data not in frontend state after match run — high complexity | |

**User's choice:** Extend /api/match response

---

| Option | Description | Selected |
|--------|-------------|----------|
| All items with no valid destination | Any reason — no SKU elsewhere, fails sell-through, fails months-cover cap | ✓ |
| Only items where SKU doesn't exist in any other store | Narrow — misses items filtered out by algorithm rules | |
| All dead stock items regardless of match status | Defeats auto-flagging requirement (EE-01) | |

**User's choice:** All items with no valid destination (broadest definition)

---

## Units per Pack Field

| Option | Description | Selected |
|--------|-------------|----------|
| Yes — FRED has this column, add to parser | New HEADER_ALIASES entry for pack size column | |
| No — FRED doesn't have this, leave blank in PDF | No parser changes; pharmacist fills manually | |
| It maps to something we already parse | Pack size = SOH (all items are pack size 1) | First answer |

**User's choice (clarified):** Pack size is embedded in description (e.g., "Paracetamol 500mg 100tab"). The EE form's "Number of Units per Packet" refers to the actual pack size (100 tabs), not SOH.
**Notes:** User provided the Ethical Exchange sell form fields directly: "Name of Item*, Strength, Number of Units per Packet*, Quantity of Packets to Sell*, Expiry Date (month/year)*, Price (per pack size)/Ex GST $*, State, Comments, Cold Chain Yes/No, Upload Product Image". Confirmed pack size and strength are in description — no new parser fields needed.

---

| Option | Description | Selected |
|--------|-------------|----------|
| Show one 'Qty' column (SOH) — skip pack size column | Pack size implied as 1 | |
| Show 'Qty' and 'Pack Size' column pre-filled with '1' | Matches EE form exactly | |
| Pre-fill cost_ex as price (Yes) | cost_ex is already parsed from FRED dead stock | ✓ |

**User's choice:** Pre-fill cost_ex as the price field in the PDF.

---

## EE Panel Placement

| Option | Description | Selected |
|--------|-------------|----------|
| Below match results table on MatchPage | Natural flow, same page, renders when hasRun | ✓ |
| Separate page/route | Cleaner separation; risk of stale data on navigation | |
| Collapsible card above match table (like CostReport) | Above table; Pro expanded / Free teaser | |

**User's choice:** Below match results table on MatchPage

---

| Option | Description | Selected |
|--------|-------------|----------|
| Table with checkboxes — all candidates pre-selected | Matches EE-02; opt-out model (uncheck to remove) | ✓ |
| Table with checkboxes — all candidates pre-deselected | Opt-in model; more friction | |
| Simple list with select all/deselect all | Simpler but less information | |

**User's choice:** Table with checkboxes, all candidates pre-selected

---

| Option | Description | Selected |
|--------|-------------|----------|
| SKU \| Description \| Source Store \| SOH \| Cost | Core identification + value columns | ✓ |
| SKU \| Description \| Source Store \| SOH \| Cost \| Department \| Ranged | Full context; wider table | |
| Description \| Source Store \| SOH only | Minimal; hides SKU and cost | |

**User's choice:** SKU | Description | Source Store | SOH | Cost

---

## PDF Format + Blank Fields

| Option | Description | Selected |
|--------|-------------|----------|
| Portrait A4, table-style — multiple items per page | Print-friendly; fits many items; can write on | ✓ |
| Portrait A4, form-style — one item per page | Matches EE website layout; wastes paper | |
| Landscape A4, table-style (like TransferReportPDF) | Hard to write on when printed | |

**User's choice:** Portrait A4, table-style, multiple items per page

---

| Option | Description | Selected |
|--------|-------------|----------|
| Light grey underline (____) in blank cells | Obvious signal to fill in; distinguishes pre-filled data | ✓ |
| Empty cell with dashed border | More form-like; visible box to write in | |
| Empty cells, no indicator | Clean but no guidance | |

**User's choice:** Light grey underline in blank cells

---

| Option | Description | Selected |
|--------|-------------|----------|
| PharmIQ branding + 'Ethical Exchange Listing' title | Consistent with TransferReportPDF; teal colour | ✓ |
| Neutral header — no PharmIQ branding | Clean form; no org identity | |
| Ethical Exchange logo/URL in header | Reference submission destination | |

**User's choice:** PharmIQ branding + 'Ethical Exchange Listing' title

---

## Claude's Discretion

- Exact visual treatment of the Free teaser panel (consistent with existing UpgradeModal and billing UI patterns)
- Whether the EE section header/divider is always visible or only appears after `hasRun`
- Column widths and row height in the EE candidate table
- Whether `UnmatchedItem` is defined in `matcher.ts` or a separate `types.ts`

## Deferred Ideas

None — discussion stayed within phase scope.
