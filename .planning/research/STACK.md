# Stack Research: v1.3 FRED API Integration

**Project:** PharmIQ Stock Transfer — v1.3 FRED Office API Integration
**Researched:** 2026-06-18
**Scope:** Additions and changes only. Existing stack (Hono 4.x, NEON, Clerk, Vite, React 19, Tailwind 4, SheetJS, @react-pdf/renderer, recharts 3.x, Stripe) is validated and unchanged.

---

## Summary: What Changes for v1.3

Three focused additions to the existing Worker:

1. **No new HTTP library** — native `fetch` is sufficient; write a thin `pollFred()` utility in TypeScript (no npm dep).
2. **No new async primitive** — `ctx.waitUntil()` is NOT used; client-driven polling is the right pattern for on-demand sync.
3. **AES-256-GCM app-level encryption** of FRED API keys, stored in a new NEON column — no new npm package required (Web Crypto API is native in Workers).
4. **Zod** for FRED envelope validation — adds one dev-time dependency that pays for itself in type safety across the async poll + pagination flow.

---

## Question 1: Calling the FRED API from a Worker

### Native `fetch` is sufficient

Cloudflare Workers have full Fetch API support (the same global `fetch` used for subrequests). No Axios, got, node-fetch, or any HTTP library is needed or wanted. The existing Worker already makes outbound HTTP calls (Stripe API, Clerk API) using native `fetch` without a library wrapper.

**FredApiKey header:** Pass as a standard header on every initiate and poll request:

```typescript
const headers = { 'FredApiKey': fredApiKey, 'Accept': 'application/json' };
```

### Retry/backoff: hand-roll, not p-retry

The FRED async pattern has two distinct retry shapes:

1. **Poll loop (202 → wait → retry):** This is not a failure retry — it is a protocol step. A 202 means "not ready yet." Sleeping and polling again is correct behaviour. p-retry is designed for retrying _failures_; using it for the poll loop would require abusing its API (throwing a sentinel error on 202 to trigger a retry). Write a simple `pollFred()` loop instead.

2. **Transient error retry (5xx, network timeout):** A simple inline retry with exponential backoff is 10 lines of TypeScript. No library justifies the dep.

**Why not p-retry:** `p-retry@8.0.0` (current stable) requires `node >= 22`. Workers run V8 isolates with Cloudflare's own runtime — they do not expose Node.js version guarantees for third-party `engines` fields. The package pulls in `is-network-error`, which checks `navigator.onLine` and other browser globals not available in Workers. The risk of a silent runtime failure is not worth it for a utility that is 10-15 lines to implement inline.

**Recommended `pollFred` shape (implement in `apps/worker/src/lib/fred-client.ts`):**

```typescript
const POLL_INTERVAL_MS = 2_000;
const MAX_POLLS = 30; // 60 s total at 2 s intervals — well inside waitUntil budget if needed

async function pollFred<T>(
  pollUrl: string,
  headers: Record<string, string>,
): Promise<T> {
  for (let attempt = 0; attempt < MAX_POLLS; attempt++) {
    const res = await fetch(pollUrl, { headers });
    if (res.status === 200) return res.json() as Promise<T>;
    if (res.status === 202) {
      await scheduler.wait(POLL_INTERVAL_MS); // Cloudflare-native sleep
      continue;
    }
    throw new FredApiError(res.status, await res.text());
  }
  throw new FredApiError(408, 'FRED poll timeout after max attempts');
}
```

