# Phase 18: Ethical Exchange Export - Context

**Gathered:** 2026-05-16
**Status:** Ready for planning

<domain>
## Phase Boundary

Identify dead stock items that found no valid internal transfer destination after a match run and surface them as Ethical Exchange candidates on MatchPage. Pro users see a candidate table (below the match results) where they can deselect individual items and download a pre-filled PDF listing for ethicalexchange.com.au. Free users see a teaser panel in the same slot with an upgrade prompt. No new NEON tables, no new API routes — the existing `/api/match` response is extended with an `unmatched` array.

</domain>

<decisions>
## Implementation Decisions

### Unmatched Item Detection
- **D-01:** Extend the `/api/match` response shape. `MatchTransfersResult` in `matcher.ts` gains an `unmatched: DeadStockItem[]` array populated with every dead stock item where `destinationMatches.length === 0` (currently those items are silently dropped with a `continue`). `match.ts` aggregates `allUnmatched` across the per-store loop (same pattern as `allResults`) and returns `{ results, warnings, unmatched }`.
- **D-02:** All items with no valid destination are EE candidates — any reason (SKU not in other stores, fails sell-through filter, fails months-cover cap). Broadest definition. If it cannot be transferred internally for any reason, it belongs on the EE list.
- **D-03:** `unmatched` items need a `sourceStore` field (not on `DeadStockItem` today). `match.ts` adds it during aggregation: `{ ...item, sourceStore: storeName }`. The `UnmatchedItem` type = `DeadStockItem & { sourceStore: string }`. Defined in `matcher.ts` and exported.
- **D-04:** Items skipped before the match loop (invalid/NaN soh, empty sku) are NOT included in `unmatched` — they have data quality issues and would be poor EE candidates anyway.

### FRED Fields for EE PDF
- **D-05:** No new parser fields required. Pack size and strength are embedded in the description string (e.g., "Paracetamol 500mg 100tab"). The EE website's "Number of Units per Packet" and "Strength" fields cannot be reliably extracted from a string — leave both blank for manual fill-in.
- **D-06:** PDF pre-filled fields from FRED data:
  - **Item Name** → `description`
  - **Qty of Packets to Sell** → `soh`
  - **Price (ex GST)** → `cost` (cost_ex from FRED dead stock export)
- **D-07:** PDF blank fields (manual fill-in by pharmacist):
  - Strength, Units per Packet, Expiry Date (mm/yy), State, Cold Chain (Yes/No), Comments

### EE Panel Placement (MatchPage)
- **D-08:** The Ethical Exchange section renders below the match results table on `MatchPage`. It only appears when `hasRun === true` (same gate as the match table). No new route or page.
- **D-09:** Pro gate: `usage.plan_tier` from `useUsage()` is already available in `MatchPage`. If `plan_tier !== 'pro' && plan_tier !== 'enterprise'`, render the Free teaser panel in place of the candidate table (EE-04). No new API call needed.
- **D-10:** EE candidate table columns: **SKU | Description | Source Store | SOH | Cost**. All candidates are pre-selected (checked) by default. User can uncheck individual rows before generating the PDF (EE-02). A "Select all / Deselect all" toggle is included.
- **D-11:** The "Export PDF" button is disabled when zero items are selected. The candidate count and selected count are shown in the section heading (e.g., "Ethical Exchange Candidates — 12 items, 10 selected").

### PDF Format
- **D-12:** Portrait A4, table-style, multiple items per page. Landscape is avoided — pharmacists will print and write on this document; landscape makes it harder to fill in.
- **D-13:** PDF columns match EE form field order: **Item Name | Strength | Units/Packet | Qty | Expiry | Price (ex GST) | State | Cold Chain**. Pre-filled cells show the value in normal text. Blank cells display a light grey underline (`____`) to signal "fill here before submitting".
- **D-14:** PDF header: PharmIQ branding matching `TransferReportPDF.tsx` — teal title (`#0F766E`), title text "PharmIQ — Ethical Exchange Listing", subtitle "{orgName} · Generated {date}".
- **D-15:** PDF footer: same footer pattern as `TransferReportPDF.tsx` — "PharmIQ Stock Transfer · pharmiq.com.au" left, "Page N of M" right.

### Claude's Discretion
- Exact visual treatment of the Free teaser panel — should be noticeable and informative, consistent with existing `UpgradeModal` and billing UI patterns.
- Whether the EE section has a header/divider that is always visible (e.g., "Ethical Exchange") or only appears after `hasRun`.
- Column widths and row height in the EE candidate table — follow MatchPage's existing table density conventions.
- Whether `UnmatchedItem` is defined in `matcher.ts` or in a separate `types.ts` — follow project conventions.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Matcher & Types
- `apps/worker/src/matcher.ts` — `MatchTransfersResult`, `DeadStockItem`, `MatchTransfersResult`; add `unmatched: UnmatchedItem[]` to `MatchTransfersResult`, add `UnmatchedItem` type, capture items where `destinationMatches.length === 0`
- `apps/worker/src/routes/match.ts` — `/api/match` handler; aggregates results per store loop; add `allUnmatched` aggregation and include in response
- `apps/worker/src/hooks/useMatchRun.ts` (frontend) — `useMatchRun` hook; add `unmatched: UnmatchedItem[]` to hook return value (consumed by MatchPage)

