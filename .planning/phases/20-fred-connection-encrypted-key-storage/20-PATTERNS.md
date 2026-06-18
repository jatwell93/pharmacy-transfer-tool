# Phase 20: FRED Connection + Encrypted Key Storage — Pattern Map

**Mapped:** 2026-06-19
**Files analyzed:** 12 new/modified files
**Analogs found:** 12 / 12

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---|---|---|---|---|
| `apps/worker/src/lib/fred-crypto.ts` | utility | transform | `apps/worker/src/lib/parser.ts` (pure-transform lib) | role-match |
| `apps/worker/src/lib/fred-client.ts` | utility | request-response | `apps/worker/src/lib/parser.ts` (external I/O lib) | role-match |
| `apps/worker/src/lib/utils.ts` | utility | transform | `apps/worker/src/routes/scorecard.ts:17` + `dead-stock-summary.ts:17` (inline `toBool`) | exact (extraction) |
| `apps/worker/src/routes/fred-connection.ts` | route/controller | request-response | `apps/worker/src/routes/match.ts` (tier gate) + `apps/worker/src/routes/upload.ts` (multi-withOrgContext CRUD) | exact |
| `apps/worker/src/db/migrations/004-fred-integration.sql` | migration | CRUD | `apps/worker/src/db/schema.sql` (RLS + pharmiq_app grant template) | exact |
| `apps/worker/src/types.ts` | config | — | `apps/worker/src/types.ts` (self — additive modification) | exact |
| `apps/worker/src/index.ts` | config | — | `apps/worker/src/index.ts` (self — additive modification) | exact |
| `apps/web/src/components/AppShell.tsx` | component | — | `apps/web/src/components/AppShell.tsx` (self — line 84/87 edit) | exact |
| `apps/web/src/App.tsx` | config | — | `apps/web/src/App.tsx` (self — additive route) | exact |
| `apps/web/src/pages/SettingsPage.tsx` | page component | request-response | `apps/web/src/pages/BillingPage.tsx` (AppShell + useUsage + page heading pattern) | role-match |
| `apps/web/src/components/FredConnectionPanel.tsx` | component | request-response | `apps/web/src/pages/MatchPage.tsx:1083–1135` (EE teaser) + `apps/web/src/components/StoreCard.tsx` (storeNumber rendering) | exact |
| Test files (3x) | test | — | `apps/worker/src/__tests__/match.test.ts` (Worker route unit) + `apps/web/src/pages/MatchPage.ee-gate.test.tsx` (web component gate) | exact |

---

## Pattern Assignments

### `apps/worker/src/lib/fred-crypto.ts` (utility, transform)

**Analog:** No existing AES-GCM file in codebase — pattern is from RESEARCH.md Pattern 1 (Web Crypto, Workers-native). The file structure mirrors `apps/worker/src/lib/parser.ts` (pure named-export utility file, no Hono, no DB).

**Imports pattern** — copy from `apps/worker/src/lib/parser.ts` lines 1–6 for file header style; the crypto imports are none (global `crypto.subtle`):
```typescript
// FILE: apps/worker/src/lib/fred-crypto.ts
// Pure utility — no Hono, no NEON. All exports are async functions.
// crypto.subtle is available globally in the Cloudflare Workers runtime.
```

