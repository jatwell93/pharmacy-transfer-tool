---
phase: "25"
slug: "version-label-polish"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: validated
nyquist_compliant: true
wave_0_complete: true
created: "2026-12-29"
---

# Phase 25 — Validation Strategy

> Reconstructed from the plans and summaries after execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest in both apps (workers pool for the worker, jsdom for the web) |
| **Config file** | `apps/worker/vitest.config.ts`, `apps/web/vitest.config.ts` |
| **Quick run command** | `npm test --prefix apps/web -- --run AppShell` |
| **Full suite command** | The five `gates` in `factory.config.yml`, one command per call |
| **Estimated runtime** | AppShell tests about 19 seconds; full suite not measured |

---

## Sampling Rate

- **After every task commit:** Run the gates for the app the task touched
- **After every plan wave:** Run all five gates
- **Before `/gsd-verify-work`:** All five gates must be green
- **Max feedback latency:** Not measured

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| 25-01-01 | 01 | 1 | D-01 (WR-01) | — | A non-string version shows no label | component | `npm test --prefix apps/web` | ✅ | ✅ green |
| 25-01-02 | 01 | 1 | D-01 (IN-02, IN-03) | — | N/A | typecheck | `npm run typecheck --prefix apps/web` | ✅ | ✅ green |
| 25-02-01 | 02 | 2 | D-02, D-03 (IN-01) | T-25-01 (accepted) | Only the version string is kept in memory | component | `npm test --prefix apps/web` | ✅ | ✅ green |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Existing infrastructure covers all phase requirements.

---

## Manual-Only Verifications

All phase behaviors have automated verification.

---

## Validation Sign-Off

- [x] All tasks have `<automated>` verify or Wave 0 dependencies
- [x] Sampling continuity: no 3 consecutive tasks without automated verify
- [x] Wave 0 covers all MISSING references
- [x] No watch-mode flags
- [ ] Feedback latency measured
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** approved 2026-12-29
