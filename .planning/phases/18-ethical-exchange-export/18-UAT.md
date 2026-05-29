---
status: complete
phase: 18-ethical-exchange-export
source: 18-01-SUMMARY.md, 18-02-SUMMARY.md
started: 2026-05-16T04:00:00Z
updated: 2026-05-16T04:00:00Z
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

## Summary

total: 7
passed: 6
issues: 1
pending: 0
skipped: 0
blocked: 0

## Gaps

[none yet]
