# Phase 20: FRED Connection + Encrypted Key Storage - Context

**Gathered:** 2026-06-18
**Status:** Ready for planning

<domain>
## Phase Boundary

Pro/Enterprise users can securely connect their FRED Office account: enter an API key that is AES-256-GCM encrypted per-org in NEON, verify it against the live QAT `/store` endpoint, see and select which store numbers the key covers, and disconnect or rotate the key. The server-side tier gate (Pro/Enterprise only) and the Free-tier upgrade teaser are built alongside the connection page from day one.

Out of scope for this phase: the FRED data pull / transform / ROU derivation (Phase 21), the async sync job architecture (Phase 22), and the sync-trigger UI + source badges (Phase 23). This phase delivers only the credential foundation and its gated UI.

</domain>

<decisions>
## Implementation Decisions

### Page placement & entry point
- **D-01:** FRED connection lives under **Settings**. Enable the currently-disabled `Settings` nav item (`AppShell.tsx:84`) and add a FRED Office connection section there. This reuses the existing nav slot and leaves room for future integrations/settings.

### Store selection UX
- **D-02:** After Test Connection, the FRED store numbers a key covers are **auto-matched to existing store cards by `storeNumber`**, and **all covered stores are selected (checked) by default**; the user can toggle stores off.
- **D-03:** When a FRED key covers a store number with **no matching app store card**, **auto-create an app store** for it on connect (named by store number, e.g. "Store 4503", editable later). It appears in the store grid immediately, checked and ready to sync.

### Test Connection flow & status
- **D-04:** **Test-before-save.** The API key is only persisted (encrypted) after a successful live `/store` test against QAT. A failed test surfaces a clear error message and stores nothing.
- **D-05:** Connection status states surfaced: **Connected / Failed / Disconnected**, plus a **last-synced** timestamp once syncs run (last-synced will be populated by later phases; the field/display is established here).

### Disconnect & rotate (FRED-04)
- **D-06:** **Disconnect** removes the stored key + connection row but **leaves previously-synced `dead_stock`/`rou_data` in place** — synced data behaves like a past manual upload (last snapshot retained). After disconnect, connection status resets to unconnected/Disconnected.
- **D-07:** **Rotate (replace key)** requires a **fresh successful Test Connection** before the new ciphertext overwrites the old key (same test-before-save guarantee as initial connect).

### Free-tier gating (FRED-13, FRED-14)
- **D-08:** Free-tier locked state **reuses the existing Ethical Exchange teaser/upgrade pattern** — consistent look and the same "Upgrade to Pro" CTA wiring. The teaser is presentational only; the connection API routes must independently return **403 for Free-tier JWTs** (server-side enforcement, not client-only).

### Claude's Discretion
- Exact copy/wording of status messages, the teaser, and error strings.
- Visual layout of the Settings page shell and the FRED section within it.
- Whether the store toggle list and the existing store grid are one combined view or two (as long as D-02/D-03 behavior holds).
- Form/field-level validation details beyond the test-before-save contract.

</decisions>

<specifics>
## Specific Ideas

- The store selection preview the user approved: a FRED key covering `4501, 4502, 4503` shows all three checked by default, with matched cards labelled by name ("Balwyn (4501)") and unmatched numbers ("4503") auto-creating a "Store 4503" card.
- Disconnect should feel like a clean off-ramp without punishing the user by deleting data they already pulled — data stays, only the credential leaves.

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### FRED API
- `.planning/research/SUMMARY.md` — consolidated v1.3 architecture, stack additions, Phase 20 delivers/avoids, open questions (FRED key scope, QAT volumes, prod URL)
- `.planning/research/STACK.md` — AES-256-GCM via Web Crypto, `FRED_ENCRYPTION_KEY` Worker Secret, zod@^4.0.5, env-var base URL
- `.planning/research/ARCHITECTURE.md` — `fred_connections` + `fred_sync_jobs` schema, RLS pattern, `fred-crypto.ts` / `fred-client.ts` / `fred-connection.ts` file plan
- `.planning/research/PITFALLS.md` — pitfall-to-phase mapping (Phase 20: plaintext key, missing org_id scope, hardcoded URL, toBool)
- `.planning/research/FEATURES.md` — connection/onboarding feature priority matrix
- FRED Office API doc hub: https://jatwell93.github.io/api-docs/llm-context/fred-api/ — auth header `FredApiKey: <key>`, QAT base `https://api-qat.fred.com.au/apis/v1.2`, `/store` endpoint (sync; used for Test Connection + store enumeration)

