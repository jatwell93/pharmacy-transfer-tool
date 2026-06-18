# Phase 20: FRED Connection + Encrypted Key Storage — Research

**Researched:** 2026-06-18
**Domain:** AES-256-GCM key encryption (Web Crypto), NEON RLS table design, FRED /store endpoint, Cloudflare Worker tier-gating, Free-tier teaser, Settings page scaffold
**Confidence:** HIGH

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**D-01:** FRED connection lives under Settings. Enable the currently-disabled `Settings` nav item (`AppShell.tsx:84`) and add a FRED Office connection section there.

**D-02:** After Test Connection, FRED store numbers are auto-matched to existing store cards by `storeNumber`, all covered stores selected (checked) by default; user can toggle off.

**D-03:** When a FRED key covers a store number with no matching app store card, auto-create an app store for it on connect (named by store number e.g. "Store 4503", editable later). Appears in store grid immediately, checked and ready to sync.

**D-04:** Test-before-save. API key persisted (encrypted) only after a successful live `/store` test against QAT. Failed test surfaces clear error and stores nothing.

**D-05:** Connection status states: Connected / Failed / Disconnected, plus a last-synced timestamp field (populated by later phases; field/display established here).

**D-06:** Disconnect removes stored key + connection row but leaves previously-synced dead_stock/rou_data in place. After disconnect, status resets to Disconnected.

**D-07:** Rotate (replace key) requires a fresh successful Test Connection before new ciphertext overwrites old key (same test-before-save guarantee).

**D-08:** Free-tier locked state reuses the existing Ethical Exchange teaser/upgrade pattern. Connection API routes must independently return 403 for Free-tier JWTs (server-side enforcement, not client-only).

### Claude's Discretion

- Exact copy/wording of status messages, teaser, and error strings
- Visual layout of the Settings page shell and the FRED section within it
- Whether the store toggle list and the existing store grid are one combined view or two (as long as D-02/D-03 behavior holds)
- Form/field-level validation details beyond the test-before-save contract

### Deferred Ideas (OUT OF SCOPE)

- Per-store vs per-org FRED key scope: open question, validate with live QAT key during execution
- ROU window selector (3/6/12 months) — Phase 21/23 (column may be created in migration, selector UI is later)
- Connection health re-validation on page load (catch expired/revoked keys) — differentiator, not Phase 20
- Production FRED base URL cutover — QAT only for v1.3
- `isRanged` for FRED-sourced rows — deferred to FRED-F04
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| FRED-01 | User can enter a FRED Office API key, stored AES-256-GCM encrypted per-org in NEON — never persisted or logged in plaintext | Web Crypto `crypto.subtle` AES-GCM pattern confirmed native in Workers; `fred_connections` table DDL with `api_key_encrypted TEXT` + `api_key_iv TEXT` columns |
| FRED-02 | User can test the connection via synchronous `/store` endpoint and see status (connected / failed / last-synced) | FRED `/fred-office/store` confirmed synchronous (no poll loop); status enum (Connected/Failed/Disconnected) in `fred_connections.status`; last_synced_at column in schema |
| FRED-03 | User can see store numbers a key covers and select which stores to sync | `/store` response returns store identifiers; `selected_stores TEXT[]` column in `fred_connections`; auto-match to `stores.store_number`; auto-create new stores row for unmatched numbers |
| FRED-04 | User can disconnect or rotate (replace) the stored FRED API key | DELETE route removes connection row (leaves dead_stock/rou_data intact); rotate path = test-before-save then UPSERT fred_connections |
| FRED-13 | FRED API endpoints gated server-side on `usage.plan_tier` (Pro/Enterprise only) | Exact tier-gate pattern confirmed from `match.ts:66` — reads `subscriptions.plan_tier` via direct `neon().transaction()` then returns 403 for `'free'` |
| FRED-14 | Free-tier users see a locked "Connect FRED" teaser with upgrade CTA | Existing `MatchPage.ee-gate.test.tsx` pattern confirms: `plan_tier === 'free'` renders teaser + upgrade button; Pro renders full form |
</phase_requirements>

---

## Summary

Phase 20 delivers the credential foundation that all subsequent FRED phases depend on. There are no novel architecture decisions to make: every pattern has a direct analogue already shipped in the codebase. The encryption pattern (Web Crypto AES-GCM) is Workers-native with no npm packages. The NEON table design mirrors dead_stock/rou_data RLS conventions exactly. The tier gate follows the `match.ts` subscriptions query pattern. The Free-tier teaser reuses the Ethical Exchange gate pattern from `MatchPage`.

The primary PLAN-relevant unknowns resolved by this research:

1. **AES-256-GCM implementation in Workers** is a direct Web Crypto API call: `crypto.subtle.importKey` + `encrypt`/`decrypt` with `{ name: 'AES-GCM', iv }`. Both ciphertext and IV stored as base64 TEXT (not BYTEA) for simpler NEON HTTP driver round-tripping. The KEK is provisioned via `wrangler secret put FRED_ENCRYPTION_KEY` as a 64-char hex string.

2. **FRED `/store` response shape** is NOT fully documented in the API doc hub — the endpoint is confirmed synchronous and returns store-level data, but the exact field names (storeNumber, storeName, etc.) must be validated against a live QAT key during execution. The D-02/D-03 store-matching logic is designed around `storeNumber` (string) as the join key, which is consistent with how the existing `stores.store_number` column was defined.

3. **RLS isolation** for `fred_connections` follows the exact same policy template as all existing tables: `org_id = (current_setting('request.jwt.claims', true)::json->>'org_id')` via `withOrgContext`. Run as `neondb_owner` in NEON SQL editor (pharmiq_app has no DDL rights).