**Core pattern** — verbatim from RESEARCH.md Pattern 1:
```typescript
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

**No error handling in the lib** — callers (route handler) wrap in try/catch. Same pattern as `parser.ts` which throws on bad input and lets the route catch it.

---

### `apps/worker/src/lib/fred-client.ts` (utility, request-response)

**Analog:** `apps/worker/src/lib/parser.ts` — pure named-export utility file, throws typed errors, no Hono context.

**File header style** (copy from `apps/worker/src/routes/upload.ts` lines 1–2):
```typescript
// FILE: apps/worker/src/lib/fred-client.ts
// FRED Office API client — getStore() for synchronous Test Connection against QAT /fred-office/store.
```

**Core pattern** — custom error class + fetch, verbatim from RESEARCH.md Pattern 2:
```typescript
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
  // NOTE: Exact /store response shape unconfirmed — validate against live QAT key during execution.
  // Confirmed: synchronous, returns store-level data, no polling needed.
  const res = await fetch(`${baseUrl}/fred-office/store`, {
    headers: { FredApiKey: apiKey, Accept: 'application/json' },
  });
  if (res.status === 401) throw new FredApiError(401, 'Invalid FRED API key');
  if (!res.ok) throw new FredApiError(res.status, await res.text());
  return res.json();
}
```

**Anti-pattern to avoid:** Never log the full `apiKey` value. Diagnostic logging must use `apiKey.substring(0, 6) + '...'` only.

---

### `apps/worker/src/lib/utils.ts` (utility, transform)

**Analog:** `apps/worker/src/routes/scorecard.ts` line 17 AND `apps/worker/src/routes/dead-stock-summary.ts` line 17 — identical inline definitions to extract.

**Exact source lines** (read from both files; definitions are character-for-character identical):

From `scorecard.ts:17`:
```typescript
const toBool = (v: unknown) => v === true || v === 'true';
```
From `dead-stock-summary.ts:17`:
```typescript
const toBool = (v: unknown) => v === true || v === 'true';
```

**New file content:**
```typescript
// FILE: apps/worker/src/lib/utils.ts
// Shared utilities for the PharmIQ Worker.
// Extracted from scorecard.ts:17 and dead-stock-summary.ts:17 (Phase 20).

// Explicit boolean parser — the NEON HTTP driver serialises SQL `false` as the string "false".
// Boolean("false") === true, which corrupts any boolean column read-back.
// Use toBool() on every NEON boolean field, never Boolean() or !!.
export const toBool = (v: unknown): boolean => v === true || v === 'true';
```

**After extraction:** Update `scorecard.ts:17` and `dead-stock-summary.ts:17` to:
```typescript
import { toBool } from '../lib/utils';
// Remove the inline `const toBool = ...` definition
```

---

### `apps/worker/src/routes/fred-connection.ts` (route/controller, request-response)

**Analog:** `apps/worker/src/routes/match.ts` (tier gate pattern) + `apps/worker/src/routes/upload.ts` (multi-withOrgContext CRUD pattern).

**Imports pattern** (copy from `match.ts` lines 15–21, add fred-specific imports):
```typescript
import { Hono } from 'hono';
import { neon } from '@neondatabase/serverless';
import type { Env, Variables } from '../types';
import { withOrgContext } from '../db/client';
import { encryptApiKey } from '../lib/fred-crypto';
import { getStore, FredApiError } from '../lib/fred-client';
```

**Route instantiation** (copy from `match.ts` line 23):
```typescript
const fredConnectionRoute = new Hono<{ Bindings: Env; Variables: Variables }>();
```

**Tier-gate pattern** — copy from `apps/worker/src/routes/match.ts` lines 60–70 exactly:
```typescript
const orgId = c.get('orgId'); // always from JWT via requireOrg middleware — never from body
const dbUrl = c.env.DATABASE_URL;
const sql = neon(dbUrl);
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

**withOrgContext SELECT pattern** (copy from `upload.ts` lines 162–166):
```typescript
const rows = await withOrgContext<Array<{ status: string; selected_stores: string[]; last_synced_at: string | null }>>(
  dbUrl,
  orgId,
  (tx) => tx`SELECT status, selected_stores, last_synced_at, connected_at FROM fred_connections WHERE org_id = ${orgId}`,
);
```

**withOrgContext UPSERT pattern** (copy from `upload.ts` line 180–188 INSERT pattern, adapt for UPSERT):
```typescript
await withOrgContext<void>(
  dbUrl,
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
```