### Requirements & scope
- `.planning/REQUIREMENTS.md` — FRED-01..04 (connection), FRED-13/14 (tier gate + teaser); Out of Scope table
- `.planning/ROADMAP.md` §"Phase 20" — goal + 6 success criteria
- `.planning/PROJECT.md` §"Key Decisions" — toBool, synchronous-tx constraint, EE gate on `usage.plan_tier`, v1.3 scope decisions

### Codebase patterns to copy/adapt
- `apps/worker/src/db/schema.sql` — RLS policy template, `pharmiq_app` grant, index conventions for the new `fred_connections` table
- `apps/worker/src/db/client.ts` — `withOrgContext` synchronous single-expression tx callback constraint
- `apps/worker/src/routes/upload.ts` + `apps/worker/src/routes/match.ts` — tier-gating pattern on `usage.plan_tier`, route structure
- `apps/worker/src/middleware/auth.ts` — orgId from Clerk JWT (never request body)
- `apps/worker/src/types.ts` — `Env` interface (add `FRED_ENCRYPTION_KEY`, `FRED_API_BASE_URL`)
- `apps/worker/src/index.ts` — Hono route mount pattern
- `apps/web/src/components/AppShell.tsx:84` — disabled `Settings` NavItem to enable (D-01)
- `apps/web/src/components/StoreCard.tsx` — renders `storeNumber`; target for store auto-match/auto-create (D-02/D-03)
- `apps/web/src/pages/MatchPage.tsx` + `apps/web/src/__tests__/UpgradeModal.test.tsx` — Ethical Exchange Free-tier teaser/upgrade pattern to reuse (D-08)

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `Settings` NavItem already exists in `AppShell.tsx` (disabled) — enabling it is the page-placement path (D-01).
- Ethical Exchange teaser + `UpgradeModal` + billing CTA wiring already shipped — reused for the Free-tier FRED teaser (D-08).
- `StoreCard.tsx` already displays `storeNumber` — the matching key for FRED store auto-match and auto-create (D-02/D-03).
- `schema.sql` RLS + `pharmiq_app` grant pattern is the template for `fred_connections` (org-scoped isolation, ROADMAP success criterion #6).
- `withOrgContext` (`client.ts`) is the org-scoped DB access path; callbacks must be synchronous single-expression arrows.

### Established Patterns
- Tier gating reads `usage.plan_tier` server-side and returns 403 for Free (EE precedent) — FRED routes must do the same independently of the UI teaser (D-08, ROADMAP success criterion #5).
- New NEON boolean columns must use `toBool()` from the shared utility, never `Boolean()`/`!!` (Phase 19 production bug — Pitfall 13).
- orgId always derives from the Clerk JWT, never the request body.

### Integration Points
- New routes file `apps/worker/src/routes/fred-connection.ts` (POST /fred/connect, GET /fred/status, DELETE /fred/disconnect) mounted in `index.ts`.
- New lib `apps/worker/src/lib/fred-crypto.ts` (encrypt/decrypt) and `fred-client.ts` (`getStore` for Test Connection).
- New migration `apps/worker/src/db/migrations/004-fred-integration.sql` (`fred_connections` + `fred_sync_jobs` + RLS). NOTE: NEON migrations are applied by hand as `neondb_owner`.
- New page section under Settings: `web/src/pages/` (Settings shell) + a FRED connection component.
- `FRED_ENCRYPTION_KEY` Worker Secret must be provisioned (`wrangler secret put`) before deploy — the Worker will not start without it (STATE.md blocker).

</code_context>

<deferred>
## Deferred Ideas

- Per-store vs per-org FRED key scope: an **open question to validate with a live QAT key during execution** (not a scope change). The `selected_stores TEXT[]` schema handles either model; the store-selection UI flow (D-02/D-03) assumes one key may cover multiple stores.
- ROU window selector (3/6/12 months) — Phase 21/23, stored in `fred_connections.rou_months` (column may be created in this phase's migration, but the selector UI is later).
- Connection health re-validation on page load (catch expired/revoked keys) — "should have" differentiator, not required for Phase 20.
- Production FRED base URL cutover — out of scope for v1.3 (QAT only); accommodated by the `base_url` column + `FRED_API_BASE_URL` env var.
- `isRanged` for FRED-sourced rows — deferred to FRED-F04; FRED items have no ranged flag.

</deferred>

---

*Phase: 20-fred-connection-encrypted-key-storage*
*Context gathered: 2026-06-18*