4. **403 tier gate** reads `plan_tier` from `subscriptions` using the same two-statement `neon().transaction()` pattern already in `match.ts:63-66`. FRED connection routes must replicate this exactly, not use a simplified path.

5. **toBool is not yet a shared utility** — it is currently inlined in `scorecard.ts:17` and `dead-stock-summary.ts:17` as `const toBool = (v: unknown) => v === true || v === 'true'`. Phase 20 must extract it to `apps/worker/src/lib/utils.ts` (new file) before writing any FRED code that reads NEON boolean columns.

**Primary recommendation:** Build in this order — (1) migration 004 DDL, (2) toBool shared utility, (3) `fred-crypto.ts`, (4) `fred-client.ts` with `getStore` only, (5) `fred-connection.ts` routes, (6) types.ts + index.ts wiring, (7) `SettingsPage.tsx` + `FredConnectionPanel.tsx`.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| API key encryption/decryption | API / Backend (Worker) | — | Crypto must happen server-side; KEK lives in Worker Secret, never exposed to browser |
| FRED /store Test Connection | API / Backend (Worker) | — | FRED key must not be sent to frontend; Worker proxies the call |
| Store number auto-match + auto-create | API / Backend (Worker) | Browser (display) | Logic runs in route handler; result returned to frontend for display |
| fred_connections persistence | Database / Storage (NEON) | — | Encrypted credentials belong in the strongly-consistent org-scoped store |
| Connection status display | Browser / Client (React) | — | Display only; status read from GET /fred/status response |
| Free-tier teaser rendering | Browser / Client (React) | — | Presentational gate; backed by server-side 403 on all API routes |
| Server-side tier enforcement | API / Backend (Worker) | — | Client gate is UX only; Worker reads plan_tier from subscriptions |
| Settings nav enabling | Browser / Client (React) | — | AppShell.tsx:84 disabled={true} → disabled={false}, add /settings route |

---

## Standard Stack

### Core (no new packages)

| Component | Version | Purpose | Source |
|-----------|---------|---------|--------|
| `crypto.subtle` (Web Crypto) | Workers-native | AES-256-GCM encrypt/decrypt | [VERIFIED: existing codebase + Cloudflare docs] |
| `@neondatabase/serverless` | Existing | NEON HTTP driver + `withOrgContext` | [VERIFIED: apps/worker/package.json] |
| `hono` | Existing 4.x | Route handler for `fred-connection.ts` | [VERIFIED: apps/worker/src/index.ts] |
| `@hono/clerk-auth` | Existing | JWT verification middleware (clerkAuth + requireOrg) | [VERIFIED: apps/worker/src/middleware/auth.ts] |
| React + Vite | Existing 19.x | SettingsPage.tsx + FredConnectionPanel.tsx | [VERIFIED: apps/web/package.json] |
| `react-router` | Existing | /settings route registration in App.tsx | [VERIFIED: apps/web/src/App.tsx] |
| Tailwind CSS | Existing 4.x | Styling — same CSS custom properties as all other pages | [VERIFIED: existing components] |

### New Items (not packages — env + files)

| Item | Type | Purpose |
|------|------|---------|
| `FRED_ENCRYPTION_KEY` | Worker Secret (`wrangler secret put`) | 256-bit KEK for AES-GCM; 64-char hex string |
| `FRED_API_BASE_URL` | Worker env var (`wrangler.jsonc [vars]`) | QAT base URL; swappable per environment |

### Alternatives Considered

| Standard | Alternative | Why Standard Wins |
|----------|-------------|-------------------|
| `crypto.subtle` (native) | `node:crypto` or `webcrypto` npm packages | Workers runtime provides `crypto.subtle` globally; no package needed |
| TEXT columns for ciphertext + IV | BYTEA | NEON HTTP driver returns BYTEA as escaped binary strings that need extra parsing; TEXT (base64) round-trips cleanly through the HTTP driver |
| Separate `fred-crypto.ts` lib file | Inline in route handler | Isolation enables unit testing without a live Worker context |

**Installation:** No new npm packages for Phase 20. Provision the Worker Secret manually:

```powershell
wrangler secret put FRED_ENCRYPTION_KEY
# Paste a 64-character hex string (256-bit key) when prompted
```

---

## Architecture Patterns

### System Architecture Diagram

```
Browser (React)
   |
   |-- GET /settings --> SettingsPage.tsx
   |                     └── FredConnectionPanel.tsx
   |                         ├── [Free] upgrade teaser (plan_tier='free')
   |                         └── [Pro/Enterprise] FRED connection form
   |
   |-- POST /api/fred/connect { apiKey } --> Worker: fred-connection.ts
   |   1. clerkAuth + requireOrg middleware (orgId from JWT)
   |   2. Tier gate: read subscriptions.plan_tier via neon().transaction()
   |   3. If free → 403
   |   4. Call FRED GET /fred-office/store with FredApiKey header
   |   5. If 401/error → return { error } (nothing stored)
   |   6. If 200 → encrypt apiKey with AES-GCM (FRED_ENCRYPTION_KEY KEK)
   |   7. UPSERT fred_connections (ciphertext, IV, base_url, selected_stores, status='connected')
   |   8. GET or create stores rows for each storeNumber returned
   |   9. Return { status, stores: [{ storeNumber, storeName, matched, storeId }] }
   |
   |-- GET /api/fred/status --> Worker: fred-connection.ts
   |   1. Auth + tier gate
   |   2. SELECT from fred_connections WHERE org_id = $orgId
   |   3. Return { status, selectedStores, lastSyncedAt, connectedAt }
   |
   |-- DELETE /api/fred/disconnect --> Worker: fred-connection.ts
   |   1. Auth + tier gate
   |   2. DELETE FROM fred_connections WHERE org_id = $orgId
   |   3. (dead_stock / rou_data rows untouched — D-06)
   |   4. Return { status: 'disconnected' }
   |
   |-- POST /api/fred/connect (rotate) --> same as connect, UPSERT overwrites ciphertext
   |
   └── NEON Postgres
       ├── fred_connections (org-scoped, RLS, encrypted key)
       └── fred_sync_jobs   (DDL only in this phase, used in Phase 22)
```