**withOrgContext DELETE pattern** (copy from `upload.ts` lines 214–217):
```typescript
await withOrgContext<void>(
  dbUrl,
  orgId,
  (tx) => tx`DELETE FROM fred_connections WHERE org_id = ${orgId}`,
);
```

**Critical constraint** (from `apps/worker/src/db/client.ts` lines 9–11):
> The NEON HTTP transaction API requires a *synchronous* callback that returns an array of NeonQueryInTransaction items. The callback receives a transaction-scoped sql function (tx) and must return `[tx`...`, tx`...`]` — no async/await inside.

All async work (FRED API call, encryption) must complete BEFORE calling `withOrgContext`. Each `withOrgContext` call = exactly one `tx`...`` expression.

**Error handling pattern** (copy from `match.ts` lines 214–217):
```typescript
} catch (err) {
  console.error('[fred-connection] handler error:', err);
  return c.json({ error: 'Request failed — please try again.' }, 500);
}
```

**File footer** (copy from `match.ts` line 220):
```typescript
export default fredConnectionRoute;
```

---

### `apps/worker/src/db/migrations/004-fred-integration.sql` (migration, CRUD)

**Analog:** `apps/worker/src/db/schema.sql` — the entire RLS + grant pattern is copied from here.

**RLS enable + force pattern** (copy from `schema.sql` lines 107–121 pattern):
```sql
ALTER TABLE fred_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs   FORCE ROW LEVEL SECURITY;
```

**RLS policy with DO $$ guard** (copy from `schema.sql` lines 131–137 — the idempotent `DO $$` pattern used for `dead_stock_snapshots`):
```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_policies
                 WHERE policyname = 'org_isolation' AND tablename = 'fred_connections') THEN
    CREATE POLICY org_isolation ON fred_connections FOR ALL
      USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
  END IF;
END $$;
```

**Grant pattern** (copy from `schema.sql` line 145, adapt for new tables):
```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON fred_connections TO pharmiq_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON fred_sync_jobs   TO pharmiq_app;
```

**Index naming convention** (copy from `schema.sql` lines 92–103 — `idx_{table}_{column}`):
```sql
CREATE INDEX IF NOT EXISTS idx_fred_connections_org ON fred_connections(org_id);
CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_org   ON fred_sync_jobs(org_id);
```

**Column type decisions** (from RESEARCH.md):
- `api_key_encrypted TEXT` and `api_key_iv TEXT` — NOT BYTEA. NEON HTTP driver returns BYTEA as escaped binary strings; base64 TEXT round-trips cleanly.
- `status TEXT CHECK (status IN ('connected','failed','disconnected'))` — no PostgreSQL enum; avoids DDL migration for status changes.
- Run as `neondb_owner` via NEON SQL editor. `pharmiq_app` has no DDL rights (see `schema.sql` header comment line 3–4).

**Full DDL** — copy verbatim from RESEARCH.md Pattern 3 (lines 312–374). Do not paraphrase; the exact column names, defaults, constraints, and index names are load-bearing.

---

### `apps/worker/src/types.ts` (config, additive modification)

**Analog:** Self — current file is 11 lines.

**Current state** (read from `apps/worker/src/types.ts` lines 1–15):
```typescript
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
}

export interface Variables {
  orgId: string;
}
```

**Add two properties** at the end of the `Env` interface before the closing `}`:
```typescript
  // v1.3 FRED additions:
  FRED_ENCRYPTION_KEY: string;   // 64-char hex KEK; provisioned via `wrangler secret put`
  FRED_API_BASE_URL: string;     // e.g. 'https://api-qat.fred.com.au/apis/v1.2'
```

**No other changes.** `Variables` interface is unchanged.

---

### `apps/worker/src/index.ts` (config, additive modification)

**Analog:** Self — current file is 39 lines.

**Import pattern** (copy from `index.ts` lines 6–10 — existing route imports):
```typescript
import scorecardRoute from './routes/scorecard';
// Add:
import fredConnectionRoute from './routes/fred-connection';
```

