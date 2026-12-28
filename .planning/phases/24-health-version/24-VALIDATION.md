---
phase: "24"
slug: "health-version"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
# audit-milestone §5.5 distinguishes NOT-VALIDATED (draft) from PARTIAL (validated + nyquist_compliant: false) (#2117)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-28"
---

# Phase 24 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest in both apps (workers pool for the worker, jsdom for the web) |
| **Config file** | `apps/worker/vitest.config.ts`, `apps/web/vitest.config.ts` |
| **Quick run command** | `npm test --prefix apps/worker -- --run health` and `npm test --prefix apps/web -- AppShell` |
| **Full suite command** | The five `gates` in `factory.config.yml`, one command per call |
| **Estimated runtime** | Not measured |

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
| 24-01 | 01 | 1 | D-01, D-05 | See 24-01-PLAN.md | Route stays behind auth; only the version leaves `package.json` | integration | `npm test --prefix apps/worker -- --run` | ✅ | ⬜ pending |
| 24-02 | 02 | 2 | D-01, D-02 | See 24-02-PLAN.md | No label on a refused or failed request, or a missing field | component | `npm test --prefix apps/web` | ❌ created by 24-02 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

Existing infrastructure covers all phase requirements.

---

## Manual-Only Verifications

All phase behaviors have automated verification.

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency measured
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
