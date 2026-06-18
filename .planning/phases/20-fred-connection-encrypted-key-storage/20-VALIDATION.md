---
phase: 20
slug: fred-connection-encrypted-key-storage
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-06-18
---

# Phase 20 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest (Worker: `@cloudflare/vitest-pool-workers`; Web: jsdom + React Testing Library) |
| **Config file** | `apps/worker/vitest.config.ts` · `apps/web/vitest.config.ts` |
| **Quick run command** | `cd apps/worker && npx vitest run` · `cd apps/web && npx vitest run` |
| **Full suite command** | `cd apps/worker && npx vitest run && cd ../web && npx vitest run` |
| **Estimated runtime** | ~30 seconds (both suites) |

---

## Sampling Rate

- **After every task commit:** Run the relevant `npx vitest run` (worker or web)
- **After every plan wave:** Both suites green
- **Before `/gsd-verify-work`:** Full suite must be green
- **Max feedback latency:** ~30 seconds

---

## Per-Task Verification Map

> Task IDs assigned during planning; rows below map each requirement to its target test. `File Exists: ❌ W0` = test file is a Wave 0 dependency to be created before/with the implementing task.

| Plan area | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|-----------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| fred-crypto | 1 | FRED-01 | T-encrypt-at-rest | encryptApiKey/decryptApiKey round-trip returns original plaintext; ciphertext ≠ plaintext | unit | `cd apps/worker && npx vitest run fred-crypto` | ❌ W0 | ⬜ pending |
| fred-connect (route) | 2 | FRED-01 | T-plaintext-in-db | POST /fred/connect writes only base64 ciphertext + IV to NEON (no plaintext column/log/response) | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| fred-connect (route) | 2 | FRED-02 | — | POST /fred/connect returns 401 when FRED /store returns 401; stores nothing (test-before-save) | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| fred-status (route) | 2 | FRED-02 | — | GET /fred/status returns `{ status, selectedStores, lastSyncedAt }` | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| store auto-match | 2 | FRED-03 | — | Unmatched FRED storeNumber auto-creates an app store row; all covered stores selected by default | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| fred-disconnect (route) | 2 | FRED-04 | — | DELETE /fred/disconnect removes fred_connections row; dead_stock/rou_data rows untouched; status resets | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| tier gate | 2 | FRED-13 | T-free-tier-bypass | POST/DELETE /fred/* returns 403 for `plan_tier='free'` (server-side, independent of UI) | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| RLS isolation | 2 | (sec crit #6) | T-cross-org-key | Org A JWT cannot read/decrypt Org B's fred_connections row (RLS `org_isolation`) | unit | `cd apps/worker && npx vitest run fred-connection` | ❌ W0 | ⬜ pending |
| FredConnectionPanel | 3 | FRED-14 | — | Renders teaser (not form) when `plan_tier='free'`; renders form when `plan_tier='pro'` | component | `cd apps/web && npx vitest run FredConnectionPanel` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `apps/worker/src/__tests__/fred-crypto.test.ts` — encrypt/decrypt round-trip (FRED-01)
- [ ] `apps/worker/src/__tests__/fred-connection.test.ts` — FRED-01, 02, 03, 04, 13 + RLS cross-org isolation
- [ ] `apps/web/src/__tests__/FredConnectionPanel.test.tsx` — FRED-14 free/pro gate
- [ ] Existing Vitest infra (worker + web) covers the framework; no new framework install needed

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Live QAT `/store` connection succeeds and returns the actual store-number payload | FRED-02 | Requires a live QAT API key + network; FRED `/store` response shape (field names, single vs multi-store) is unconfirmed and must be inspected once | With a valid QAT key: click "Test Connection", confirm "Connected" status; with an invalid key confirm clear failure. Capture the raw `/store` response and confirm `storeNumber` field mapping before finalizing D-02/D-03 logic. |
| Ciphertext-only at rest verified directly in NEON | FRED-01 | DB-row inspection outside the test harness | After a real connect, `SELECT api_key_encrypted, api_key_iv FROM fred_connections` and confirm no plaintext key fragment is present in the row, any log line, or the connect response body. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
