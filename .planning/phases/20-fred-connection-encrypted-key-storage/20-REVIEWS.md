---
phase: 20
reviewers: [codex]
reviewed_at: 2026-06-18T22:53:11Z
plans_reviewed: [20-01-PLAN.md, 20-02-PLAN.md, 20-03-PLAN.md, 20-04-PLAN.md]
---

# Cross-AI Plan Review — Phase 20

## Codex Review

**Summary**

The plans are generally strong and credible for Phase 20: they respect the key product decisions, keep manual upload intact, use test-before-save, gate Free-tier users server-side, and explicitly account for the known `withOrgContext` and `toBool()` constraints. The main risks are around schema/API mismatch, incomplete store-selection persistence, possible crypto encoding pitfalls, and ambiguity in the `/store` response contract. Rated close to implementation-ready, but with several security and correctness details that should be tightened before execution.

**Strengths**

- Clear dependency split: foundation and low-level crypto/client work happen before route/UI implementation.
- Good security posture: app-layer AES-256-GCM, Worker Secret KEK, no plaintext persistence, test-before-save, and explicit response-body redaction.
- Server-side gating is included from day one, not deferred to UI-only checks.
- RLS isolation is treated as a success criterion, not an implementation detail.
- Plans respect existing architectural constraints, especially synchronous `withOrgContext` usage.
- Manual human checkpoints for NEON DDL and Worker Secret provisioning are correctly called out.
- UI plan follows the agreed product behavior: Settings location, Free-tier teaser, connected/failed/disconnected states, disconnect and rotate flows.

**Concerns**

- **HIGH**: Store toggle persistence is underspecified. Phase success criterion 3 says users can toggle which stores to include in future syncs, but the route plan only defines `POST /fred/connect`, `GET /fred/status`, and `DELETE /fred/disconnect`. There is no explicit endpoint to update `selected_stores` after connection, and the UI plan describes checkboxes but not how changes are saved.

- **HIGH**: `fred_connections.status` semantics may become misleading. With test-before-save, failed tests store nothing, but the schema supports `failed`. If a previously connected key is rotated with an invalid key, D-07 says old ciphertext should not be overwritten. The plan does not specify whether status remains `connected`, becomes transient UI-only `failed`, or writes `failed` while keeping old encrypted key. This affects correctness and user trust.

- **HIGH**: FRED `/store` response shape is unknown, but route behavior depends heavily on it. Auto-matching, auto-creating stores, response shape, and selected store defaults all depend on extracting stable `storeNumber` values. The plan has a TODO, but the implementation should probably block merging route/UI behavior until the live QAT shape is captured and normalized.

- **MEDIUM**: Crypto format lacks authentication tag clarity. AES-GCM produces ciphertext plus auth tag in Web Crypto's encrypted buffer, but the plan names the stored field `ciphertext` only. That is fine if the full encrypted buffer is base64-encoded, but the implementation and migration comments should make this explicit to avoid later "ciphertext-only" refactors that drop the tag.

- **MEDIUM**: `btoa(String.fromCharCode(...bytes))` can hit argument-size limits. API keys are likely small, so this is probably fine, but a chunked helper or `Buffer` fallback would be safer in Node/Vitest and Worker-like runtimes.

- **MEDIUM**: Tier-gate logic is duplicated inline. The plan says to copy the `match.ts` pattern verbatim into each handler. This is acceptable for speed, but repeated auth/billing logic is easy to drift. A small shared helper would reduce risk, especially because billing tiers are security-relevant.

- **MEDIUM**: Migration policy expression depends on exact JWT setting shape. `current_setting('request.jwt.claims',true)::json->>'org_id'` should be verified against how `withOrgContext` currently sets claims. If it sets a different key or empty string, RLS could fail closed in production.

- **MEDIUM**: Auto-create unmatched stores by name may be fragile. `ON CONFLICT (org_id,name) DO NOTHING` can collide if `"Store 4503"` already exists with a different store number, or if the app's real uniqueness model is based on `storeNumber`. The plan should align with the existing stores schema and uniqueness constraints.

- **MEDIUM**: FRED key replacement may briefly leave old connection unchanged without clear UI state. If rotate fails, the old key should remain active, but the user needs explicit messaging: "Replacement failed; existing connection was not changed."