**Mount pattern** (copy from `index.ts` line 37 — existing authenticated route mount):
```typescript
app.route('/api', scorecardRoute);
// Add:
app.route('/api', fredConnectionRoute);
```

Mount after `scorecardRoute` (last in the list). The existing `app.use('/api/*', clerkAuth, requireOrg)` at line 29 covers all `/api/*` routes including the new FRED routes — no additional middleware registration needed.

---

### `apps/web/src/components/AppShell.tsx` (component, targeted edit)

**Analog:** Self — targeted edit at lines 84–88.

**Current state** (read from `apps/web/src/components/AppShell.tsx` lines 84–88):
```tsx
<NavItem
  icon={<Settings size={16} strokeWidth={1.5} aria-hidden="true" />}
  label="Settings"
  disabled={true}
/>
```

**Change to** (per D-01):
```tsx
<NavItem
  icon={<Settings size={16} strokeWidth={1.5} aria-hidden="true" />}
  label="Settings"
  disabled={false}
  href="/settings"
/>
```

**Two changes only:** `disabled={true}` → `disabled={false}`, add `href="/settings"`. All other AppShell code is unchanged.

---

### `apps/web/src/App.tsx` (config, additive modification)

**Analog:** Self — current file is 42 lines.

**Import pattern** (copy from `App.tsx` lines 1–8 — existing page imports):
```tsx
import BillingPage from './pages/BillingPage';
// Add:
import SettingsPage from './pages/SettingsPage';
```

**Route pattern** (copy from `App.tsx` lines 30–33 — the `MatchPage` ProtectedRoute block, adapt):
```tsx
<Route path="/billing" element={
  <ProtectedRoute requireOrg={true}>
    <BillingPage />
  </ProtectedRoute>
} />
// Add:
<Route path="/settings" element={
  <ProtectedRoute requireOrg={true}>
    <SettingsPage />
  </SettingsPage>
} />
```

Add before the catch-all `<Route path="*" ...>` at line 39.

---

### `apps/web/src/pages/SettingsPage.tsx` (page component, request-response)

**Analog:** `apps/web/src/pages/BillingPage.tsx` — same structure: `AppShell` wrapper, `useUsage()` hook, page heading, loading state, content area.

