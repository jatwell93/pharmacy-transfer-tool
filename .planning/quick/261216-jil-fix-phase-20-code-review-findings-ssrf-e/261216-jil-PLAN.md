---
quick_id: 261216-jil
slug: fix-phase-20-code-review-findings-ssrf-e
date: 2026-12-16
mode: quick
phase: quick-261216-jil
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - apps/worker/src/lib/fred-client.ts
  - apps/worker/src/lib/utils.ts
  - apps/worker/src/__tests__/fred-client.test.ts
  - apps/worker/src/__tests__/utils.test.ts
  - apps/worker/src/lib/fred-crypto.ts
  - apps/worker/src/__tests__/fred-crypto.test.ts
  - apps/worker/src/db/migrations/004-fred-integration.sql
  - apps/worker/wrangler.jsonc
  - apps/worker/.dev.vars.example
  - .planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md
autonomous: true
requirements: [FRED-01, FRED-02, FRED-13]
user_setup:
  - service: neon
    why: "Revised migration 004 must be re-run so a database that already applied the original 004 converges (kek_version column, nullable base_url, 'disconnected' status default, redundant index dropped). pharmiq_app has no DDL rights, so the executor cannot apply it."
    dashboard_config:
      - task: "Run the WHOLE file apps/worker/src/db/migrations/004-fred-integration.sql as neondb_owner (idempotent; fred_connections has no rows yet). Confirm: SELECT column_name, column_default, is_nullable FROM information_schema.columns WHERE table_name = 'fred_connections'; shows kek_version and base_url nullable."
        location: "NEON Console -> SQL Editor"

must_haves:
  truths:
    - "getStore never sends the FredApiKey header to a host outside https://fred.com.au / https://*.fred.com.au; fetch is not invoked at all for a disallowed base URL, redirects are not followed, and the request aborts after 10 seconds"
    - "Every non-OK FRED response becomes a FredApiError with a fixed message and a machine-readable code (401/403 unauthorized, 429 rate_limited, 5xx upstream, other unexpected_response); the upstream response body never appears in the error"
    - "normalizeStores unwraps stores/Stores/data/Data envelopes (bounded depth) and parseStoreResponse turns a 200 with zero parseable stores into FredApiError code 'no_stores'"
    - "requireProTier lets only 'pro', 'enterprise' and legacy 'paid' through; no row, null, '', 'free', unknown or prototype-key tiers get the 403; it reads the tier via withOrgContext()"
    - "FRED key ciphertext is bound to its org_id via AES-GCM additionalData; decrypting under a different org, a wrong KEK, or tampered/garbled base64 fails with FredKeyDecryptError ('cannot be decrypted ... reconnect') while a malformed KEK still fails with the 64-hex config error"
    - "Base64 conversion in fred-crypto handles a 300,000-character plaintext without a call-stack overflow"
    - "Migration 004 (re-runnable) yields: base_url nullable with no default, status default 'disconnected', kek_version INTEGER NOT NULL DEFAULT 1, no redundant fred_connections org index, schema-scoped pg_policies existence checks"
    - "The full worker test suite and npx tsc --noEmit pass; the 3 original normalizeStores tests pass unchanged and the 4 original fred-crypto tests pass with the deliberate orgId argument added"
  artifacts:
    - path: "apps/worker/src/lib/fred-client.ts"
      provides: "assertFredBaseUrl allowlist, status-mapped FredApiError with code, timeout + manual-redirect getStore, envelope-aware normalizeStores, strict parseStoreResponse"
      contains: "assertFredBaseUrl"
    - path: "apps/worker/src/lib/utils.ts"
      provides: "deny-by-default requireProTier built on withOrgContext"
      contains: "withOrgContext"
    - path: "apps/worker/src/lib/fred-crypto.ts"
      provides: "org-bound AES-256-GCM encrypt/decrypt, loop base64 helpers, FredKeyDecryptError"
      contains: "additionalData"
    - path: "apps/worker/src/__tests__/utils.test.ts"
      provides: "requireProTier allowlist tests"
      contains: "requireProTier"
    - path: "apps/worker/src/db/migrations/004-fred-integration.sql"
      provides: "revised, idempotent FRED schema with convergence block"
      contains: "kek_version"
  key_links:
    - from: "apps/worker/src/lib/fred-client.ts getStore"
      to: "assertFredBaseUrl"
      via: "called before fetch"
      pattern: "assertFredBaseUrl\\(baseUrl\\)"
    - from: "apps/worker/src/lib/utils.ts requireProTier"
      to: "apps/worker/src/db/client.ts withOrgContext"
      via: "import { withOrgContext } from '../db/client'"
      pattern: "import.*withOrgContext.*db/client"
    - from: "apps/worker/src/lib/fred-crypto.ts encryptApiKey/decryptApiKey"
      to: "AES-GCM additionalData"
      via: "orgId encoded as AAD on both encrypt and decrypt"
      pattern: "additionalData"
    - from: ".planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md"
      to: "new fred-crypto / fred-client signatures"
      via: "interfaces block + connect steps 5 and 7 updated"
      pattern: "FRED_ENCRYPTION_KEY, orgId\\)"