- **LOW**: `lastSyncedAt` is included before sync exists. This is fine if consistently `null`, but the UI should avoid implying sync has already run in Phase 20.

- **LOW**: `fred_sync_jobs` is included ahead of actual sync work. Reasonable if Phase 21 needs it, but for Phase 20 it adds migration surface area. If not needed immediately, consider deferring unless there is a concrete reason to lock schema now.

- **LOW**: Tests mention "encrypt called before UPSERT," but that alone does not prove no plaintext logging. Add log/request/response assertions where practical, or at least make no-logging a review checklist item.

**Suggestions**

- Add a dedicated route for store selection, for example `PATCH /fred/stores` with `{ selectedStores: string[] }`, gated server-side and scoped by `orgId`.
- Define rotate behavior precisely:
  - successful test: encrypt and replace ciphertext, status `connected`;
  - failed test with existing connection: keep old row unchanged, return failure;
  - failed test with no existing connection: store nothing.
- Capture the live QAT `/store` response before implementing normalization, then turn the captured shape into a fixture-based test.
- Rename or document `api_key_encrypted` as "AES-GCM ciphertext including auth tag, base64 encoded."
- Add validation for `FRED_ENCRYPTION_KEY`: exactly 64 hex chars, fail closed with a generic server error and no key persistence.
- Extract the Pro/Enterprise gate into a shared helper if it can be done without fighting the existing code style.
- Confirm RLS manually with both positive and negative tests:
  - Org A can read its row;
  - Org A cannot read Org B's row;
  - missing/invalid claim returns no rows or errors closed.
- Make auto-created store matching use the existing canonical store-number field if one exists, not only generated names.
- Add tests for "failed rotate does not overwrite old ciphertext."
- Add a UI test that checkbox changes persist after refresh once the store-selection endpoint exists.

**Risk Assessment**

Overall risk: **MEDIUM**. The plan is directionally sound and covers the major security/product requirements, but Phase 20 touches sensitive key storage, billing gates, RLS, external API uncertainty, and org-scoped data mutation. The largest gap is that store selection is promised in the success criteria but not fully implemented in the API plan. Resolve that, confirm the FRED `/store` contract early, and tighten rotate/status semantics before implementation.

---

## Consensus Summary

Only one reviewer (Codex) was invoked for this run, so the items below reflect that single reviewer's emphasis rather than cross-model agreement.

### Agreed Strengths
- Sound dependency ordering (foundation + crypto/client in wave 1, routes/UI in wave 2).
- Strong security posture: AES-256-GCM with Worker-Secret KEK, no plaintext persistence, test-before-save, server-side tier gate from day one, RLS as a success criterion.
- Architectural constraints (synchronous `withOrgContext`, `toBool()`) explicitly honored; manual NEON/secret checkpoints correctly surfaced.

### Top Concerns (highest priority first)
1. **(HIGH) Store-selection persistence gap** — Success criterion 3 (toggle stores for future syncs) has no backing endpoint. Plan 03 only ships connect/status/disconnect; Plan 04 renders checkboxes with no save path. Add a gated `PATCH /fred/stores` (or equivalent) before execution.
2. **(HIGH) Rotate/`status` semantics undefined on failed re-test** — Specify that a failed rotate keeps the old ciphertext unchanged, returns a clear failure, and leaves status `connected`; add a test for "failed rotate does not overwrite old ciphertext."
3. **(HIGH) FRED `/store` response shape unconfirmed** — Capture the live QAT response first and drive `normalizeStores` from a fixture, since auto-match/auto-create/defaults all depend on a stable `storeNumber`.
4. **(MEDIUM) Crypto auth-tag clarity** — Document that `api_key_encrypted` stores the full AES-GCM buffer (ciphertext **+** auth tag), base64-encoded, so a later refactor can't drop the tag.
5. **(MEDIUM) RLS claim-shape verification** — Confirm `current_setting('request.jwt.claims',true)::json->>'org_id'` matches exactly how `withOrgContext` sets claims, or RLS may fail closed.
6. **(MEDIUM) Auto-create-by-name fragility + duplicated tier gate** — Align store auto-create with the canonical `store_number` uniqueness model rather than generated names; consider extracting the repeated tier gate into a shared helper.

### Divergent Views
N/A — single reviewer.
