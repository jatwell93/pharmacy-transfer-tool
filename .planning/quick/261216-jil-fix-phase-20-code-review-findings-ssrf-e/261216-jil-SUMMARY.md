---
phase: quick-261216-jil
plan: 01
subsystem: worker / FRED integration
tags: [security, ssrf, aes-gcm, tier-gate, migration]
status: complete
requires: [phase-20 plans 01-02]
provides:
  - allowlisted, timeout-bounded, redirect-free FRED getStore with coded FredApiError
  - deny-by-default requireProTier on withOrgContext
  - org-bound AES-256-GCM fred-crypto with FredKeyDecryptError
  - revised idempotent migration 004
key-files:
  modified:
    - apps/worker/src/lib/fred-client.ts
    - apps/worker/src/lib/utils.ts
    - apps/worker/src/lib/fred-crypto.ts
    - apps/worker/src/__tests__/fred-client.test.ts
    - apps/worker/src/__tests__/fred-crypto.test.ts
    - apps/worker/src/db/migrations/004-fred-integration.sql
    - apps/worker/wrangler.jsonc
    - apps/worker/.dev.vars.example
    - .planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md
  created:
    - apps/worker/src/__tests__/utils.test.ts
decisions:
  - requireProTier deliberately does NOT check subscriptions.status (parity with match.ts, which gates on plan_tier only; the Stripe webhook resets plan_tier to 'free' on subscription deletion)
  - FRED_API_BASE_URL kept at QAT; production URL not issued until FRED GA, so a documented per-env override contract plus a fail-closed allowlist was used instead of inventing a URL
metrics:
  tasks: 3
  completed: 2026-12-16
---

# Quick Task 261216-jil: Phase 20 code-review fixes Summary

Hardened the Phase 20 FRED libraries (SSRF/key-exfiltration allowlist, fixed error messages, fail-closed tier gate, org-bound AES-GCM) and revised migration 004, with tests for every change.

## Manual step required

**You must re-run the WHOLE revised migration 004 by hand as `neondb_owner` in the NEON SQL editor.** The executor cannot apply it (`pharmiq_app` has no DDL rights). The file is idempotent (fred_connections has no rows yet) and its CONVERGENCE block brings a database that applied the original 004 up to date.

- Where: NEON Console -> SQL Editor, connected as `neondb_owner`
- File: `apps/worker/src/db/migrations/004-fred-integration.sql`
- Verify afterwards:
  `SELECT column_name, column_default, is_nullable FROM information_schema.columns WHERE table_name = 'fred_connections';`
  Expect `kek_version` present (default 1, NOT NULL), `base_url` nullable with no default, `status` default `'disconnected'`.

## What changed

- **Task 1 (5866e86 RED, 5e01fd5 GREEN):** `fred-client.ts` gains `assertFredBaseUrl` (https, `fred.com.au` label-suffix allowlist, no userinfo/port/query/hash) called before `fetch`; `redirect: 'manual'`; 10s `AbortSignal.timeout`; `FredApiError` now has a `code` (derived from status for the two-arg constructor); fixed per-status messages, upstream body never read; bounded envelope unwrap in `normalizeStores`; strict `parseStoreResponse` (`no_stores`). `requireProTier` now uses `withOrgContext` and a switch allowlist (pro / enterprise / legacy paid).
- **Task 2 (8dc6932 RED, 8f8f04a GREEN):** `encryptApiKey(plaintext, hexKek, orgId)` / `decryptApiKey(ciphertext, iv, hexKek, orgId)` bind org_id as AES-GCM `additionalData`; loop-based base64 helpers (300k plaintext round-trips); `FredKeyDecryptError` for cross-org, tampered, garbled and wrong-KEK decrypts while a malformed KEK still throws the 64-hex config error.
- **Task 3 (10d742c):** Migration 004 revised (nullable `base_url` no default, status default `'disconnected'`, `kek_version`, redundant index dropped, schema-scoped policy checks, CONVERGENCE block); `wrangler.jsonc` documents the per-environment `FRED_API_BASE_URL` contract; `.dev.vars.example` lists both FRED vars; `20-03-PLAN.md` interfaces and connect steps 5 and 7 synced to the new signatures.

## Decisions

- `requireProTier` deliberately does not consult `subscriptions.status` (parity with `match.ts`).
- N1 adapted: the `FRED_API_BASE_URL` var stays on QAT (no production URL exists until GA); misconfiguration fails closed via `assertFredBaseUrl`.

## Follow-ups

- At FRED GA: add a production `env` block redeclaring `vars.FRED_API_BASE_URL` (and an explicit `name`) per the `wrangler.jsonc` comment, then switch the deploy script to pass that env.
- Plan 20-03 executor must use `encryptApiKey(..., orgId)`, handle `FredApiError.code`, and catch `FredKeyDecryptError` where it decrypts.

## Deviations from Plan

None - plan executed as written. Environment note: the worktree had no `node_modules`, so a junction to the main checkout's gitignored `apps/worker/node_modules` was created to run vitest/tsc (not committed).

## Verification

`npx vitest run` in `apps/worker`: 13 files, 219 tests passed. `npx tsc --noEmit`: clean. All plan grep gates passed.

## Self-Check: PASSED

All listed files exist; commits 5866e86, 5e01fd5, 8dc6932, 8f8f04a, 10d742c are in the branch log.
