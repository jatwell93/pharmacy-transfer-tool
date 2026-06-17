# Milestone v1.2 Requirements — Insights & Listings

**Milestone:** v1.2
**Goal:** Give pharmacy managers richer visibility into their dead stock position and a path to recover value externally.
**Status:** Active

---

## Category: Table Enhancements (Free)

- [x] **TABLE-01**: User can see a Department column in match results, populated from the FRED dead stock export
- [x] **TABLE-02**: User can see a Ranged column in match results (true/false), parsed from FRED export
- [x] **TABLE-03**: User can view the match results table on a tablet without horizontal scrolling or broken layout (responsive design)
- [x] **TABLE-04**: User can toggle the results table to show ranged items only or non-ranged items only
- [x] **TABLE-05**: User can filter match results by one or more departments using a multi-select filter
- [x] **TABLE-06**: User can filter match results by source store or destination store
- [x] **TABLE-07**: User can set a minimum transfer value ($) threshold to hide low-value rows

## Category: Ethical Exchange Export (Pro only)

- [x] **EE-01**: User can see which dead stock items have no internal match (no store in the network can absorb them) and are flagged as Ethical Exchange candidates automatically
- [x] **EE-02**: User can review the auto-selected Ethical Exchange candidates and confirm or deselect individual items before export
- [x] **EE-03**: User can download a printable PDF listing for confirmed items, pre-filled with FRED-known fields (item name, quantity to sell, suggested price); user completes expiry date, units/pack, state, and cold chain status manually before submitting to ethicalexchange.com.au
- [x] **EE-04**: Free-tier users see an Ethical Exchange teaser panel with an upgrade prompt (Pro required)

## Category: Dead Stock Scorecard (Free)

- [x] **SCORE-01**: User can see a scorecard panel showing the top 5 dead stock SKUs by total value across the org
- [x] **SCORE-02**: User can see the top 5 departments by total dead stock value across the org
- [x] **SCORE-03**: User can see an all-time trend chart of total dead stock value, derived from a dead_stock_snapshots history table written on each upload (D-01 — supersedes the original "no new snapshot table" assumption; upload.ts delete-and-replace leaves no history to derive from)
- [x] **SCORE-04**: User can see a rolling 30-day vs prior 30-day comparison showing whether total dead stock value has increased or decreased (D-12)

---

## Future Requirements (Deferred)

- Role-based access within org (owner vs staff) — AUTH scope
- CSV/XLSX export of match results — RESULTS scope
- Usage / audit history (upload log, match run log) — AUDIT scope
- Multi-store comparison view (SKU across all stores) — RESULTS scope
- Custom sell-through threshold (instead of hard-coded 12 months) — MATCH scope

---

## Out of Scope (v1.2)

- ~~New NEON snapshot/history table~~ — SUPERSEDED by D-01: a `dead_stock_snapshots` table IS introduced in Phase 19 because `upload.ts` deletes-and-replaces `dead_stock` per upload, leaving no history to derive a trend from
- EE web form prefill or API integration — ethicalexchange.com.au has no public API; PDF covers the workflow
- Mobile native layout — tablet responsive is sufficient
- In-app expiry/price/image entry form — user fills these fields manually after PDF export
- Scheduled cron snapshots — derive from upload data instead

---

## Traceability

| REQ-ID | Phase | Plans | Status |
|--------|-------|-------|--------|
| TABLE-01 | Phase 16 | 16-01, 16-02 | Satisfied (16-VERIFICATION) |
| TABLE-02 | Phase 16 | 16-01, 16-02 | Satisfied (16-VERIFICATION) |
| TABLE-03 | Phase 17 | 17-02 | Satisfied (17-VERIFICATION; manual-only per 17-VALIDATION) |
| TABLE-04 | Phase 17 | 17-01 | Satisfied (17-VERIFICATION; manual-only per 17-VALIDATION) |
| TABLE-05 | Phase 17 | 17-01 | Satisfied (17-VERIFICATION; manual-only per 17-VALIDATION) |
| TABLE-06 | Phase 17 | 17-01 | Satisfied (17-VERIFICATION; manual-only per 17-VALIDATION) |
| TABLE-07 | Phase 17 | 17-01 | Satisfied (17-VERIFICATION; manual-only per 17-VALIDATION) |
| EE-01 | Phase 18 | 18-01, 18-02 | Satisfied (18-VERIFICATION; matcher.test.ts) |
| EE-02 | Phase 18 | 18-02 | Satisfied (18-VERIFICATION; MatchPage.ee-gate.test) |
| EE-03 | Phase 18 | 18-02, 18-03 | Satisfied (18-VERIFICATION; EthicalExchangePDF.test) |
| EE-04 | Phase 18 | 18-02 | Satisfied (18-VERIFICATION; MatchPage.ee-gate.test) |
| SCORE-01 | Phase 19 | 19-03, 19-04 | Satisfied (19-VERIFICATION) |
| SCORE-02 | Phase 19 | 19-03, 19-04 | Satisfied (19-VERIFICATION) |
| SCORE-03 | Phase 19 | 19-01, 19-02, 19-03, 19-06, 19-07, 19-08 | Satisfied (19-VERIFICATION) |
| SCORE-04 | Phase 19 | 19-02, 19-03, 19-06, 19-07, 19-08 | Satisfied (19-VERIFICATION) |

**Delivered beyond original scope (Phase 18, plans 18-02/18-03):** EE-05 (SKU column), EE-06 (configurable suggested-price/discount selector), EE-07 (landscape A4), EE-08 (group-by-source-store), EE-09 (per-store sub-headings). Present in live code + UAT-confirmed; not part of the original v1.2 EE-01..04 contract. Tracked here for traceability.