**Imports pattern** (copy from `BillingPage.tsx` lines 1–5, strip unused, add what's needed):
```tsx
import AppShell from '../components/AppShell';
import { useUsage } from '../hooks/useUsage';
import FredConnectionPanel from '../components/FredConnectionPanel';
```

**Page heading pattern** (copy from `BillingPage.tsx` lines 193–197):
```tsx
<h1
  className="text-[20px] font-semibold text-[var(--color-text-primary)] tracking-[-0.01em] mb-6"
  style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
>
  Settings
</h1>
```

**Loading state pattern** (copy from `BillingPage.tsx` lines 200–203):
```tsx
{loading ? (
  <p className="text-[13px] text-[var(--color-text-muted)]" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
    Loading...
  </p>
) : (
  <FredConnectionPanel usage={usage} />
)}
```

**AppShell wrapper** (copy from `BillingPage.tsx` line 153):
```tsx
return (
  <AppShell>
    {/* heading + content */}
  </AppShell>
);
```

**No toasts, no checkout state** — SettingsPage is simpler than BillingPage. Pass `usage` down to `FredConnectionPanel` so the panel can gate on `plan_tier`.

---

### `apps/web/src/components/FredConnectionPanel.tsx` (component, request-response)

**Analog:** `apps/web/src/pages/MatchPage.tsx` lines 1083–1135 (EE teaser) + `apps/web/src/components/StoreCard.tsx` (card container + storeNumber rendering).

**Free-tier teaser pattern** — copy verbatim from `MatchPage.tsx` lines 1083–1135 (already read above). Key structural elements:

```tsx
// Outer container (copy exactly from MatchPage.tsx:1084–1086):
<div
  className="rounded-lg border border-[var(--color-border-light)] p-6 flex flex-col items-center gap-4"
  style={{ background: 'linear-gradient(135deg, #F0FDF4 0%, #FFFBEB 100%)' }}
>
  {/* Icon + heading row (copy from MatchPage.tsx:1088–1095, change heading text): */}
  <div className="flex items-center gap-2">
    <Lock size={20} color="#0F766E" aria-hidden="true" />
    <h3
      className="text-base font-semibold text-[var(--color-text-primary)]"
      style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
    >
      FRED Office Connection   {/* was: "Ethical Exchange Export" */}
    </h3>
  </div>

  {/* Teaser body (copy from MatchPage.tsx:1097–1111, replace inner text): */}
  <p
    className="text-[13px] text-[var(--color-text-secondary)] text-center max-w-md"
    style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
  >
    Pro and Enterprise users can connect their FRED Office account to pull live stock,
    cost, and sales data — no manual export needed. Upgrade to Pro to unlock this feature.
  </p>

  {/* Upgrade CTA (copy from MatchPage.tsx:1113–1134 — inline async fetch + window.location.href): */}
  <button
    type="button"
    onClick={async () => {
      try {
        const res = await fetchApi('/api/billing/create-checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tier: 'pro' }),
        });
        if (res.ok) {
          const { url } = (await res.json()) as { url: string };
          window.location.href = url;
        }
      } catch {
        // Silently fail — user can retry
      }
    }}
    className="bg-[#D97706] text-white font-semibold text-[13px] rounded-md px-5 py-2.5 hover:bg-[#B45309] transition-colors"
    style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
  >
    Upgrade to Pro
  </button>
</div>
```

**Section card container** (copy from `StoreCard.tsx` lines 20, adapt to `p-6`):
```tsx
<div className="bg-[var(--color-surface)] border border-[var(--color-border-light)] rounded-lg p-6 flex flex-col gap-4">
```

**Store number display** (copy from `StoreCard.tsx` lines 15–17 — `displayName` pattern for auto-created stores):
```tsx
const displayName = store.storeNumber
  ? `${store.name} (${store.storeNumber})`
  : store.name;
```

**Plan-tier gate** (from `MatchPage.ee-gate.test.tsx` — test assertions confirm the gate condition):
```tsx
{usage?.plan_tier === 'free' ? (
  <FreeTierTeaser />
) : (
  <FredConnectionForm ... />
)}
```

**useFetch hook** (copy from `BillingPage.tsx` line 49 — the API call helper):
```tsx
const fetchApi = useFetch();
```

**Loader2 spin pattern** (copy from `BillingPage.tsx` lines 210–215 — in-flight state):
```tsx
<Loader2 className="animate-spin" size={16} aria-label="Loading" />
```

**Button disabled pattern** (copy from `BillingPage.tsx` line 299):
```tsx
disabled={isLoading}
className="... disabled:opacity-50"
```

**Icon set** — import only what is used from `lucide-react`: `Lock`, `Loader2`, `CheckCircle2`, `AlertTriangle`. Confirmed already imported in `MatchPage.tsx`.

---

### `apps/worker/src/__tests__/fred-crypto.test.ts` (test, unit)

**Analog:** `apps/worker/src/__tests__/matcher.test.ts` — pure unit test (no Hono, no mocks needed; tests pure functions).

**Test structure pattern** (copy from `matcher.test.ts` lines 1–4):
```typescript
import { describe, it, expect } from 'vitest';
import { encryptApiKey, decryptApiKey } from '../lib/fred-crypto';
```

**Test pattern** — round-trip assertion (no analog; write from scratch following vitest conventions):
```typescript
describe('fred-crypto', () => {
  const TEST_HEX_KEY = '0'.repeat(64); // 32 zero bytes — valid 256-bit AES key for tests

  it('round-trips: decrypt(encrypt(plaintext)) === plaintext', async () => {
    const { ciphertext, iv } = await encryptApiKey('test-api-key-12345', TEST_HEX_KEY);
    const result = await decryptApiKey(ciphertext, iv, TEST_HEX_KEY);
    expect(result).toBe('test-api-key-12345');
  });

  it('produces base64 output (no binary escape sequences)', async () => {
    const { ciphertext, iv } = await encryptApiKey('test-key', TEST_HEX_KEY);
    expect(ciphertext).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(iv).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('different ivs each call (non-deterministic)', async () => {
    const first = await encryptApiKey('same-key', TEST_HEX_KEY);
    const second = await encryptApiKey('same-key', TEST_HEX_KEY);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });
});
```

---

### `apps/worker/src/__tests__/fred-connection.test.ts` (test, request-response)

**Analog:** `apps/worker/src/__tests__/match.test.ts` — exact structure: vi.mock for `@hono/clerk-auth`, vi.mock for `../db/client`, vi.mock for `@neondatabase/serverless`, `buildApp()` helper, `TEST_ENV` constant.

**Mock setup pattern** (copy from `match.test.ts` lines 1–30 exactly, add FRED-specific mocks):
```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

vi.mock('@hono/clerk-auth', () => ({
  clerkMiddleware: (_opts?: unknown) => {
    return async (_c: unknown, next: () => Promise<void>) => { await next(); };
  },
  getAuth: () => ({ userId: 'user_test', orgId: 'org_test' }),
}));

vi.mock('../db/client', () => ({ withOrgContext: vi.fn() }));

const mockFredTransaction = vi.fn();
vi.mock('@neondatabase/serverless', () => ({
  neon: vi.fn(() => ({ transaction: mockFredTransaction })),
}));

// Mock fred-crypto (avoid real Web Crypto in test env)
vi.mock('../lib/fred-crypto', () => ({
  encryptApiKey: vi.fn().mockResolvedValue({ ciphertext: 'enc_abc', iv: 'iv_abc' }),
  decryptApiKey: vi.fn().mockResolvedValue('plaintext-key'),
}));

// Mock fred-client
vi.mock('../lib/fred-client', () => ({
  getStore: vi.fn(),
  FredApiError: class FredApiError extends Error {
    constructor(public status: number, message: string) { super(message); }
  },
}));
```

**buildApp pattern** (copy from `match.test.ts` lines 37–42, adapt for fredConnectionRoute):
```typescript
import { withOrgContext } from '../db/client';
import { clerkAuth, requireOrg } from '../middleware/auth';
import fredConnectionRoute from '../routes/fred-connection';
import type { Env, Variables } from '../types';

function buildApp() {
  const app = new Hono<{ Bindings: Env; Variables: Variables }>();
  app.use('/api/*', clerkAuth, requireOrg);
  app.route('/api', fredConnectionRoute);
  return app;
}
```

**TEST_ENV pattern** (copy from `match.test.ts` lines 44–50, add FRED vars):
```typescript
const TEST_ENV = {
  DATABASE_URL: 'postgres://test',
  CLERK_SECRET_KEY: 'sk_test',
  CLERK_PUBLISHABLE_KEY: 'pk_test',
  ALLOWED_ORIGIN: 'http://localhost:5173',
  FRED_ENCRYPTION_KEY: '0'.repeat(64),
  FRED_API_BASE_URL: 'https://api-qat.fred.com.au/apis/v1.2',
};
```

**beforeEach default** (copy from `match.test.ts` lines 55–65 — default to non-free plan):
```typescript
beforeEach(() => {
  vi.clearAllMocks();
  // Default: pro plan — passes tier gate
  mockFredTransaction.mockResolvedValue([
    [],
    [{ plan_tier: 'pro' }],
  ]);
});
```

**403 tier gate test** (new; modelled on `match.test.ts` line 67 validation test pattern):
```typescript
it('returns 403 when plan_tier is free', async () => {
  mockFredTransaction.mockResolvedValue([[], [{ plan_tier: 'free' }]]);
  const app = buildApp();
  const res = await app.request('/api/fred/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: 'test-key' }),
  }, TEST_ENV);
  expect(res.status).toBe(403);
});
```

---

### `apps/web/src/__tests__/FredConnectionPanel.test.tsx` (test, component)

**Analog:** `apps/web/src/pages/MatchPage.ee-gate.test.tsx` — exact structure: vi.mock for hooks, render + screen assertions, flip `plan_tier` between `'free'` and `'pro'`.

**Mock pattern** (copy from `MatchPage.ee-gate.test.tsx` lines 15–33):
```tsx
vi.mock('../hooks/useUsage', () => ({ useUsage: vi.fn() }));
vi.mock('../hooks/useFetch', () => ({
  useFetch: vi.fn(() => vi.fn(async () => ({ ok: true, json: async () => ({}) }))),
}));
```

**Render + assertion pattern** (copy from `MatchPage.ee-gate.test.tsx` lines 97–143):
```tsx
it('FREE: renders upgrade teaser, hides connection form', () => {
  mockUseUsage.mockReturnValue({
    usage: { count: 0, limit: 1, plan_tier: 'free', store_count: 0 },
    loading: false, error: null, refresh: vi.fn(),
  });
  render(<FredConnectionPanel />);
  expect(screen.getByText(/Upgrade to Pro to unlock this feature/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Upgrade to Pro/i })).toBeInTheDocument();
  // Form not rendered
  expect(screen.queryByLabelText(/FRED API Key/i)).not.toBeInTheDocument();
});

it('PRO: renders connection form, hides teaser', () => {
  mockUseUsage.mockReturnValue({
    usage: { count: 0, limit: -1, plan_tier: 'pro', store_count: 0 },
    loading: false, error: null, refresh: vi.fn(),
  });
  render(<FredConnectionPanel />);
  expect(screen.getByLabelText(/FRED API Key/i)).toBeInTheDocument();
  expect(screen.queryByText(/Upgrade to Pro to unlock this feature/i)).not.toBeInTheDocument();
});
```

---

## Shared Patterns

### Authentication (orgId from JWT)
**Source:** `apps/worker/src/middleware/auth.ts` lines 27–40
**Apply to:** `fred-connection.ts` — all route handlers
```typescript
// Stage 2 requireOrg sets orgId on context:
c.set('orgId', auth.orgId);

// In route handlers — always:
const orgId = c.get('orgId'); // NEVER from request body
```

### Tier Gate (403 for Free)
**Source:** `apps/worker/src/routes/match.ts` lines 60–70
**Apply to:** Every handler in `fred-connection.ts` (POST /fred/connect, GET /fred/status, DELETE /fred/disconnect)
```typescript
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
```

### withOrgContext Synchronous Constraint
**Source:** `apps/worker/src/db/client.ts` lines 9–11
**Apply to:** Every `withOrgContext` call in `fred-connection.ts`

The constraint in the source comment (lines 9–11):
> The NEON HTTP transaction API requires a *synchronous* callback. The callback MUST return exactly one `tx\`...\`` expression — no async/await inside.

Pattern enforcement: all async work (FRED API call via `getStore()`, encryption via `encryptApiKey()`) completes before any `withOrgContext` call. One `withOrgContext` = one DB operation.

### RLS Policy Template
**Source:** `apps/worker/src/db/schema.sql` lines 127–137
**Apply to:** `004-fred-integration.sql`
```sql
CREATE POLICY org_isolation ON {table} FOR ALL
  USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
```
Use the `DO $$ BEGIN / IF NOT EXISTS` guard (lines 131–137) for idempotent re-runs.

### Error Handling (Route Level)
**Source:** `apps/worker/src/routes/match.ts` lines 214–217 + `apps/worker/src/routes/upload.ts` lines 347–350
**Apply to:** All route handlers in `fred-connection.ts`
```typescript
} catch (err) {
  console.error('[fred-connection] handler error:', err);
  return c.json({ error: 'Request failed — please try again.' }, 500);
}
```

### useFetch Hook (Web)
**Source:** `apps/web/src/pages/BillingPage.tsx` line 49
**Apply to:** `FredConnectionPanel.tsx`
```tsx
const fetchApi = useFetch();
```

### Free-Tier Teaser (Web)
**Source:** `apps/web/src/pages/MatchPage.tsx` lines 1083–1135
**Apply to:** `FredConnectionPanel.tsx` free-tier branch
- Outer container: `rounded-lg border border-[var(--color-border-light)] p-6 flex flex-col items-center gap-4` with gradient background
- Lock icon: `<Lock size={20} color="#0F766E" aria-hidden="true" />`
- Upgrade button: `bg-[#D97706] text-white font-semibold text-[13px] rounded-md px-5 py-2.5 hover:bg-[#B45309] transition-colors`
- CTA wiring: inline async `fetchApi('/api/billing/create-checkout', { method: 'POST', body: JSON.stringify({ tier: 'pro' }) })` → `window.location.href = url`

### Page Heading (Web)
**Source:** `apps/web/src/pages/BillingPage.tsx` lines 193–197
**Apply to:** `SettingsPage.tsx`
```tsx
<h1
  className="text-[20px] font-semibold text-[var(--color-text-primary)] tracking-[-0.01em] mb-6"
  style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
>
  Settings
</h1>
```

### Loader2 Spinner (Web)
**Source:** `apps/web/src/pages/BillingPage.tsx` lines 210–215
**Apply to:** `FredConnectionPanel.tsx` loading states (Testing..., Connecting..., Disconnecting...)
```tsx
<Loader2
  className="animate-spin"
  size={16}
  aria-label="Loading"
/>
```

### Worker Test Boilerplate
**Source:** `apps/worker/src/__tests__/match.test.ts` lines 1–50
**Apply to:** `fred-connection.test.ts`
- Three mocks: `@hono/clerk-auth` (passthrough), `../db/client` (`withOrgContext: vi.fn()`), `@neondatabase/serverless` (transaction mock)
- `buildApp()` helper with auth middleware + route
- `TEST_ENV` constant with all Env fields

### Web Component Test Boilerplate
**Source:** `apps/web/src/pages/MatchPage.ee-gate.test.tsx` lines 1–95
**Apply to:** `FredConnectionPanel.test.tsx`
- vi.mock for hooks: `useUsage`, `useFetch`
- Flip `plan_tier` in each test (`'free'` vs `'pro'`)
- `screen.getByText`, `screen.queryByText`, `screen.getByRole` assertions

---

## No Analog Found

All files have codebase analogs. No files require RESEARCH.md patterns as primary source — RESEARCH.md patterns are used as authoritative supplements for `fred-crypto.ts` (Web Crypto) and `fred-client.ts` (FRED API auth header) where no codebase analog exists.

---

## Metadata

**Analog search scope:**
- `apps/worker/src/routes/` (match.ts, upload.ts, scorecard.ts, dead-stock-summary.ts, billing.ts)
- `apps/worker/src/db/` (client.ts, schema.sql)
- `apps/worker/src/middleware/` (auth.ts)
- `apps/worker/src/__tests__/` (match.test.ts, upload.test.ts, billing.test.ts)
- `apps/worker/src/types.ts`, `apps/worker/src/index.ts`
- `apps/web/src/pages/` (MatchPage.tsx:1083–1135, BillingPage.tsx, Dashboard.tsx, UploadPage.tsx, App.tsx)
- `apps/web/src/components/` (AppShell.tsx, StoreCard.tsx, NavItem.tsx)
- `apps/web/src/hooks/` (useUsage.ts)
- `apps/web/src/__tests__/` (UpgradeModal.test.tsx)
- `apps/web/src/pages/MatchPage.ee-gate.test.tsx`

**Files scanned:** 28 source files read directly
**Pattern extraction date:** 2026-06-19
