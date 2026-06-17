---
phase: 17
slug: table-filters-responsive-layout
status: validated
nyquist_compliant: false
wave_0_complete: true
created: 2026-06-17
verification_of_record: 17-UAT.md (11/11 passed 2026-05-16)
---

# Phase 17 — Validation Strategy (retroactive)

> Reconstructed by /gsd-validate-phase on 2026-06-17 during v1.2 milestone audit. Phase shipped 2026-05-14 without a VALIDATION.md.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 4.x (jsdom) + @testing-library/react |
| **Config file** | `apps/web/vitest.config.ts` |
| **Quick run command** | `cd apps/web && npx vitest run` |
| **Full suite command** | `cd apps/web && npx vitest run` |
| **Estimated runtime** | ~5 seconds |

---

## Per-Task Verification Map

| Requirement | Behavior | Test Type | Automated Command | Status |
|-------------|----------|-----------|-------------------|--------|
| TABLE-03 | Horizontal scroll + sticky SKU/Description columns + sticky header | manual | — | manual-only |
| TABLE-04 | Ranged-only / non-ranged-only toggle filters results | manual | — | manual-only |
| TABLE-05 | Department multi-select dropdown filters results | manual | — | manual-only |
| TABLE-06 | Source/destination store filter | manual | — | manual-only |
| TABLE-07 | Minimum transfer-value (min units) threshold hides low rows | manual | — | manual-only |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky · manual-only*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Filter strip: ranged/dept/store/min-units filter the virtualized table (AND-composed `filteredResults` useMemo) | TABLE-04..07 | Logic is embedded inside the ~1,100-line `MatchPage.tsx` (not extracted to a pure module); automating requires a heavy, brittle full-page render. Per hybrid decision (2026-06-17), recorded as manual-only. | Run a match, then exercise each filter control; verify "Showing X of Y" counter, empty state, and "Clear all". See 17-UAT.md tests 1–8. |
| Responsive horizontal scroll + sticky columns/header | TABLE-03 | Pure CSS layout (`overflowX:auto`, `position:sticky`, `min-w-[900px]`). jsdom has no layout engine, so scroll/sticky behavior cannot be asserted. | Narrow the window; confirm horizontal scroll, SKU/Description stay pinned left, header stays pinned top. See 17-UAT.md tests 9–11. |

**Verification of record:** `17-UAT.md` — 11/11 manual tests passed 2026-05-16 (0 issues). Cross-phase wiring of all 5 filters independently confirmed by the v1.2 integration checker (`MatchPage.tsx:252-273`).

---

## Validation Sign-Off

- [x] Every requirement classified (automated or manual-only with reason)
- [x] Manual-only items anchored to UAT evidence (17-UAT.md 11/11)
- [x] Integration wiring independently confirmed (v1.2-MILESTONE-AUDIT.md)
- [ ] `nyquist_compliant: true` — NOT set: TABLE-03..07 are manual-only by design (CSS layout + embedded UI logic). No automated regression coverage for the filter UI.

**Approval:** validated 2026-06-17 (manual-only; UAT-anchored)
