---
status: complete
phase: 18-ethical-exchange-export
source: 18-01-SUMMARY.md, 18-02-SUMMARY.md, 18-03-SUMMARY.md
started: 2026-05-16T04:00:00Z
updated: 2026-06-01T00:00:00Z
---

## Current Test

[testing complete]

## Tests

### 1. Ethical Exchange Section Appears After Match Run
expected: Run a match (upload files + click Match). After results load, scroll below the transfer matches table. An "Ethical Exchange" section is visible — it only appears after a match has been run (not on the empty state page).
result: pass
note: "Crashed initially due to TDZ bug; fixed in commit fix(18) before re-testing — passed on retest"

### 2. Unmatched Candidates Table (Pro/Enterprise)
expected: The EE section (pro/enterprise user) shows a table listing dead stock items that had zero valid transfer destinations. Each row shows the SKU, description, source store, SOH, and cost. Items that failed to match any destination store appear here.
result: pass

### 3. Auto-Selection on New Match Run
expected: Every time a new match is run, all unmatched items in the EE table are automatically pre-checked. No manual "Select All" required after the first run.
result: pass

### 4. Checkbox Select / Deselect Controls
expected: Each row has an individual checkbox. A "Select all" / "Deselect all" toggle above the table works correctly — "Select all" checks every row, "Deselect all" unchecks all. The heading updates to show how many items are selected out of the total (e.g. "3 of 5 selected").
result: issue
reported: "Select all and deselect all work as expected but deselecting/selecting individual boxes does not work"
severity: major
fix: "Checkbox onChange was a no-op; stopPropagation blocked row onClick. Fixed by giving checkbox its own onChange handler. Committed fix(18)."

### 5. Export PDF Button State
expected: The teal "Export PDF" button is enabled when at least one item is checked. When all checkboxes are unchecked (0 selected), the button is visually disabled and cannot be clicked.
result: pass

### 6. PDF Export Content
expected: Clicking "Export PDF" with items selected downloads a portrait A4 PDF. The PDF has 8 columns. Item Name, Qty (SOH), and Price ex GST are pre-filled with real data. Strength, Units/Pkt, Expiry, State, and Cold Chain show as blank underscores/lines in a lighter grey colour — signalling pharmacist fill-in fields.
result: issue
reported: "PDF downloads and pre-filled fields work, but: not grouped by store; SKU column missing; no suggested listing price column (user wants configurable % off cost); should be landscape given additional columns"
severity: major
planned: "Queued as phase 18-03 — EthicalExchangePDF enhancements"

### 7. Free-Tier Teaser Panel
expected: A free-tier (non-pro) user sees a teaser panel in the EE section instead of the candidate table. The panel shows a lock icon, a link to ethicalexchange.com.au, and an amber "Upgrade to Pro" button. No candidate table or export button is shown.
result: pass

### 8. Discount Selector UI (EE-08)
expected: In the EE section (Pro/Enterprise), above the candidate table a row reads "Suggested listing price: [5%][10%][15%][20%][25%] off cost". 20% highlighted teal by default; clicking another % moves the highlight.
result: pass

### 9. EE PDF Landscape, Grouped by Store, SKU Column (EE-05, EE-06, EE-09)
expected: Selecting items and clicking Export PDF downloads a LANDSCAPE A4 PDF. Items are grouped under a teal store sub-heading band per source store (e.g. "Balwyn — 3 items"), sorted alphabetically. A SKU column appears as the first column, before Item Name. 10 columns total.
result: pass
note: "Initially failed — one store rendered one very compressed page; the other 2 stores showed the teal heading band but no rows visible behind a block of teal (only 3 pages, one per store; a prior run produced ~60). Root cause: wrap={false} on the per-store group View clipped overflow when a store's rows exceeded one page and forced one page per store. Fixed by removing group-level wrap={false} so stores flow across pages; kept wrap={false}+minPresenceAhead={40} on the heading band and wrap={false} on rows. tsc clean. User confirmed re-export renders correctly."

### 10. Suggested Price Column reflects discount (EE-07)
expected: The PDF has a "Suggested Price (20% off)" column. Each value equals cost × (1 − 20/100) — e.g. a $10.00 cost shows $8.00. Changing the selector to 10% and re-exporting shows header "Suggested Price (10% off)" and $9.00 for that item.
result: pass

## Summary

total: 10
passed: 10
issues: 0
pending: 0
skipped: 0
blocked: 0
note: "3 issues found during UAT (tests 4, 6, 9) — all diagnosed and fixed inline; all 10 tests now pass."

## Gaps

- truth: "EE PDF rows are fully visible under each store's teal heading, flowing across pages"
  status: resolved
  reason: "User reported: rows hidden behind teal block on 2 of 3 stores; one compressed page; one forced page per store"
  severity: major
  test: 9
  root_cause: "wrap={false} on per-store group View clipped overflow when group exceeded page height"
  artifacts:
    - path: "apps/web/src/components/EthicalExchangePDF.tsx"
      issue: "group-level wrap={false} forced clip + one-page-per-store"
  missing:
    - "Removed group-level wrap={false}; heading band keeps wrap={false}+minPresenceAhead; rows wrap={false}"
  debug_session: ""