### Recommended Project Structure (new files only)

```
apps/worker/src/
├── lib/
│   ├── fred-crypto.ts       # encryptApiKey, decryptApiKey (AES-GCM)
│   ├── fred-client.ts       # getStore (sync; Test Connection only in Phase 20)
│   └── utils.ts             # toBool shared utility (extracted from scorecard.ts + dead-stock-summary.ts)
├── routes/
│   └── fred-connection.ts   # POST /fred/connect, GET /fred/status, DELETE /fred/disconnect
└── db/migrations/
    └── 004-fred-integration.sql  # fred_connections + fred_sync_jobs DDL + RLS

apps/web/src/
├── pages/
│   └── SettingsPage.tsx     # Settings shell (nav already has the slot)
└── components/
    └── FredConnectionPanel.tsx  # API key form, store picker, status, teaser
```

**Modified files:**

| File | Change |
|------|--------|
| `apps/worker/src/types.ts` | Add `FRED_ENCRYPTION_KEY: string` and `FRED_API_BASE_URL: string` to Env |
| `apps/worker/src/index.ts` | Import and mount `fredConnectionRoute` under `/api` |
| `apps/web/src/App.tsx` | Add `<Route path="/settings" element={<ProtectedRoute requireOrg={true}><SettingsPage /></ProtectedRoute>} />` |
| `apps/web/src/components/AppShell.tsx` | Line 84: `disabled={true}` → `disabled={false}`, add `href="/settings"` to Settings NavItem |
| `wrangler.jsonc` | Add `FRED_API_BASE_URL` to `[vars]`; add `FRED_ENCRYPTION_KEY` to `[[secrets]]` reference |

---

### Pattern 1: AES-256-GCM Encrypt/Decrypt via Web Crypto

**What:** Encrypt the plaintext FRED API key before writing to NEON. Decrypt in the Worker before each FRED call. IV stored alongside ciphertext (both as base64 TEXT).

**When to use:** Every write to `fred_connections.api_key_encrypted`. Every FRED API call that needs the decrypted key.

```typescript
// Source: Cloudflare Workers Web Crypto docs + STACK.md verified pattern
// File: apps/worker/src/lib/fred-crypto.ts

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

async function importKek(hexKek: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    hexToBytes(hexKek),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptApiKey(
  plaintext: string,
  hexKek: string,
): Promise<{ ciphertext: string; iv: string }> {
  const kek = await importKek(hexKek);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    kek,
    new TextEncoder().encode(plaintext),
  );
  return {
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertextBuf))),
    iv: btoa(String.fromCharCode(...iv)),
  };
}

export async function decryptApiKey(
  ciphertext: string,
  iv: string,
  hexKek: string,
): Promise<string> {
  const kek = await importKek(hexKek);
  const ivBytes = Uint8Array.from(atob(iv), (c) => c.charCodeAt(0));
  const ctBytes = Uint8Array.from(atob(ciphertext), (c) => c.charCodeAt(0));
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, kek, ctBytes);
  return new TextDecoder().decode(plainBuf);
}
```

**Critical note:** `btoa`/`atob` are available in Workers. This produces TEXT output suitable for NEON `TEXT` columns — no BYTEA serialization issues.

---

### Pattern 2: FRED /store Synchronous Call (Test Connection)

**What:** A single GET call with the `FredApiKey` header. No async polling — the /store endpoint is documented as synchronous.

**When to use:** On POST /fred/connect before encrypting and saving the key (D-04).

```typescript
// Source: FRED API doc hub (https://jatwell93.github.io/api-docs/llm-context/fred-api/)
// File: apps/worker/src/lib/fred-client.ts

export class FredApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'FredApiError';
  }
}

export async function getStore(
  apiKey: string,
  baseUrl: string,
): Promise<unknown> {
  // NOTE: The exact /store response shape is UNCONFIRMED — validate against live QAT key
  // during execution. Confirmed: returns store-level data synchronously (no polling).
  // Expected fields: storeNumber (string), possibly storeName (string).
  const res = await fetch(`${baseUrl}/fred-office/store`, {
    headers: { FredApiKey: apiKey, Accept: 'application/json' },
  });
  if (res.status === 401) throw new FredApiError(401, 'Invalid FRED API key');
  if (!res.ok) throw new FredApiError(res.status, await res.text());
  return res.json();
}
```

**Open question (validate during execution):** The exact fields returned by `/store` are not in the API documentation. Specifically: does it return one object or an array? Does it include `storeName`? Does one key cover multiple stores (per-org) or only one store (per-store)? This affects the store-matching logic in the connect handler. The `selected_stores TEXT[]` schema handles both models.

---

### Pattern 3: NEON Migration DDL (Migration 004)

**What:** Two new tables following the exact RLS + `pharmiq_app` grant pattern of all existing tables. Run as `neondb_owner` via NEON SQL editor. `pharmiq_app` has no DDL rights.

**Critical:** `api_key_encrypted` and `api_key_iv` use `TEXT` (not `BYTEA`) because the NEON HTTP driver returns BYTEA as escaped binary strings that require extra parsing. Base64 TEXT round-trips cleanly.