---

# Quick Task 261216-jil: Fix Phase 20 code-review findings (SSRF, error leakage, tier gate, crypto, migration)

<objective>
Fix the verified code-review findings for Phase 20 (commit range 8d26e88..HEAD) in the FRED client,
tier gate, crypto utility, migration 004 and worker config, with tests for every change.

Purpose: Phase 20 Plan 03 (the /api/fred/* routes) is next and will consume these libraries. Closing
SSRF/key-exfiltration, upstream-body leakage, a fail-open tier gate and cross-org ciphertext swapping
now means Plan 03 is built on safe primitives. The pending 20-03-PLAN.md contract is synced to the new
signatures so its executor does not code against stale interfaces.

Output: hardened fred-client.ts, utils.ts, fred-crypto.ts; new utils.test.ts; extended
fred-client/fred-crypto tests; revised idempotent migration 004; documented per-environment
FRED_API_BASE_URL; updated 20-03-PLAN.md interfaces.
</objective>

## Finding verification (done at planning time, against HEAD 223125d)

| # | Finding | Verdict | Disposition |
|---|---------|---------|-------------|
| 1 | getStore baseUrl unvalidated, receives FredApiKey | HOLDS (no validation; fetch also follows redirects by default, which would carry the custom header to the redirect target) | Task 1: allowlist + manual redirect; callers keep passing env FRED_API_BASE_URL only |
| 2 | Raw upstream body in FredApiError message; no timeout | HOLDS (non-OK path embeds the full response text) | Task 1: fixed messages + code, 10s AbortSignal.timeout |
| 3 | normalizeStores only bare object/array; empty 200 ambiguous | HOLDS | Task 1: bounded envelope unwrap + parseStoreResponse ('no_stores') |
| 4 | requireProTier fail-open; hand-rolled claims transaction | HOLDS (any non-'free' string incl. null-coalesced unknowns passes via cast) | Task 1: switch-based allowlist + withOrgContext. Status check: match.ts reads ONLY plan_tier (never subscriptions.status) and webhook.ts resets plan_tier to 'free' on subscription deletion, so NO status check is added (parity with match.ts) |
| N1 | wrangler FRED_API_BASE_URL hardcoded to QAT | PARTIAL — ADAPTED | Only one deploy target exists (`wrangler deploy`, no --env) and the production FRED URL is not issued until GA (owner has QAT access only; no prod URL anywhere in repo). Defining a production value now would mean inventing a URL. Task 3 documents the per-environment override contract in wrangler.jsonc, adds the var to .dev.vars.example, and Task 1's allowlist makes any misconfigured value fail closed. Production override is a GA follow-up (missing information, not scope reduction). |
| N2 | base_url default should be NULL | HOLDS | Task 3 |
| N3 | status default 'disconnected'; drop redundant index; schema-scoped pg_policies check; kek_version | HOLDS (UNIQUE on org_id already creates an index) | Task 3 (in-place edit + idempotent convergence block; manual re-apply in user_setup) |
| N4 | spread fromCharCode; opaque decrypt failures; org_id as AAD | HOLDS | Task 2 |

No current route calls encryptApiKey/decryptApiKey/getStore/requireProTier (grep confirmed: only tests).
The planned caller is 20-03-PLAN.md, synced in Task 3.

<execution_context>
@C:/Users/josha/pharmacy-transfer-tool/.claude/gsd-core/workflows/execute-plan.md
@C:/Users/josha/pharmacy-transfer-tool/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/STATE.md
@CLAUDE.md
@apps/worker/src/lib/fred-client.ts
@apps/worker/src/lib/fred-crypto.ts
@apps/worker/src/lib/utils.ts
@apps/worker/src/db/client.ts
@apps/worker/src/db/migrations/004-fred-integration.sql
@apps/worker/src/__tests__/fred-client.test.ts
@apps/worker/src/__tests__/fred-crypto.test.ts

<interfaces>
Current exports (to be changed as specified in tasks):
  fred-client.ts: class FredApiError(status: number, message: string); getStore(apiKey: string, baseUrl: string): Promise<unknown>; normalizeStores(raw: unknown): { storeNumber: string; storeName?: string }[]
  fred-crypto.ts: encryptApiKey(plaintext, hexKek): Promise<{ ciphertext; iv }>; decryptApiKey(ciphertext, iv, hexKek): Promise<string>
  utils.ts: toBool(v); requireProTier(c: Context<{ Bindings: Env; Variables: Variables }>): Promise<PlanTier | Response>
  db/client.ts: withOrgContext<T>(databaseUrl, orgId, fn: (tx) => tx`...`): Promise<T>  (returns the caller query's rows; callback must be synchronous)
  lib/plans.ts: type PlanTier = 'free' | 'pro' | 'enterprise'

Test-harness facts:
  - Runner: vitest 4 + @cloudflare/vitest-pool-workers ^0.13.5 (workerd). `fetchMock` from cloudflare:test is not available in this version; mock outbound fetch with vi.spyOn(globalThis, 'fetch') and restore in afterEach.
  - DB mocking pattern: vi.mock("../db/client", () => ({ withOrgContext: vi.fn() })) as in src/__tests__/dead-stock-summary.test.ts lines 19-22.
  - Commands run from apps/worker: `npx vitest run <files>`, `npx tsc --noEmit`.
</interfaces>
</context>

<tasks>

<task type="auto" tdd="true">
  <name>Task 1: Harden fred-client (SSRF allowlist, fixed error mapping, timeout, envelopes, empty-200) and make requireProTier deny-by-default via withOrgContext</name>
  <files>apps/worker/src/lib/fred-client.ts, apps/worker/src/__tests__/fred-client.test.ts, apps/worker/src/lib/utils.ts, apps/worker/src/__tests__/utils.test.ts</files>
  <behavior>
    fred-client.test.ts (keep the 3 existing normalizeStores tests byte-for-byte; add):
    - normalizeStores({ stores: [{ storeNumber: '1' }] }) -> [{ storeNumber: '1', storeName: undefined }]
    - normalizeStores({ data: [{ storeNumber: '1' }, { store_number: 2 }] }) -> two stores '1' and '2'
    - normalizeStores({ Data: { Stores: [{ StoreNumber: '7', StoreName: 'X' }] } }) -> [{ storeNumber: '7', storeName: 'X' }] (nested envelope, depth 2)
    - normalizeStores({ storeNumber: '4503', data: [{ storeNumber: '9' }] }) -> only the '4503' record (an object with its own store number is a record, not an envelope)
    - normalizeStores({ data: [] }) -> []
    - parseStoreResponse({ data: [] }) rejects/throws FredApiError with status 502 and code 'no_stores'; parseStoreResponse([{ storeNumber: '1' }]) returns one store
    - assertFredBaseUrl('https://api-qat.fred.com.au/apis/v1.2/') returns 'https://api-qat.fred.com.au/apis/v1.2' (trailing slash stripped)
    - assertFredBaseUrl throws FredApiError code 'invalid_base_url' for each of: 'http://api-qat.fred.com.au/apis/v1.2', 'https://evil.example.com', 'https://api-qat.fred.com.au.evil.com', 'https://evilfred.com.au', 'https://user:pw@api-qat.fred.com.au', 'https://api-qat.fred.com.au:8443', 'not a url'
    - getStore with a disallowed base URL rejects with code 'invalid_base_url' AND the fetch spy was never called
    - getStore success: fetch spy resolves new Response(JSON.stringify([{ storeNumber: '1' }]), { status: 200 }); result equals the parsed array; the spy's first call has url 'https://api-qat.fred.com.au/apis/v1.2/fred-office/store', init.redirect === 'manual', init.signal is an AbortSignal, init.headers.FredApiKey === the key
    - getStore status mapping: 401 -> status 401, code 'unauthorized', message 'Invalid FRED API key'; 403 -> code 'unauthorized'; 429 -> code 'rate_limited'; 503 -> code 'upstream'; 302 (Location: https://evil.example.com) -> code 'unexpected_response'. For every case the mocked body 'SECRET-UPSTREAM-BODY' does NOT appear in err.message
    - getStore when fetch rejects with new DOMException('timed out', 'TimeoutError') -> status 504, code 'timeout'; when fetch rejects with new TypeError('boom') -> status 502, code 'network', message does not contain 'boom'
    - getStore 200 with body 'not json' -> status 502, code 'bad_response'
    - new FredApiError(401, 'Invalid') (constructor without code, as the pending 20-03 tests use) has code 'unauthorized'
    utils.test.ts (new):
    - withOrgContext mock resolving [{ plan_tier: 'pro' }] -> 200 with tier 'pro'; 'enterprise' -> 'enterprise'; 'paid' -> 'pro'
    - [{ plan_tier: 'free' }], [] (no row), [{ plan_tier: null }], [{ plan_tier: '' }], [{ plan_tier: 'gold' }], [{ plan_tier: 'PRO' }], [{ plan_tier: 'constructor' }] -> each 403 with error 'FRED API integration requires a Pro or Enterprise plan.'
    - withOrgContext was called with ('postgres://test', 'org_test', expect.any(Function))
  </behavior>
  <action>
RED first: add the tests above, run them, confirm the new ones fail, commit `test(quick-261216-jil): add failing fred-client + requireProTier hardening tests`. Then implement:

fred-client.ts (findings 1, 2, 3):
1. Error model. Export type FredErrorCode = 'unauthorized' | 'rate_limited' | 'upstream' | 'timeout' | 'network' | 'invalid_base_url' | 'bad_response' | 'unexpected_response' | 'no_stores'. Add a module-level function declaration codeForStatus(status): 401 and 403 give 'unauthorized', 429 gives 'rate_limited', status >= 500 gives 'upstream', anything else gives 'unexpected_response'. Change the FredApiError constructor to (public readonly status: number, message: string, public readonly code: FredErrorCode = codeForStatus(status)) so existing two-argument construction keeps working and derives the right code. Add messageForStatus(status) returning FIXED strings only: 401 'Invalid FRED API key' (unchanged; 20-03 depends on it), 403 'FRED API key is not authorised to read store data', 429 'FRED Office is rate limiting requests. Try again shortly.', >= 500 'FRED Office is temporarily unavailable.', otherwise a template containing only the numeric status: FRED Office returned an unexpected response (HTTP <status>). The non-OK path must never read the response body text nor embed it anywhere.
2. SSRF allowlist. Export assertFredBaseUrl(baseUrl: string): string. Parse with new URL inside try/catch (parse failure is a rejection). Accept only if protocol is 'https:', username and password are empty, port is empty, search and hash are empty, and hostname is exactly 'fred.com.au' or ends with '.fred.com.au' (label-boundary suffix; 'evilfred.com.au' and 'api-qat.fred.com.au.evil.com' must fail). Return origin plus pathname with trailing slashes stripped. On rejection throw new FredApiError(500, 'FRED API base URL is not an allowed FRED Office host.', 'invalid_base_url'). Add a comment: suffix allowlist over the FRED-owned domain because the production host is not issued until GA; callers must pass c.env.FRED_API_BASE_URL only, never the per-org fred_connections.base_url column (that column is audit-only).
3. getStore(apiKey, baseUrl) keeps its signature (20-03 calls getStore(apiKey, c.env.FRED_API_BASE_URL)). First statement: const base = assertFredBaseUrl(baseUrl) so the key can never reach a non-allowlisted host. Export const FRED_REQUEST_TIMEOUT_MS = 10_000. Call fetch on base + '/fred-office/store' with the existing FredApiKey and Accept headers plus redirect: 'manual' (a followed redirect would forward the FredApiKey header to the redirect target; a 3xx now surfaces as 'unexpected_response') and signal: AbortSignal.timeout(FRED_REQUEST_TIMEOUT_MS). Wrap only the fetch call in try/catch: if the caught value's name property is 'TimeoutError' or 'AbortError' throw new FredApiError(504, 'FRED Office did not respond in time.', 'timeout'), otherwise throw new FredApiError(502, 'Could not reach FRED Office.', 'network'). Use a name-property check (not instanceof DOMException) and never include the caught error's message. If res.ok is false throw new FredApiError(res.status, messageForStatus(res.status)). Parse res.json() in try/catch; on failure throw new FredApiError(502, 'FRED Office returned an unreadable response.', 'bad_response'). Keep the NOTE(A1) comment.
4. normalizeStores. Export type FredStore = { storeNumber: string; storeName?: string } and use it as the return type. Replace the first line's array coercion with a bounded unwrap helper (max depth 2): arrays are returned as-is; null/undefined give []; a non-object primitive gives a one-element array (dropped by the loop as today); a plain object that has its OWN usable store number (storeNumber / store_number / StoreNumber, non-empty after String().trim()) is a store record and is NOT unwrapped (keeps existing tests and avoids treating a FRED async-style item payload as stores); otherwise check own keys in the order stores, Stores, data, Data and, if one holds an array or non-null object and depth allows, recurse into it; failing that, return the object as a single record. The per-row loop stays unchanged.
5. Export parseStoreResponse(raw: unknown): FredStore[] that calls normalizeStores and, when the result is empty, throws new FredApiError(502, 'FRED returned no stores for this API key.', 'no_stores'). This is the strict Test Connection variant: a 200 with zero parseable stores is an error, never "connected with no stores".
6. Update the file header comment to summarise: allowlisted base URL, fixed error messages with codes, 10s timeout, no redirects.

utils.ts (finding 4):
1. Remove the @neondatabase/serverless import and the hand-rolled claims transaction. Import withOrgContext from '../db/client' and read the tier with withOrgContext typed as an array of { plan_tier: string | null }, passing c.env.DATABASE_URL, orgId, and a synchronous callback returning the same single-statement tagged-template query that selects plan_tier from subscriptions for this org_id with LIMIT 1.
2. Resolve the tier through a deny-by-default allowlist implemented as a switch statement on the raw value (NOT a plain-object lookup: prototype keys such as 'constructor' would resolve truthy): 'pro' returns 'pro', 'enterprise' returns 'enterprise', 'paid' returns 'pro' (legacy v1 back-compat, same as match.ts), and every other value, including no row, null, empty string, 'free', unknown strings and case variants, returns the existing 403 JSON response with the unchanged message.
3. Replace the "verbatim copy of match.ts" comment with: deny-by-default allowlist; subscriptions.status is intentionally not consulted because match.ts gates on plan_tier only and the Stripe webhook resets plan_tier to 'free' when a subscription is deleted (parity with match.ts). Keep toBool and the exported signature untouched.

utils.test.ts: mock '../db/client' (withOrgContext as vi.fn) using the dead-stock-summary.test.ts pattern; build a minimal Hono app whose middleware sets orgId to 'org_test' and whose GET route awaits requireProTier(c), returns the Response when it is one, else returns JSON { tier }. Call app.request with env { DATABASE_URL: 'postgres://test' } cast to the Env type. Reset mocks in beforeEach.

fred-client.test.ts getStore tests: use vi.spyOn(globalThis, 'fetch') with mockResolvedValue / mockRejectedValue and vi.restoreAllMocks() in afterEach. Then GREEN: run tests until passing and commit `fix(quick-261216-jil): harden fred-client and deny-by-default requireProTier`.
  </action>
  <verify>
    <automated>cd apps/worker && npx vitest run src/__tests__/fred-client.test.ts src/__tests__/utils.test.ts && npx tsc --noEmit && test "$(grep -v '^\s*//' src/lib/fred-client.ts | grep -c 'res\.text()')" = "0" && test "$(grep -v '^\s*//' src/lib/utils.ts | grep -c 'set_config\|neon(')" = "0" && grep -q "redirect: 'manual'" src/lib/fred-client.ts && grep -q "AbortSignal.timeout" src/lib/fred-client.ts && grep -q "withOrgContext" src/lib/utils.ts</automated>
  </verify>
  <done>All new fred-client and utils tests pass alongside the 3 untouched normalizeStores tests; getStore validates the base URL before fetch, uses manual redirects and a 10s timeout, and never embeds the upstream body; parseStoreResponse rejects empty 200s with code 'no_stores'; requireProTier admits only pro/enterprise/paid via withOrgContext; tsc clean.</done>
</task>

<task type="auto" tdd="true">
  <name>Task 2: Bind org_id as AES-GCM AAD, loop-based base64 helpers, and a clear decrypt failure in fred-crypto</name>
  <files>apps/worker/src/lib/fred-crypto.ts, apps/worker/src/__tests__/fred-crypto.test.ts</files>
  <behavior>
    Existing 4 tests updated deliberately (signature change only): pass ORG = 'org_test' as the third argument of encryptApiKey and fourth of decryptApiKey; assertions unchanged. New tests:
    - AAD binding: encrypt with 'org_a', decrypt with 'org_b' -> rejects with an instance of FredKeyDecryptError and message matching /cannot be decrypted/
    - Tampered ciphertext (alter one base64 character of a valid ciphertext, keeping valid base64) -> rejects /cannot be decrypted/
    - Garbled base64 iv ('!!!not-base64') -> rejects /cannot be decrypted/
    - Wrong but well-formed KEK ('f'.repeat(64)) on decrypt -> rejects /cannot be decrypted/
    - Malformed KEK ('00') on decrypt -> rejects /64 hex/ (config error is NOT masked as a decrypt error)
    - Empty orgId ('') on encrypt -> rejects /orgId/
    - Large plaintext ('k'.repeat(300_000)) round-trips (regression for the spread-argument stack overflow)
  </behavior>
  <action>
RED first: update the 4 existing tests for the new orgId argument and add the new tests; run and confirm failures; commit `test(quick-261216-jil): add failing fred-crypto AAD + decrypt-error tests`. Then implement in fred-crypto.ts:
1. Add bytesToBase64(bytes: Uint8Array): string that builds the binary string with a plain indexed for-loop appending one String.fromCharCode(bytes[i]) per byte, then btoa. Add base64ToBytes(b64: string): Uint8Array that runs atob and fills a Uint8Array with charCodeAt in a loop. Replace both spread-argument conversions in encryptApiKey and both Uint8Array.from(atob(...)) conversions in decryptApiKey with these helpers.
2. Signatures become encryptApiKey(plaintext: string, hexKek: string, orgId: string) and decryptApiKey(ciphertext: string, iv: string, hexKek: string, orgId: string). Add a private orgAad(orgId) helper: if orgId is not a non-empty trimmed string throw new Error('orgId is required to bind the FRED key ciphertext to its org'); otherwise return new TextEncoder().encode(orgId). Pass additionalData: orgAad(orgId) in the AES-GCM params of BOTH encrypt and decrypt. Validate orgId before any crypto work.
3. Export class FredKeyDecryptError extends Error with name 'FredKeyDecryptError' and the fixed message 'Stored FRED key cannot be decrypted. Reconnect FRED Office to re-enter the API key.'. In decryptApiKey keep importKek (and the orgId check) OUTSIDE the try so a malformed KEK still throws the existing 64-hex config error; wrap base64ToBytes for iv and ciphertext, an iv-length check (must be 12 bytes), and crypto.subtle.decrypt in try/catch and throw FredKeyDecryptError on any failure, without including the underlying error message.
4. Update the header comment: ciphertext is bound to org_id via AES-GCM additional authenticated data, so a ciphertext copied to another org's row fails authentication; decrypt failures surface as FredKeyDecryptError (user action: reconnect).
GREEN: run until passing, commit `fix(quick-261216-jil): bind org_id as AES-GCM AAD and add FredKeyDecryptError`.
  </action>
  <verify>
    <automated>cd apps/worker && npx vitest run src/__tests__/fred-crypto.test.ts && npx tsc --noEmit && test "$(grep -v '^\s*//' src/lib/fred-crypto.ts | grep -c 'fromCharCode(\.\.\.')" = "0" && test "$(grep -c 'additionalData' src/lib/fred-crypto.ts)" -ge 2 && grep -q "export class FredKeyDecryptError" src/lib/fred-crypto.ts</automated>
  </verify>
  <done>fred-crypto tests (4 updated + 7 new) pass; encrypt/decrypt both use orgId as additionalData; cross-org, tampered, garbled and wrong-KEK decrypts throw FredKeyDecryptError; malformed KEK still throws the 64-hex error; 300k-char plaintext round-trips; tsc clean.</done>
</task>

<task type="auto">
  <name>Task 3: Revise migration 004 in place (idempotent convergence), document per-environment FRED_API_BASE_URL, and sync the pending 20-03 plan contract</name>
  <files>apps/worker/src/db/migrations/004-fred-integration.sql, apps/worker/wrangler.jsonc, apps/worker/.dev.vars.example, .planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md</files>
  <action>
Migration 004 (in-place edit is acceptable: hand-applied, no rows yet). Keep the existing header, RLS NOTE and fred_sync_jobs table unchanged except where listed:
1. Header: add a REVISION note stating quick 261216-jil changed base_url to nullable with no default (audit-only; requests use env FRED_API_BASE_URL), set the status default to 'disconnected', added kek_version, removed the redundant fred_connections org_id index, and schema-scoped the policy checks; and that a database which applied the original file must re-run the WHOLE file as neondb_owner in the NEON SQL editor, where the CONVERGENCE block is idempotent.
2. fred_connections: change the base_url line to a nullable TEXT column with no default and the comment "audit only: FRED environment the key was validated against; written from env FRED_API_BASE_URL; never used as a request target". Add kek_version INTEGER NOT NULL DEFAULT 1 directly after api_key_iv with a comment: identifies which KEK encrypted the row (enables KEK rotation); ciphertext is also bound to org_id as AES-GCM additional authenticated data, so rows cannot be copied across orgs. Change the status column default to 'disconnected', keeping the CHECK constraint.
3. Remove the index statement named idx_fred_connections_org (the UNIQUE constraint on org_id already provides that index). Keep idx_fred_sync_jobs_org and idx_fred_sync_jobs_active.
4. In the DO block, add AND schemaname = current_schema() to both pg_policies existence checks.
5. After the index statements and before the RLS section, add a commented CONVERGENCE block (for databases that applied the original 004) containing exactly: ALTER TABLE fred_connections ALTER COLUMN base_url DROP NOT NULL; then ALTER TABLE fred_connections ALTER COLUMN base_url DROP DEFAULT; then ALTER TABLE fred_connections ALTER COLUMN status SET DEFAULT 'disconnected'; then ALTER TABLE fred_connections ADD COLUMN IF NOT EXISTS kek_version INTEGER NOT NULL DEFAULT 1; then DROP INDEX IF EXISTS idx_fred_connections_org; Each is a no-op on a fresh install, so the whole file stays safe to re-run.

wrangler.jsonc (nit N1, adapted; see Finding verification table): keep the existing vars value unchanged. Replace the comment above "vars" with a per-environment contract: FRED_API_BASE_URL is environment-specific; the top-level value is what plain wrangler deploy, wrangler dev and the vitest pool use; it is QAT today because FRED has issued QAT access only and the production URL is confirmed at GA; at GA add an env block that redeclares vars.FRED_API_BASE_URL (wrangler vars are not inherited by named environments) and sets name explicitly to the current worker name (otherwise wrangler deploys a separate worker suffixed with the env name), then switch the deploy script to pass that env; any value must be an https fred.com.au host or getStore fails closed via assertFredBaseUrl. The file must remain valid JSONC.

.dev.vars.example: append a FRED section with FRED_API_BASE_URL set to the QAT URL already used in wrangler.jsonc (comment: per-environment override for local dev; must be an https fred.com.au host) and an empty FRED_ENCRYPTION_KEY= placeholder (comment: 64 hex chars, generate with openssl rand -hex 32; never reuse the production KEK). Do not touch .dev.vars.

20-03-PLAN.md contract sync (scoped Edit calls only, never a whole-file Write):
- In the interfaces block, change the encryptApiKey line to encryptApiKey(plaintext, hexKek, orgId) with a note that orgId is bound as AES-GCM AAD (quick 261216-jil) and that decryptApiKey(ciphertext, iv, hexKek, orgId) throws FredKeyDecryptError on failure.
- Extend the getStore/FredApiError line: FredApiError now carries code (FredErrorCode: 'unauthorized' for upstream 401/403, 'rate_limited', 'upstream', 'timeout', 'network', 'invalid_base_url', 'bad_response', 'unexpected_response', 'no_stores'); a two-argument constructor derives code from status; baseUrl is validated against the https fred.com.au allowlist; pass c.env.FRED_API_BASE_URL only.
- Extend the normalizeStores line: it now unwraps stores/data envelopes; parseStoreResponse(raw) is the strict variant throwing code 'no_stores'.
- Extend the fred_connections line: kek_version INTEGER NOT NULL DEFAULT 1, base_url nullable (write c.env.FRED_API_BASE_URL for audit), status default 'disconnected'.
- In connect step 5, change the text "catch FredApiError status 401" to "catch FredApiError with code 'unauthorized' (upstream 401 or 403)".
- In connect step 7, change the encryptApiKey call to pass orgId as the third argument after c.env.FRED_ENCRYPTION_KEY.
Leave every other part of 20-03-PLAN.md unchanged. Commit `chore(quick-261216-jil): revise migration 004, document per-env FRED base URL, sync 20-03 contract`.
  </action>
  <verify>
    <automated>cd apps/worker && M=src/db/migrations/004-fred-integration.sql && test "$(grep -v '^\s*--' $M | grep -c "CREATE INDEX IF NOT EXISTS idx_fred_connections_org")" = "0" && test "$(grep -v '^\s*--' $M | grep -c "DEFAULT 'connected'")" = "0" && test "$(grep -v '^\s*--' $M | grep -c "DEFAULT 'https://api-qat")" = "0" && grep -q "kek_version INTEGER NOT NULL DEFAULT 1" $M && test "$(grep -c "schemaname = current_schema()" $M)" -ge 2 && grep -q "DROP INDEX IF EXISTS idx_fred_connections_org" $M && grep -q "SET DEFAULT 'disconnected'" $M && grep -q "FRED_API_BASE_URL" .dev.vars.example && grep -q "FRED_ENCRYPTION_KEY, orgId)" ../../.planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md && grep -q "code 'unauthorized'" ../../.planning/phases/20-fred-connection-encrypted-key-storage/20-03-PLAN.md && npx vitest run</automated>
  </verify>
  <done>Migration 004 reflects every nit and remains idempotent with a convergence block; wrangler.jsonc documents the per-environment contract and still parses (full vitest suite, which loads it, passes); .dev.vars.example lists both FRED vars; 20-03-PLAN.md interfaces and steps 5/7 match the new library contracts.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| Worker -> FRED Office API | Outbound request carrying the customer's FredApiKey; response body is untrusted |
| NEON fred_connections row -> Worker decrypt | Stored ciphertext could be swapped, corrupted or copied across orgs |
| Clerk JWT org -> FRED routes | Tier privilege boundary enforced server-side by requireProTier |
| Worker config (vars) -> fred-client | FRED_API_BASE_URL is operator-supplied configuration |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-Q261216-01 | Information Disclosure | fred-client getStore base URL | high | mitigate | assertFredBaseUrl (https, fred.com.au label-suffix, no userinfo/port/query) runs before fetch; tests assert fetch is never called for disallowed hosts |
| T-Q261216-02 | Information Disclosure | fred-client redirect handling | high | mitigate | redirect: 'manual' so FredApiKey is never forwarded to a redirect target; 3xx maps to 'unexpected_response' (tested) |
| T-Q261216-03 | Information Disclosure | FredApiError messages | medium | mitigate | Fixed per-status messages; upstream body never read on non-OK; test asserts mocked body absent from message |
| T-Q261216-04 | Denial of Service | getStore hung upstream | medium | mitigate | AbortSignal.timeout(10_000) mapped to code 'timeout' (504) |
| T-Q261216-05 | Elevation of Privilege | requireProTier | high | mitigate | Switch-based allowlist (pro/enterprise/paid); null/unknown/case-variant/prototype-key tiers get 403 (tested) |
| T-Q261216-06 | Tampering | fred_connections ciphertext cross-org copy | medium | mitigate | org_id bound as AES-GCM additionalData on encrypt and decrypt; cross-org decrypt test fails with FredKeyDecryptError |
| T-Q261216-07 | Information Disclosure | decryptApiKey errors | low | mitigate | FredKeyDecryptError with a fixed message, underlying error text not propagated |
| T-Q261216-08 | Denial of Service | base64 conversion of large buffers | low | mitigate | Loop-based helpers; 300k-char round-trip test |
| T-Q261216-09 | Tampering | FRED_API_BASE_URL fixed to QAT in config | low | accept | Production URL not issued until FRED GA; documented per-env override contract in wrangler.jsonc; allowlist fails closed on any non-FRED value; GA follow-up recorded in SUMMARY |
</threat_model>

<verification>
From apps/worker:
- `npx vitest run` — full worker suite green (includes fred-client, fred-crypto, new utils tests and all pre-existing suites).
- `npx tsc --noEmit` — clean.
- Count check: fred-client.test.ts still contains the 3 original normalizeStores tests unchanged; fred-crypto.test.ts contains the 4 original tests (orgId argument added) plus 7 new.
</verification>

<success_criteria>
- All 8 verified findings addressed in code/config/migration as specified, with N1 adapted (documented contract + fail-closed allowlist) for the stated missing-information reason.
- Every change covered by an automated test or grep gate; full suite and typecheck pass.
- 20-03-PLAN.md interfaces and connect steps 5 and 7 reflect the new signatures, so Phase 20 Plan 03 executes against accurate contracts.
</success_criteria>

<output>
Create `.planning/quick/261216-jil-fix-phase-20-code-review-findings-ssrf-e/261216-jil-SUMMARY.md` when done. It MUST include:
- A "Manual step required" section: re-run the whole revised migration 004 as neondb_owner in the NEON SQL editor (copy the user_setup instructions and the verification query).
- A "Follow-ups" section: at FRED GA, add a production env block for FRED_API_BASE_URL per the wrangler.jsonc comment and switch the deploy script.
- The decision that requireProTier deliberately does not check subscriptions.status (parity with match.ts).
</output>
