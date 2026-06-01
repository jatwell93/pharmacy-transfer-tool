---
phase: 19
slug: dead-stock-scorecard
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-06-01
---

# Phase 19 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest (Workers pool via `@cloudflare/vitest-pool-workers`) |
| **Config file** | `apps/worker/vitest.config.ts` |
| **Quick run command** | `cd apps/worker && npx vitest run` |
| **Full suite command** | `cd apps/worker && npx vitest run` |
| **Estimated runtime** | ~15 seconds |

---

## Sampling Rate

- **After every task commit:** Run `cd apps/worker && npx vitest run`
- **After every plan wave:** Run `cd apps/worker && npx vitest run`
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** ~15 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 19-snapshot-write | upload | — | SCORE-03/04 | T-19-01 | Snapshot written via `withOrgContext`, `org_id` from JWT only; INSERT issued AFTER the dead_stock INSERT (failed upload writes no snapshot) | unit | `cd apps/worker && npx vitest run src/__tests__/upload.test.ts` | ✅ (add cases) | ⬜ pending |
| 19-route-top5-sku | scorecard | — | SCORE-01 | T-19-02 | RLS `org_isolation` scopes rows to JWT org | unit | `cd apps/worker && npx vitest run src/__tests__/scorecard.test.ts` | ❌ W0 | ⬜ pending |
| 19-route-top5-dept | scorecard | — | SCORE-02 | T-19-02 | Null dept → "(No department)"; org-wide merge | unit | same | ❌ W0 | ⬜ pending |
| 19-route-trend | scorecard | — | SCORE-03 | T-19-02 | One point/month from latest snapshot per store | unit | same | ❌ W0 | ⬜ pending |
| 19-route-mom | scorecard | — | SCORE-04 | T-19-02 | Rolling-30 vs prior-30; `hasPriorData` flag honest | unit | same | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/worker/src/__tests__/scorecard.test.ts` — covers SCORE-01..04 route behaviour via `withOrgContext` mock (follow `dead-stock-summary.test.ts` pattern exactly)
- [ ] New test cases in `apps/worker/src/__tests__/upload.test.ts` — snapshot write tests: correct `total_value`/`total_units` computed from incoming rows; snapshot inserted AFTER the dead_stock INSERT (not before DELETE); a failed dead_stock insert produces NO snapshot row; snapshot skipped on ROU-only upload. (This reflects D-02's "immediately after the new insert" option, chosen to prevent false trend/MoM history on a failed upload — per REVIEWS.md HIGH finding. Plan 19-02 takes this branch.)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Scorecard renders below CTAs on Dashboard in populated state | SCORE-01..04 (UI) | Visual layout / responsive container; no automated DOM harness for Pages app | Load Dashboard for an org with dead-stock data; confirm MoM headline, two ranked lists, full-width trend chart appear below CTAs in a widened container |
| MoM colour semantics (down=green, up=red) | SCORE-04 | Visual colour assertion | Verify arrow + colour invert vs typical finance dashboards |
| Empty/collecting state for trend + MoM | SCORE-03/04 (D-06/D-16) | Visual muted-message state with <2 data points | With a single snapshot, confirm "Trend builds as you upload" / "No prior period to compare yet" messages instead of a faked 0%/arrow |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 15s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
</content>