```sql
-- File: apps/worker/src/db/migrations/004-fred-integration.sql
-- Run as neondb_owner via NEON SQL editor. Safe to re-run (IF NOT EXISTS guards).
-- DO NOT run via DATABASE_URL (pharmiq_app has no DDL rights).

CREATE TABLE IF NOT EXISTS fred_connections (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id              TEXT        NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE UNIQUE,
  api_key_encrypted   TEXT        NOT NULL,         -- AES-256-GCM ciphertext (base64)
  api_key_iv          TEXT        NOT NULL,         -- 12-byte GCM IV (base64)
  base_url            TEXT        NOT NULL DEFAULT 'https://api-qat.fred.com.au/apis/v1.2',
  selected_stores     TEXT[]      NOT NULL DEFAULT '{}',  -- FRED storeNumbers chosen by user
  rou_months          INTEGER     NOT NULL DEFAULT 12,     -- Phase 21/23 selector; column created here
  status              TEXT        NOT NULL DEFAULT 'connected'
                                  CHECK (status IN ('connected','failed','disconnected')),
  last_synced_at      TIMESTAMPTZ,                  -- populated by Phase 22
  connected_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fred_sync_jobs (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          TEXT        NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending','running','done','error')),
  stores_total    INTEGER     NOT NULL DEFAULT 0,
  stores_done     INTEGER     NOT NULL DEFAULT 0,
  store_ids       TEXT[]      NOT NULL DEFAULT '{}',
  current_store   TEXT,
  rou_months      INTEGER     NOT NULL DEFAULT 12,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_fred_connections_org ON fred_connections(org_id);
CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_org   ON fred_sync_jobs(org_id);
CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_active
  ON fred_sync_jobs(org_id, status, created_at DESC);

-- RLS
ALTER TABLE fred_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   FORCE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_connections') THEN
    CREATE POLICY org_isolation ON fred_connections FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_sync_jobs') THEN
    CREATE POLICY org_isolation ON fred_sync_jobs FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON fred_connections TO pharmiq_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fred_sync_jobs   TO pharmiq_app;
```

---

### Pattern 4: Tier Gate (403 for Free JWTs)

**What:** Read `plan_tier` from `subscriptions` using the same pattern as `match.ts:63-66`. FRED routes must independently enforce this — the frontend teaser is UX only.

**When to use:** First step in POST /fred/connect, POST /fred/disconnect, DELETE /fred/disconnect (all mutating routes). GET /fred/status may also gate or return a safe "not connected" response for Free users.

```typescript
// Source: apps/worker/src/routes/match.ts:63-70 (VERIFIED — direct inspection)
// Replicate exactly in fred-connection.ts

const sql = neon(c.env.DATABASE_URL);
const claims = JSON.stringify({ org_id: orgId });
const planResults = await sql.transaction((tx) => [
  tx`SELECT set_config('request.jwt.claims', ${claims}, true)`,
  tx`SELECT plan_tier FROM subscriptions WHERE org_id = ${orgId} LIMIT 1`,
]);
const rawTier = (planResults[1] as Array<{ plan_tier: string }>)[0]?.plan_tier ?? 'free';
const planTier = rawTier === 'paid' ? 'pro' : rawTier; // backward compat
if (planTier === 'free') {
  return c.json({ error: 'FRED API integration requires Pro or Enterprise plan.' }, 403);
}
```

---

### Pattern 5: withOrgContext for fred_connections Reads/Writes

**What:** All fred_connections reads and writes use `withOrgContext`. The synchronous single-expression callback constraint applies.

**When to use:** Every DB operation in `fred-connection.ts`.

```typescript
// Source: apps/worker/src/db/client.ts (VERIFIED — direct inspection)
// Constraint: callback MUST be synchronous, return exactly one tx`...` expression.

// Read connection status
const rows = await withOrgContext<Array<{ status: string; selected_stores: string[]; last_synced_at: string | null }>>(
  c.env.DATABASE_URL,
  orgId,
  (tx) => tx`SELECT status, selected_stores, last_synced_at, connected_at FROM fred_connections WHERE org_id = ${orgId}`,
);

// UPSERT connection (on connect or rotate)
await withOrgContext<void>(
  c.env.DATABASE_URL,
  orgId,
  (tx) => tx`
    INSERT INTO fred_connections (org_id, api_key_encrypted, api_key_iv, base_url, selected_stores, status)
    VALUES (${orgId}, ${ciphertext}, ${iv}, ${baseUrl}, ${selectedStores}, 'connected')
    ON CONFLICT (org_id) DO UPDATE SET
      api_key_encrypted = EXCLUDED.api_key_encrypted,
      api_key_iv        = EXCLUDED.api_key_iv,
      base_url          = EXCLUDED.base_url,
      selected_stores   = EXCLUDED.selected_stores,
      status            = 'connected',
      updated_at        = now()
  `,
);

// DELETE (disconnect — D-06: leaves dead_stock/rou_data untouched)
await withOrgContext<void>(
  c.env.DATABASE_URL,
  orgId,
  (tx) => tx`DELETE FROM fred_connections WHERE org_id = ${orgId}`,
);
```

---

### Pattern 6: Free-Tier Teaser (FredConnectionPanel)

**What:** When `plan_tier === 'free'`, render the upgrade teaser instead of the connection form. Reuse the exact Ethical Exchange teaser pattern from `MatchPage.tsx`.

**When to use:** `FredConnectionPanel.tsx` renders based on `usage.plan_tier` from `useUsage()` hook.

