---
phase: 20
plan: 02
subsystem: worker-lib
tags: [crypto, fred-api, aes-gcm, tdd]
dependency_graph:
  requires:
    - 20-01 (types.ts FRED env vars)
  provides:
    - apps/worker/src/lib/fred-crypto.ts (encryptApiKey, decryptApiKey)
    - apps/worker/src/lib/fred-client.ts (getStore, FredApiError, normalizeStores)
  affects:
    - 20-03 (fred-connection.ts route imports both libs)
tech_stack:
  added: []
  patterns:
    - AES-256-GCM via Web Crypto (crypto.subtle) — Workers-native, no npm
    - KEK fail-closed validation (64-hex-char guard before any crypto.subtle call)
    - Defensive shape normalizer (single object | array | missing fields)
key_files:
  created:
    - apps/worker/src/lib/fred-crypto.ts
    - apps/worker/src/lib/fred-client.ts
    - apps/worker/src/__tests__/fred-crypto.test.ts
    - apps/worker/src/__tests__/fred-client.test.ts
  modified: []
decisions:
  - hexToBytes validates exactly 64 hex chars synchronously before any importKey call — malformed KEK fails closed (never reaches crypto.subtle)
  - encryptApiKey returns full ciphertext+GCM-auth-tag concatenated as base64 (not split) — GCM tag travels with ciphertext, preventing partial-decrypt storage
  - normalizeStores accepts storeNumber/store_number/StoreNumber field aliases — FRED /store shape is LOW confidence (A1), defensive aliases cover camelCase and snake_case
  - No try/catch in fred-crypto internals — callers handle errors (same pattern as parser.ts)
metrics:
  duration: 8
  completed_date: "2026-06-19"
  tasks_completed: 2
  files_created: 4
---

# Phase 20 Plan 02: fred-crypto + fred-client Library Files Summary

AES-256-GCM encrypt/decrypt (Web Crypto, KEK-validated) plus FRED /store HTTP client with defensive normalizeStores shape parser.

## What Was Built

**Task 1 (TDD RED→GREEN): `fred-crypto.ts`**

Implements `encryptApiKey(plaintext, hexKek)` and `decryptApiKey(ciphertext, iv, hexKek)` using Workers-native `crypto.subtle`. The `hexToBytes` function validates the KEK is exactly 64 hex chars before any cryptographic call — a malformed KEK throws `'FRED_ENCRYPTION_KEY must be exactly 64 hex characters'` synchronously (fail closed). The encrypted output is the full AES-GCM buffer (ciphertext + 16-byte auth tag) base64-encoded. The IV (12 bytes) is also base64-encoded. Both are TEXT-column safe with no binary escape sequences.

**Task 2: `fred-client.ts`**

Exports `FredApiError` (typed Error subclass with `status: number`), `getStore(apiKey, baseUrl)` (fetches `${baseUrl}/fred-office/store` with `FredApiKey` header, throws `FredApiError(401)` on invalid key), and `normalizeStores(raw)` (defensive shape parser returning `{storeNumber: string; storeName?: string}[]`). The parser tolerates a single store object, an array, missing fields, and null/garbage input. `storeNumber` is coerced to string; rows without a usable store number are dropped.

## Test Results

- `fred-crypto.test.ts` — 4/4 passing: round-trip, base64 output, non-deterministic IV, bad-KEK rejection
- `fred-client.test.ts` — 3/3 passing: single object, array of stores, null/garbage tolerance
- `npx tsc --noEmit` — clean

## TDD Gate Compliance

| Gate | Commit | Status |
|------|--------|--------|
| RED (test) | c7ac23f | Passed — `Cannot find module '../lib/fred-crypto'` confirmed |
| GREEN (impl) | d4455a7 | Passed — 4/4 tests green |
| Task 2 impl+test | 899eda1 | Passed — 3/3 tests green |

## Deviations from Plan

None — plan executed exactly as written.

- `fred-crypto.ts` uses verbatim implementation from 20-PATTERNS.md with KEK guard added as specified
- `fred-client.ts` uses verbatim implementation from 20-PATTERNS.md with defensive `normalizeStores` as specified
- Test files match the exact code blocks in the plan task actions

## Known Stubs

None — these are pure utility libraries with no UI rendering. `normalizeStores` returns a clean array from any input; no hardcoded empty values flow to rendering.

## Threat Surface Scan

No new network endpoints introduced. `fred-client.ts` makes outbound fetch calls (to FRED QAT), but these are client-initiated from Worker code — not inbound attack surface. The threat mitigations from the plan's threat model are in place:

| Threat | Mitigation Applied |
|--------|-------------------|
| T-20-05: ciphertext disclosure | AES-256-GCM with full auth-tag (base64 TEXT) — proven by base64 test |
| T-20-06: ciphertext tampering | GCM auth tag retained in ciphertext buffer — decrypt fails on tampered bytes |
| T-20-07: apiKey in logs | No `console.log` in fred-client.ts (verified by grep) |
| T-20-16: malformed KEK DoS | hexToBytes throws before crypto.subtle on non-64-hex input (bad-KEK test green) |

## Self-Check

- `apps/worker/src/lib/fred-crypto.ts` — FOUND
- `apps/worker/src/lib/fred-client.ts` — FOUND
- `apps/worker/src/__tests__/fred-crypto.test.ts` — FOUND
- `apps/worker/src/__tests__/fred-client.test.ts` — FOUND
- Commit c7ac23f (RED test) — FOUND
- Commit d4455a7 (GREEN crypto) — FOUND
- Commit 899eda1 (fred-client) — FOUND

## Self-Check: PASSED
