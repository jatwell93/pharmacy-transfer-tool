---
type: bug
created: 2026-06-14
source: 19-09 UAT (user note during phase 19 verification)
area: apps/web (upload page pie chart / store distribution)
severity: medium
---

# Upload-page pie chart shows inconsistent store count

On the upload page, the pie chart (store distribution) behaves inconsistently:
it sometimes shows the correct number of stores (3), but other times only shows
2 or even 1 store filling 100% of the chart.

**Observed:** 2026-06-14 during Phase 19 (dead-stock-scorecard) end-to-end UAT.

**Suspected cause (to investigate):** likely a race/stale-data issue — the chart
may render before all store snapshots/aggregates have loaded, or it dedups/keys on
a value that collapses multiple stores into one slice. Could relate to the
reporting_period snapshot changes (one-row-per-store-per-period) if the chart reads
snapshot data, but the flicker pattern (varying count on re-render) points more at a
data-loading/render-timing bug than at the SQL.

**Next step:** reproduce, check the chart's data source + loading gate + slice key,
confirm it waits for the full store list before rendering.