```tsx
// Source: apps/web/src/pages/MatchPage.tsx EE section + MatchPage.ee-gate.test.tsx (VERIFIED)
// The teaser must include:
// - A heading explaining the feature is locked
// - "Upgrade to Pro to unlock this feature" text (matches test assertion)
// - An "Upgrade to Pro" button (calls billing create-checkout)
// - The Lock icon from lucide-react (already imported in MatchPage)

{usage?.plan_tier === 'free' ? (
  <div>
    {/* Teaser — upgrade CTA matching EE pattern */}
    <Lock size={24} />
    <p>Upgrade to Pro to unlock this feature</p>
    <button onClick={handleUpgrade}>Upgrade to Pro</button>
  </div>
) : (
  <FredConnectionForm ... />
)}
```

---

### Pattern 7: Store Auto-Match + Auto-Create (D-02/D-03)

**What:** After a successful `/store` test, match returned storeNumbers against `stores.store_number` for the org. Create new store rows for unmatched numbers.

**When to use:** In POST /fred/connect route, after FRED /store succeeds and before encrypting/saving the key.

```typescript
// Multiple withOrgContext calls (sequential, not combined — synchronous-tx constraint)

// Step 1: Fetch existing stores for the org
const existingStores = await withOrgContext<Array<{ id: string; name: string; store_number: string | null }>>(
  dbUrl, orgId,
  (tx) => tx`SELECT id, name, store_number FROM stores WHERE org_id = ${orgId}`,
);

// Step 2: For each FRED storeNumber with no matching app store — auto-create
// (One withOrgContext call per new store — synchronous constraint means no UNNEST for this case)
for (const storeNumber of unmatchedStoreNumbers) {
  await withOrgContext<void>(
    dbUrl, orgId,
    (tx) => tx`
      INSERT INTO stores (org_id, name, store_number)
      VALUES (${orgId}, ${'Store ' + storeNumber}, ${storeNumber})
      ON CONFLICT (org_id, name) DO NOTHING
    `,
  );
}
```

---

### Pattern 8: toBool Shared Utility (Pitfall 13 Prevention)

**What:** Extract `toBool` from the two inline definitions into a shared `utils.ts`. All NEON boolean reads in FRED code must use this.

**Why:** `Boolean("false") === true` — NEON HTTP driver serialises SQL `false` as the string `"false"`. This is a known production bug (Phase 19). `fred_connections` has a `status` TEXT column (not boolean), so Phase 20 itself has no boolean columns to read back. However, future phases will — and extracting `toBool` now creates the canonical import path.

```typescript
// File: apps/worker/src/lib/utils.ts (NEW)
// Source: apps/worker/src/routes/scorecard.ts:17 and dead-stock-summary.ts:17 (VERIFIED)
// Identical definition in both; extract to shared module.

export const toBool = (v: unknown): boolean => v === true || v === 'true';
```

Update `scorecard.ts` and `dead-stock-summary.ts` to import from `../lib/utils` instead of inline definition.

---

### Anti-Patterns to Avoid

- **Plaintext key in NEON:** Never store the raw `FredApiKey` string. Must be `encryptApiKey()` before any DB write. No acceptable temporary plaintext period.
- **orgId from request body:** Always `c.get('orgId')` (from Clerk JWT via `requireOrg` middleware). Never from request body.
- **FRED_ENCRYPTION_KEY in wrangler.jsonc:** Must be a `wrangler secret put` secret, not a plain `[vars]` entry. Worker Secret ensures it does not appear in source control or NEON query logs.
- **BYTEA columns for ciphertext/IV:** Use `TEXT` (base64). NEON HTTP driver returns BYTEA as escaped binary that needs special parsing.
- **Logging the API key:** Log only `apiKey.substring(0, 6) + '...'` for diagnostics. Never log the full value.
- **Single withOrgContext spanning multiple SQL operations:** The NEON HTTP driver requires one `tx\`...\`` expression per `withOrgContext` call. Multiple DB writes = multiple `withOrgContext` calls.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Symmetric encryption | Custom XOR or weak cipher | `crypto.subtle` AES-GCM (Workers-native) | AES-GCM provides authenticated encryption; prevents ciphertext tampering |
| RLS enforcement | Application-level WHERE clauses only | NEON RLS policy + `withOrgContext` | Defence-in-depth; DB rejects cross-org reads even if Worker has a bug |
| Tier gate UI | Custom billing logic | Read `usage.plan_tier` from `useUsage()` hook (already exists) | Plan limits and tier logic are already centralised |

**Key insight:** Every building block needed for Phase 20 exists already in the codebase — the work is assembly and wiring, not invention.

---

## Common Pitfalls

### Pitfall 1: Plaintext FRED Key Written to NEON (Pitfall 10 from PITFALLS.md)

**What goes wrong:** Raw `FredApiKey` stored in NEON column. Anyone with `DATABASE_URL` access has full read access to pharmacy sales, stock, and patient data.

**Why it happens:** Encrypt step skipped during rapid prototyping; "will add encryption later."

**How to avoid:** Encryption is step 1 of the connect route. Run `encryptApiKey()` before `withOrgContext` INSERT. Test: read the raw NEON column after save and confirm it is not a recognisable string.

**Warning signs:** `api_key_encrypted` column contains a value starting with a UUID, alphanumeric string, or any human-readable token.

---

### Pitfall 2: Cross-Org RLS Bypass (Pitfall 11 from PITFALLS.md)

**What goes wrong:** Org A's JWT retrieves Org B's encrypted FRED key.

**Why it happens:** RLS not enabled on `fred_connections`, or policy references wrong claim path.