### Frontend
- `apps/web/src/pages/MatchPage.tsx` — Only frontend file needing changes; add EE section below match table; use `usage.plan_tier` for Pro gate; add PDF export trigger
- `apps/web/src/components/TransferReportPDF.tsx` — Existing PDF component; EE PDF follows same @react-pdf/renderer pattern, same branding, same footer — create `EthicalExchangePDF.tsx` alongside it
- `apps/web/src/hooks/useUsage.ts` — Already returns `plan_tier: 'free' | 'pro' | 'enterprise'`; no changes needed

### Billing
- `apps/worker/src/lib/plans.ts` — PlanTier definition; EE is Pro-gated, check against 'pro' | 'enterprise'

### Requirements
- `.planning/REQUIREMENTS.md` — EE-01..04 acceptance criteria (Ethical Exchange Export section)
- `.planning/ROADMAP.md` Phase 18 — Success criteria (4 items); all 4 must be TRUE

### EE Form Fields Reference (from discussion)
The Ethical Exchange website sell form (`https://ethicalexchange.com.au`) has these fields:
- Name of Item* | Strength | Number of Units per Packet* | Quantity of Packets to Sell* | Expiry Date (mm/yy)* | Price (per pack size) / Ex GST $* | State | Comments | Cold Chain (Yes/No) | Upload Product Image
- Fields marked * are required on the website. PDF pre-fills: Name of Item, Qty of Packets to Sell, Price. All other fields are blank (grey underline) for manual fill-in.

### Phase 17 Context (predecessor)
- `.planning/phases/17-table-filters-responsive-layout/17-CONTEXT.md` — Confirms Phase 17 filter state, CSS variable system, MatchPage existing patterns

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `TransferReportPDF.tsx` — Direct template for `EthicalExchangePDF.tsx`. Same @react-pdf/renderer pattern, `StyleSheet.create`, same `styles.page` / `styles.header` / `styles.footer` structure, same teal brand colour. Create EE PDF as a new file alongside it.
- `useUsage()` hook — Already provides `plan_tier` at component mount. `MatchPage` already imports it (line 8). The Pro gate is `usage?.plan_tier === 'pro' || usage?.plan_tier === 'enterprise'`.
- `selectedItems` state pattern (existing in MatchPage for PDF export) — Follow same `Set<string>` pattern for EE candidate selection state: `Set<string>` keyed by `${sku}::${sourceStore}`.
- `pdfLoading` / `setPdfLoading` state pattern (MatchPage lines 39, ~280) — Reuse same loading state gate for EE export button.

### Established Patterns
- Match loop in `match.ts` (lines 196–209): for each `[storeName, items]`, call `matchTransfers`, push to `allResults`. Add parallel `allUnmatched.push(...unmatched.map(item => ({ ...item, sourceStore: storeName })))` in the same loop.
- `MatchTransfersResult` extension pattern: Phase 17 added fields to `MatchResult`; same approach — add `unmatched` to the interface, return from `matchTransfers`, aggregate in `match.ts`.
- `hasRun && results.length > 0` render gate (MatchPage): EE section uses `hasRun` as its render gate (not `results.length > 0` — EE section should show even if all items had matches and `unmatched` is empty, with "No unmatched items" state).
- CSS variable design system: `--color-surface-gray`, `--color-border-light`, `--color-text-secondary`, `--color-teal` — EE section uses these consistently.

### Integration Points
- `useMatchRun` hook (`apps/web/src/hooks/useMatchRun.ts`) — Returns `{ results, warnings, loading, error, hasRun, runMatch, upgradeTo }`. Add `unmatched: UnmatchedItem[]` to the return. Typed from the extended worker response.
- EE PDF generation follows the same @react-pdf/renderer `pdf(doc).toBlob()` → `URL.createObjectURL` pattern used by the transfer report export in `MatchPage`.

</code_context>

<specifics>
## Specific Ideas

- EE form field names confirmed from live ethicalexchange.com.au sell form: "Sell Items — Streamline Your Dead Stock Listing Process". Fields: Name of Item*, Strength, Number of Units per Packet*, Quantity of Packets to Sell*, Expiry Date (month/year)*, Price (per pack size)/Ex GST $*, State, Comments, Cold Chain (Yes/No).
- "Number of Units per Packet" on EE = actual pack size (e.g., 100 for paracetamol 500mg 100tab) — this is embedded in the description, NOT parseable from FRED as a separate column. Leave blank with grey underline.
- "Quantity of Packets to Sell" on EE = SOH from FRED dead stock export. This IS pre-filled.
- Cost_ex is used as the pre-filled price. Pharmacist may adjust if their selling price differs from cost.
- EE section heading format: "Ethical Exchange Candidates — {N} items, {M} selected"
- Export button label: "Export PDF for Ethical Exchange" (disabled when M=0)

</specifics>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope.

</deferred>

---

*Phase: 18-Ethical Exchange Export*
*Context gathered: 2026-05-16*