`scheduler.wait()` is the correct Cloudflare-native sleep primitive (available since compatibility_date 2023-03-01, already satisfied by the Worker's `2026-03-01` date). Do not use `setTimeout` wrapped in a Promise — `scheduler.wait` is idiomatic in Workers.

---

## Question 2: Async Poll Pattern on Cloudflare Workers (On-Demand, No Held Request)

### The problem

FRED's async flow: initiate (GET → responseId) → poll (GET + responseId → 202 until 200). The total wall-clock time is unknown; FRED's docs give no latency SLA. For large item sets, the poll loop could take 10–90+ seconds.

A standard HTTP request to the Worker from the browser cannot hold open that long and be reliable (client disconnects, browser timeouts, the Worker returning nothing looks like a hang).

### Recommended: client-driven polling via two Worker endpoints

This is the simplest pattern that fits on-demand v1.3 with zero new bindings.

**How it works:**

1. Frontend calls `POST /api/fred/sync/initiate` → Worker calls FRED initiate, gets `responseId`, stores `{ jobId, responseId, status: 'pending', orgId }` in NEON, returns `{ jobId }` immediately.
2. Frontend polls `GET /api/fred/sync/status/:jobId` every 3 seconds.
3. Worker on each status poll: if `status === 'pending'`, calls FRED poll endpoint. If 202 returns `{ status: 'pending' }`. If 200, processes the data (maps to `dead_stock`/`rou_data`), updates NEON job row to `{ status: 'done' }`, returns `{ status: 'done' }`.
4. Frontend shows progress indicator until status is `done` or `error`.

**Why not the alternatives:**

| Primitive | What it adds | Why rejected for v1.3 |
|-----------|-------------|----------------------|
| `ctx.waitUntil()` | Lets work continue 30 s after response | 30-second hard cap on waitUntil after response. FRED could take longer. Also, no way to communicate back to the client if the work finishes asynchronously — the response is already sent. Wrong shape for UI progress feedback. |
| Cloudflare Queues | Message-based async processing, separate consumer Worker | Requires a second Worker or consumer binding, queue binding in wrangler.jsonc, wrangler queue create. Adds 2–3 bindings and a new deploy artifact. Appropriate for scheduled sync (v1.4+), not on-demand with UI feedback. |
| Durable Objects | Persistent per-entity state machine, WebSocket support | Adds DO class, DO namespace binding, wrangler config change, separate DO deployment unit. Powerful but materially more complex than the two-endpoint pattern. Appropriate if multiple concurrent clients need real-time progress, not for single-user on-demand pull. |
| Cloudflare Workflows | Durable multi-step orchestration | Adds `@cloudflare/workers-sdk` workflow primitives, workflow binding, deployment config. Designed for multi-step pipelines surviving Worker restarts — significant scope creep. Defer to v1.4+ if background scheduled sync is added. |

**Client-driven polling is the correct tool:** It adds zero new Cloudflare bindings, zero new npm packages, and gives the frontend real progress signal. The tradeoff — each client poll triggers a FRED poll — is acceptable given on-demand sync is a low-frequency Pro/Enterprise operation (not a hot path). A NEON `fred_sync_jobs` table (one row per sync attempt per org) is the only new infrastructure.

**New NEON table required:**

```sql
-- Migration 004: v1.3 FRED sync job tracking
CREATE TABLE IF NOT EXISTS fred_sync_jobs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        TEXT NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE,
  response_id   TEXT NOT NULL,              -- FRED responseId from initiate step
  endpoint      TEXT NOT NULL,              -- which FRED endpoint ('items' | 'sales')
  status        TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'done' | 'error'
  error_message TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fred_sync_jobs_org ON fred_sync_jobs(org_id);
ALTER TABLE fred_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_sync_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON fred_sync_jobs
  FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
GRANT SELECT, INSERT, UPDATE ON fred_sync_jobs TO pharmiq_app;
```

**Wall-clock time note:** The Paid Workers plan allows unlimited wall-clock time on HTTP requests (no hard limit as long as the client stays connected). The two-endpoint pattern sidesteps this entirely — the initiate endpoint returns in < 1 s, and each status-poll call is a short HTTP round-trip. CPU time (5 min max on Paid plan) is irrelevant here since FRED poll loops are almost entirely I/O wait.

---

## Question 3: Per-Org FRED API Key Storage

### Recommendation: NEON column + app-level AES-256-GCM encryption using a Worker Secret as the key-encryption key

**Architecture:**

- Store one `FRED_ENCRYPTION_KEY` as a Worker Secret (a 256-bit hex string, generated once, static per deployment). This is the Key Encryption Key (KEK).
- In NEON, add `fred_api_key_enc BYTEA` and `fred_api_key_iv BYTEA` columns to a new `fred_credentials` table (one row per org).
- On write: encrypt the plaintext API key with AES-256-GCM using `FRED_ENCRYPTION_KEY` as the key and a random 12-byte IV. Store ciphertext + IV in NEON.
- On read: decrypt using the same KEK. The plaintext key lives only in Worker memory for the duration of the request.

**Web Crypto API is native in Workers — no npm package required:**

```typescript
// Encrypt — call once when user saves their FRED key
async function encryptApiKey(
  plaintext: string,
  hexKek: string,
): Promise<{ ciphertext: Uint8Array; iv: Uint8Array }> {
  const kek = await crypto.subtle.importKey(
    'raw',
    hexToBytes(hexKek),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, kek, new TextEncoder().encode(plaintext)),
  );
  return { ciphertext, iv };
}

// Decrypt — call on every sync operation
async function decryptApiKey(
  ciphertext: Uint8Array,
  iv: Uint8Array,
  hexKek: string,
): Promise<string> {
  const kek = await crypto.subtle.importKey(
    'raw',
    hexToBytes(hexKek),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, kek, ciphertext);
  return new TextDecoder().decode(plaintext);
}
```

**Why not Workers Secrets for per-org keys:**

Workers Secrets are defined at deploy time via `wrangler secret put`. They are Worker-scoped static values — suitable for one key per Worker (CLERK_SECRET_KEY, STRIPE_SECRET_KEY, etc.). There is no API for dynamically creating a new secret at runtime when a user connects their FRED account. You cannot store 100 org-specific FRED keys this way. Workers Secrets are the right home for the _KEK_ (`FRED_ENCRYPTION_KEY`), not for the per-org API keys themselves.

**Why not Workers KV:**

KV uses eventual consistency with up to 60-second propagation delays globally. A user who saves their FRED key and immediately triggers a sync could read a stale/absent value from a different PoP. KV is also a separate billing dimension. NEON (already in use) is strongly consistent and already has RLS scoping — it is the correct store for org-specific credentials.

**Why NEON is correct:**

- Already has RLS policies enforcing org isolation at the database layer — FRED keys cannot leak across orgs.
- Strongly consistent reads (HTTP driver, no replication lag for the app).
- No new binding or billing dimension.
- App-level AES-256-GCM means the ciphertext at rest in NEON is useless without the KEK in the Worker Secret.
- NEON itself also encrypts at rest (AES-256), so keys are double-encrypted at rest.

**New NEON table required:**

```sql
-- Migration 004 continued: FRED credentials (one row per org, upsert on reconnect)
CREATE TABLE IF NOT EXISTS fred_credentials (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          TEXT NOT NULL REFERENCES orgs(org_id) ON DELETE CASCADE UNIQUE,
  store_number    TEXT NOT NULL,              -- FRED store number for this org
  api_key_enc     BYTEA NOT NULL,             -- AES-256-GCM ciphertext
  api_key_iv      BYTEA NOT NULL,             -- 12-byte GCM IV
  connected_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_synced_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fred_credentials_org ON fred_credentials(org_id);
ALTER TABLE fred_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE fred_credentials FORCE ROW LEVEL SECURITY;
CREATE POLICY org_isolation ON fred_credentials
  FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
GRANT SELECT, INSERT, UPDATE, DELETE ON fred_credentials TO pharmiq_app;
```

**KEK rotation note:** If the KEK ever needs rotating, re-encrypt all rows. This is a one-time migration, not a runtime concern for v1.3.

**New Worker Secret to add:**

```
wrangler secret put FRED_ENCRYPTION_KEY
```

Add `FRED_ENCRYPTION_KEY: string` to the `Env` interface in `types.ts`.

---

## Question 4: Schema Validation for FRED JSON Envelopes

### Recommendation: Add Zod 4

**Install:**

```bash
npm install zod   # apps/worker/package.json
```

**Current version:** `4.0.5` (as of June 2026; verify with `npm view zod version` before install).

**Why Zod for FRED envelopes specifically:**

The FRED response envelope is:

```json
{
  "storeNumber": "string",
  "lastUpdatedDate": "ISO-8601 datetime",
  "data": [...]
}
```

The `data[]` array items differ per endpoint (items vs. sales vs. departments). Zod lets you define typed schemas that produce TypeScript types via `z.infer<>`, catching field renames, missing fields, and unexpected nulls at the boundary — before they silently corrupt `dead_stock` or `rou_data` rows.

This is a genuinely new concern for v1.3: previously, the parser validated FRED _files_ (hand-written with HEADER_ALIASES). Now the Worker is consuming live JSON from a third-party API that can change its field names in new API versions. Zod schemas are the idiomatic boundary guard.

**Why not hand-written TS types (the parser.ts convention):**

Hand-written interfaces (`interface FredItemEnvelope { ... }`) provide type-checking at compile time but do not validate at runtime. If FRED returns `null` for a field the Worker treats as `number`, TypeScript will not catch it — the Worker will silently write `null` to a `DOUBLE PRECISION` column or produce `NaN` in the matching algorithm. Zod `.parse()` throws a `ZodError` with a precise field path, which maps cleanly to a `400` or `422` error response to the client with actionable detail.

**Bundle size:** Zod 4's core is ~2.3x smaller than Zod 3 (approx. 12 KB gzip vs 57 KB). This is the Worker bundle, not the frontend — Workers' 1 MB compressed script limit is not a concern at this scale (the Worker bundle with SheetJS is already ~800 KB, and SheetJS is ~600 KB of that). Zod 4 adds < 15 KB to a bundle already dominated by SheetJS.

**Why not Valibot instead:**

Valibot's API is more verbose for the nested object + array schemas that the FRED envelope requires. Zod's `.object()` / `.array()` / `.string()` / `.number()` / `.optional()` API is directly parallel to what parser.ts already does conceptually. The team is already TypeScript-literate; Zod adds zero conceptual overhead. Valibot would be the right call for a frontend bundle where 1.4 KB vs 6.9 KB matters — not for a Worker already dominated by a 600 KB dependency.

**Example schema (implement in `apps/worker/src/lib/fred-schemas.ts`):**

```typescript
import { z } from 'zod';

export const FredItemSchema = z.object({
  itemId:       z.number().int(),
  appCatHqId:   z.number().int().nullable(),
  code:         z.string(),            // SKU
  description:  z.string().optional(),
  cost:         z.number().nullable(), // buy price (Cost Ex)
  stock:        z.number(),            // SOH
  departmentId: z.number().int().nullable(),
  isScript:     z.number().int(),      // 1 = PBS, 0 = OTC
});

export const FredSaleSchema = z.object({
  itemId:     z.number().int(),
  code:       z.string(),
  saleQty:    z.number(),
  saleDate:   z.string(),             // ISO-8601
});

export const FredEnvelopeSchema = <T extends z.ZodTypeAny>(dataSchema: T) =>
  z.object({
    storeNumber:     z.string(),
    lastUpdatedDate: z.string(),       // used as pagination cursor
    data:            z.array(dataSchema),
  });

export type FredItem = z.infer<typeof FredItemSchema>;
export type FredSale = z.infer<typeof FredSaleSchema>;
```

---

## Summary: New Dependencies

| Package | Version | Location | Why |
|---------|---------|----------|-----|
| `zod` | `^4.0.5` | `apps/worker/package.json` | Runtime validation of FRED JSON envelopes |
| `FRED_ENCRYPTION_KEY` (Worker Secret) | N/A | `wrangler secret put` | KEK for AES-256-GCM encryption of per-org FRED API keys |

**No other new npm packages.** Native `fetch`, `scheduler.wait`, and `crypto.subtle` handle everything else.

---

## New Files to Create

| File | Purpose |
|------|---------|
| `apps/worker/src/lib/fred-client.ts` | `initiateFred()`, `pollFred()`, `FredApiError` class |
| `apps/worker/src/lib/fred-schemas.ts` | Zod schemas for FRED envelopes (`FredItemSchema`, `FredSaleSchema`, `FredEnvelopeSchema`) |
| `apps/worker/src/lib/fred-crypto.ts` | `encryptApiKey()`, `decryptApiKey()` using `crypto.subtle` |
| `apps/worker/src/routes/fred.ts` | Hono route handlers: `POST /fred/connect`, `POST /fred/sync/initiate`, `GET /fred/sync/status/:jobId`, `DELETE /fred/disconnect` |
| `apps/worker/src/db/migrations/004-fred-integration.sql` | `fred_credentials` + `fred_sync_jobs` tables + RLS |

## Env Interface Changes

Add to `apps/worker/src/types.ts`:

```typescript
export interface Env {
  // ... existing fields ...
  FRED_ENCRYPTION_KEY: string;   // 64-char hex (256-bit), set via wrangler secret put
}
```

---

## What NOT to Add

| Library / Approach | Avoid Because |
|-------------------|---------------|
| `p-retry` | Requires Node 22+; `is-network-error` dep uses browser globals absent in Workers; poll loop is protocol behaviour, not failure retry — wrong abstraction |
| `axios` / `got` / `node-fetch` | Workers have native `fetch`; these add bundle weight, Node.js assumptions, and no meaningful API advantage |
| Cloudflare Queues | Correct for scheduled background sync (v1.4+); adds consumer Worker binding and deployment complexity not justified for on-demand pull with UI feedback |
| Cloudflare Durable Objects | Correct for real-time multi-client coordination; adds DO namespace binding, class wiring, and wrangler config change; overkill for single-user sync |
| Cloudflare Workflows | Correct for durable multi-step pipelines; requires Workflows binding and SDK primitives; defer with scheduled sync to v1.4+ |
| `ctx.waitUntil()` for the poll loop | 30-second hard cap after response is sent; no way to communicate back to the client; wrong shape for UI progress feedback |
| Workers KV for API key storage | Eventually consistent (60 s propagation); a freshly-saved key may not be readable at a different PoP; adds a KV namespace binding; NEON is already the right data store |
| Workers Secrets for per-org API keys | Deploy-time static values, not runtime-dynamic; no API to create a new secret when a user connects their FRED account; correct for the KEK (`FRED_ENCRYPTION_KEY`), not for each org's key |
| Zod v3 | v4 is current stable (June 2026); v4 is ~57% smaller bundle, faster TypeScript compilation, direct drop-in for the schemas needed here |
| Valibot | More verbose API for nested schemas; pays off for frontend bundles where byte budget is tight; Worker bundle already dominated by SheetJS (~600 KB) |
| `@cloudflare/itty-router` or second routing library | Hono already handles routing; do not add a second router |
| pgcrypto / Postgres-level encryption for FRED keys | Would require the `neondb_owner` role (BYPASSRLS) or a Postgres extension that may not be available on Neon Serverless; app-level AES-GCM is simpler and keeps crypto logic in Worker code where it is testable |

---

## Sources

- Cloudflare Workers Limits (CPU/wall-clock): https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers `ctx.waitUntil()`: https://developers.cloudflare.com/workers/runtime-apis/context/
- Cloudflare Workers `scheduler.wait`: https://developers.cloudflare.com/workers/runtime-apis/scheduler/
- Cloudflare Workers Web Crypto (AES-GCM): https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- Cloudflare KV consistency model: https://developers.cloudflare.com/kv/concepts/how-kv-works/
- Cloudflare Workers Secrets: https://developers.cloudflare.com/workers/configuration/secrets/
- Cloudflare Storage options comparison: https://developers.cloudflare.com/workers/platform/storage-options/
- Zod v4 release notes + bundle size: https://zod.dev/v4
- Zod Mini (tree-shakable variant, not needed here): https://zod.dev/packages/mini
- FRED Office API docs: https://jatwell93.github.io/api-docs/llm-context/fred-api/
- p-retry v8 package.json (Node 22 requirement): https://github.com/sindresorhus/p-retry/blob/main/package.json
- Cloudflare CPU limits increase to 5 min (March 2025): https://developers.cloudflare.com/changelog/post/2025-03-25-higher-cpu-limits/

*Researched: 2026-06-18*