**How to avoid:** Migration 004 must include `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, and the `org_isolation` policy. Run migration as `neondb_owner`. Test with a second org's seed row.

**Warning signs:** `FORCE ROW LEVEL SECURITY` missing from DDL; policy uses `current_user` instead of `current_setting('request.jwt.claims', ...)`.

---

### Pitfall 3: toBool Trap on New Boolean Columns (Pitfall 13 from PITFALLS.md)

**What goes wrong:** Any new NEON boolean column read back with `Boolean(row.col)` returns `true` even when the stored value is `false`.

**Why it happens:** NEON HTTP driver serialises SQL `false` as the string `"false"`. `Boolean("false") === true`.

**How to avoid:** Phase 20 has no boolean columns in `fred_connections` (status is TEXT; no boolean fields). However: (a) extract `toBool` to `utils.ts` before writing any FRED code so the pattern is available for Phase 21+; (b) search-verify no `Boolean()` or `!!` on NEON row fields before the phase closes.

---

### Pitfall 4: Hardcoded QAT URL as String Literal (Pitfall 12 from PITFALLS.md)

**What goes wrong:** `'https://api-qat.fred.com.au/apis/v1.2'` appears as a string literal in Worker source code. Production deployment continues hitting QAT.

**How to avoid:** Add `FRED_API_BASE_URL` to `wrangler.jsonc [vars]` and `types.ts Env`. `fred-client.ts` always reads from `c.env.FRED_API_BASE_URL`. The DDL includes a `base_url` column defaulting to the QAT URL — this provides a per-org override path for future use.

---

### Pitfall 5: Async in withOrgContext Callback (Pitfall 16 from PITFALLS.md)

**What goes wrong:** `async (tx) => { await something(); return tx\`...\`; }` — the callback returns a Promise, not a query. The RLS set_config and the query are silently decoupled.

**How to avoid:** The callback signature is `(tx) => tx\`...\`` — a synchronous single-expression arrow returning one tagged template. Do ALL async work (FRED API call, encryption) before calling `withOrgContext`. The `withOrgContext` block is DB-only.

---

### Pitfall 6: Disconnect Deleting Live Data (D-06 Violation)

**What goes wrong:** `DELETE /fred/disconnect` also deletes `dead_stock` and `rou_data` rows for the org.

**How to avoid:** Disconnect route deletes only from `fred_connections`. The dead_stock and rou_data rows from prior FRED syncs become indistinguishable from manual upload data — they persist as the last known snapshot (D-06 intent).

---

## Code Examples

### Route Structure (fred-connection.ts)

```typescript
// Source: apps/worker/src/routes/upload.ts + match.ts pattern (VERIFIED)
import { Hono } from 'hono';
import { neon } from '@neondatabase/serverless';
import type { Env, Variables } from '../types';
import { withOrgContext } from '../db/client';
import { encryptApiKey, decryptApiKey } from '../lib/fred-crypto';
import { getStore, FredApiError } from '../lib/fred-client';

const fredConnectionRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

// POST /fred/connect — test-before-save (D-04)
fredConnectionRoute.post('/fred/connect', async (c) => {
  const orgId = c.get('orgId'); // from requireOrg middleware (VERIFIED: never from body)

  // Step 1: Tier gate (VERIFIED: match.ts:63-70 pattern)
  const sql = neon(c.env.DATABASE_URL);
  const claims = JSON.stringify({ org_id: orgId });
  const planResults = await sql.transaction((tx) => [
    tx`SELECT set_config('request.jwt.claims', ${claims}, true)`,
    tx`SELECT plan_tier FROM subscriptions WHERE org_id = ${orgId} LIMIT 1`,
  ]);
  const rawTier = (planResults[1] as Array<{ plan_tier: string }>)[0]?.plan_tier ?? 'free';
  const planTier = rawTier === 'paid' ? 'pro' : rawTier;
  if (planTier === 'free') {
    return c.json({ error: 'FRED API integration requires Pro or Enterprise plan.' }, 403);
  }

  // Step 2: Parse body
  const body = await c.req.json<{ apiKey?: unknown }>();
  if (typeof body.apiKey !== 'string' || body.apiKey.trim() === '') {
    return c.json({ error: 'apiKey is required' }, 400);
  }
  const apiKey = body.apiKey.trim();

  // Step 3: Test connection against FRED /store (D-04)
  let storeData: unknown;
  try {
    storeData = await getStore(apiKey, c.env.FRED_API_BASE_URL);
  } catch (err) {
    if (err instanceof FredApiError && err.status === 401) {
      return c.json({ error: 'Invalid FRED API key — check the key in FRED Office admin.' }, 401);
    }
    return c.json({ error: 'FRED API unreachable — try again shortly.' }, 502);
  }

  // Step 4: Encrypt key (NEVER store plaintext)
  const { ciphertext, iv } = await encryptApiKey(apiKey, c.env.FRED_ENCRYPTION_KEY);

  // Step 5: Store-match + auto-create (D-02/D-03) + UPSERT fred_connections
  // ... (multiple withOrgContext calls, each synchronous single-expression)

  return c.json({ status: 'connected', stores: [] /* resolved stores */ });
});

export default fredConnectionRoute;
```

### Env Interface Update (types.ts)

```typescript
// Source: apps/worker/src/types.ts (VERIFIED — current state)
export interface Env {
  CLERK_SECRET_KEY: string;
  CLERK_PUBLISHABLE_KEY: string;
  DATABASE_URL: string;
  ALLOWED_ORIGIN: string;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  STRIPE_PRICE_ID: string;
  STRIPE_PRICE_ID_PRO: string;
  STRIPE_PRICE_ID_ENTERPRISE: string;
  // v1.3 additions:
  FRED_ENCRYPTION_KEY: string;   // 64-char hex KEK; provisioned via wrangler secret put
  FRED_API_BASE_URL: string;     // e.g. 'https://api-qat.fred.com.au/apis/v1.2'
}
```

### Route Mount (index.ts)

```typescript
// Source: apps/worker/src/index.ts (VERIFIED — current mount pattern)
import fredConnectionRoute from './routes/fred-connection';

// Add alongside other /api routes (after auth middleware mount):
app.route('/api', fredConnectionRoute);
```

### Settings Route (App.tsx)

```tsx
// Source: apps/web/src/App.tsx (VERIFIED — current routes)
// Add /settings route following the same ProtectedRoute pattern:
import SettingsPage from './pages/SettingsPage';

<Route path="/settings" element={
  <ProtectedRoute requireOrg={true}>
    <SettingsPage />
  </ProtectedRoute>
} />
```

### AppShell Settings NavItem Enable (AppShell.tsx:84)

```tsx
// Source: apps/web/src/components/AppShell.tsx:84-88 (VERIFIED — line 84 has disabled={true})
// Change:
<NavItem
  icon={<Settings size={16} strokeWidth={1.5} aria-hidden="true" />}
  label="Settings"
  disabled={false}   // was: disabled={true}
  href="/settings"   // add href (currently absent on disabled item)
/>
```

---

## Runtime State Inventory

> Rename/refactor phase: NOT applicable. Phase 20 creates new database tables and new code files. No existing names are being changed.

Nothing to migrate. New tables (`fred_connections`, `fred_sync_jobs`) are net-new. No existing column names change.

---

## Environment Availability

| Dependency | Required By | Available | Notes |
|------------|------------|-----------|-------|
| `crypto.subtle` (Web Crypto) | fred-crypto.ts AES-GCM | ✓ | Workers-native; no install needed |
| `wrangler` CLI | `wrangler secret put FRED_ENCRYPTION_KEY` | ✓ | Already used for existing secrets |
| NEON database (pharmiq_app role) | Migration 004 DDL via neondb_owner | ✓ | Existing production NEON |
| FRED QAT API access | Test Connection live validation | ✓ (owner has QAT account — STATE.md) | Must validate /store response shape manually |
| `FRED_ENCRYPTION_KEY` Worker Secret | fred-crypto.ts at runtime | ✗ (not yet provisioned) | **Blocking prerequisite** — must `wrangler secret put` before deploy |

**Missing dependencies blocking deploy:**
- `FRED_ENCRYPTION_KEY` Worker Secret: run `wrangler secret put FRED_ENCRYPTION_KEY` and paste a 256-bit (64 hex char) random value. Generate with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Worker will not start without it.

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Worker framework | Vitest + `@cloudflare/vitest-pool-workers` |
| Worker config | `apps/worker/vitest.config.ts` (cloudflarePool) |
| Worker quick run | `cd apps/worker && npx vitest run` |
| Web framework | Vitest + jsdom + React Testing Library |
| Web config | `apps/web/vitest.config.ts` |
| Web quick run | `cd apps/web && npx vitest run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | File | Status |
|--------|----------|-----------|------|--------|
| FRED-01 | POST /fred/connect writes ciphertext (not plaintext) to NEON | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |
| FRED-01 | encryptApiKey + decryptApiKey round-trip produces original plaintext | Unit (fred-crypto.ts) | `apps/worker/src/__tests__/fred-crypto.test.ts` | ❌ Wave 0 |
| FRED-02 | POST /fred/connect returns 401 when FRED /store returns 401 | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |
| FRED-02 | GET /fred/status returns { status, selectedStores, lastSyncedAt } | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |
| FRED-03 | Auto-create store row for unmatched storeNumber | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |
| FRED-04 | DELETE /fred/disconnect removes fred_connections row; dead_stock untouched | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |
| FRED-13 | POST /fred/connect returns 403 for plan_tier='free' | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |
| FRED-14 | FredConnectionPanel renders teaser (not form) when plan_tier='free' | Web component test | `apps/web/src/__tests__/FredConnectionPanel.test.tsx` | ❌ Wave 0 |
| FRED-14 | FredConnectionPanel renders form when plan_tier='pro' | Web component test | `apps/web/src/__tests__/FredConnectionPanel.test.tsx` | ❌ Wave 0 |
| Security | Org A JWT cannot read Org B fred_connections row (RLS isolation) | Worker route unit | `apps/worker/src/__tests__/fred-connection.test.ts` | ❌ Wave 0 |

### Sampling Rate

- **Per task commit:** `cd apps/worker && npx vitest run` (Worker tests) or `cd apps/web && npx vitest run` (web tests)
- **Per wave merge:** Both suites green
- **Phase gate:** Both suites green before `/gsd-verify-work`

### Wave 0 Gaps

- [ ] `apps/worker/src/__tests__/fred-connection.test.ts` — covers FRED-01, 02, 03, 04, 13 + RLS isolation
- [ ] `apps/worker/src/__tests__/fred-crypto.test.ts` — covers encrypt/decrypt round-trip
- [ ] `apps/web/src/__tests__/FredConnectionPanel.test.tsx` — covers FRED-14 free/pro gate

---

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Clerk JWT via existing `clerkAuth` + `requireOrg` middleware |
| V3 Session Management | no | Stateless Worker; sessions managed by Clerk |
| V4 Access Control | yes | NEON RLS (`org_isolation` policy) + `withOrgContext` orgId scoping |
| V5 Input Validation | yes | Server-side: `apiKey` must be non-empty string; storeNumbers validated from FRED response (not user input) |
| V6 Cryptography | yes | AES-256-GCM (Web Crypto) — authenticated encryption; never hand-roll |

### Known Threat Patterns for This Stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Plaintext FRED key in NEON | Information Disclosure | AES-256-GCM encrypt before write; KEK in Worker Secret |
| Cross-org FRED key access | Elevation of Privilege | NEON RLS `org_isolation` policy + `withOrgContext` |
| orgId from request body | Tampering / Spoofing | Always `c.get('orgId')` from Clerk JWT (enforced by `requireOrg`) |
| FRED key in response body | Information Disclosure | Route response never includes decrypted key; return status/stores only |
| FRED key in Worker logs | Information Disclosure | Log only first 6 chars + `...` in any diagnostic path |
| Free tier bypassing 403 | Elevation of Privilege | Server-side gate in every mutating route; client teaser is supplementary |

---

## Open Questions

1. **FRED /store response shape (per-store vs per-org key scope)**
   - What we know: Endpoint is synchronous; returns store-level data; auth header is `FredApiKey`
   - What's unclear: Does one key return one store or multiple stores? Does response include `storeName`? What is the exact field structure?
   - Recommendation: Make the Test Connection call early in execution with a live QAT key and inspect the raw response before building D-02/D-03 store-matching logic. The `fred_connections.selected_stores TEXT[]` schema handles both single and multi-store key models.

2. **toBool shared module — which existing files import it?**
   - What we know: `scorecard.ts:17` and `dead-stock-summary.ts:17` both define `const toBool = ...` inline
   - What's unclear: Are there other inline definitions not found by search?
   - Recommendation: Run a codebase search for `Boolean(` and `!!row` before finalising Wave 0 to catch any other occurrences that should use `toBool`.

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | FRED `/store` response includes a field named `storeNumber` (string) for matching against `stores.store_number` | Pattern 2, Pattern 7 | Store auto-match (D-02) breaks; must adapt field mapping during execution |
| A2 | NEON TEXT columns accept base64 strings without encoding issues | Pattern 1, DDL | Very low — base64 is standard ASCII; TEXT accepts any UTF-8 |
| A3 | `wrangler.jsonc` (not `wrangler.toml`) is the Cloudflare config file for this project | Environment Availability | Minor — check file extension; adapt wrangler command accordingly |

---

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| Workers Secrets for per-org API keys | NEON + app-layer AES-GCM (KEK in Worker Secret) | Secrets are deploy-time static; NEON allows runtime per-org key creation |
| BYTEA for binary data in NEON | TEXT (base64) for ciphertext + IV | NEON HTTP driver BYTEA serialisation is non-trivial; TEXT round-trips cleanly |
| `Boolean()` on NEON boolean columns | `toBool(v: unknown) => v === true \|\| v === 'true'` | Production bug found + fixed in Phase 19; canonical fix is the `toBool` utility |

---

## Sources

### Primary (HIGH confidence)

- `apps/worker/src/db/client.ts` — `withOrgContext` synchronous-callback constraint confirmed in source comment [VERIFIED]
- `apps/worker/src/db/schema.sql` — RLS policy template, `pharmiq_app` grant, `DO $$ guard` pattern [VERIFIED]
- `apps/worker/src/routes/match.ts:63-70` — tier gate pattern (neon().transaction + plan_tier read) [VERIFIED]
- `apps/worker/src/routes/scorecard.ts:17` + `dead-stock-summary.ts:17` — `toBool` inline definition (not yet shared) [VERIFIED]
- `apps/worker/src/middleware/auth.ts` — orgId from Clerk JWT, never request body [VERIFIED]
- `apps/worker/src/types.ts` — current Env interface (add FRED_ENCRYPTION_KEY + FRED_API_BASE_URL) [VERIFIED]
- `apps/worker/src/index.ts` — Hono route mount pattern [VERIFIED]
- `apps/web/src/components/AppShell.tsx:84` — Settings NavItem with `disabled={true}` confirmed [VERIFIED]
- `apps/web/src/components/StoreCard.tsx` — renders `storeNumber` as join key [VERIFIED]
- `apps/web/src/pages/MatchPage.ee-gate.test.tsx` — Free/Pro teaser assertion pattern [VERIFIED]
- `apps/web/src/App.tsx` — existing route structure to extend [VERIFIED]
- `.planning/research/STACK.md` — AES-GCM Web Crypto pattern, rejected alternatives [VERIFIED]
- `.planning/research/ARCHITECTURE.md` — `fred_connections` DDL, `selected_stores TEXT[]` schema [VERIFIED]
- `.planning/research/PITFALLS.md` — pitfalls 10, 11, 12, 13, 16 mapped to this phase [VERIFIED]
- FRED API doc hub: https://jatwell93.github.io/api-docs/llm-context/fred-api/ — `/store` confirmed synchronous; auth header `FredApiKey`; QAT base URL confirmed [CITED]

### Secondary (MEDIUM confidence)

- Cloudflare Workers Web Crypto: https://developers.cloudflare.com/workers/runtime-apis/web-crypto/ — `crypto.subtle` AES-GCM availability confirmed [CITED]
- Cloudflare Workers Secrets: https://developers.cloudflare.com/workers/configuration/secrets/ — deploy-time static; correct for KEK not per-org keys [CITED]

### Tertiary (LOW confidence — validate during execution)

- FRED `/store` response field names: `storeNumber`, `storeName` — plausible from convention; NOT confirmed from docs. Validate with live QAT key before building D-02/D-03 matching logic. [ASSUMED: A1]

---

## Metadata

**Confidence breakdown:**
- Migration DDL / RLS: HIGH — direct copy-adapt from `schema.sql` template
- AES-GCM crypto: HIGH — Workers-native, well-documented pattern
- Tier gate: HIGH — directly verified from `match.ts:63-70`
- Free-tier teaser: HIGH — test expectations verified from `MatchPage.ee-gate.test.tsx`
- FRED /store response shape: LOW — not documented; must validate with live QAT key

**Research date:** 2026-06-18
**Valid until:** 2026-07-18 (FRED API stable; Cloudflare Workers API stable; NEON driver stable)
