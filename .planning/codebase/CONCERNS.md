---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
# Codebase Concerns

**Analysis Date:** 2026-12-28

## Tech Debt

**Non-atomic upload writes (ROU, dead stock, snapshot):**
- Issue: `withOrgContext` runs exactly one query per transaction, so the upload route issues separate transactions for `DELETE FROM rou_data`, the bulk `INSERT ... UNNEST`, `DELETE FROM dead_stock`, its bulk insert, and the snapshot upsert. The code comments acknowledge this (ATOMICITY NOTE F4).
- Files: `apps/worker/src/routes/upload.ts` (ROU delete at ~line 211, insert ~line 218; dead-stock delete ~line 287; snapshot upsert ~line 325), `apps/worker/src/db/client.ts`
- Impact: If the INSERT fails after the DELETE succeeds, the store's previous ROU or dead-stock data is gone and the store silently has no data for matching. A failed upload can therefore destroy good data, not just fail to add new data.
- Fix approach: Extend `withOrgContext` (or add a sibling helper) to accept multiple statements in one `sql.transaction([...])` call, as `match.ts` already does inline. Wrap each store's delete+insert+snapshot in one transaction.

**Duplicated transaction and claims boilerplate:**
- Issue: The `set_config('request.jwt.claims', ...)` pattern and the `neon(dbUrl)` direct-call pattern are repeated across `match.ts`, `webhook.ts`, and `billing.ts`, alongside the `withOrgContext` helper. Some call sites bypass the helper for reasons documented only in comments.
- Files: `apps/worker/src/routes/match.ts`, `apps/worker/src/routes/webhook.ts`, `apps/worker/src/routes/billing.ts`, `apps/worker/src/db/client.ts`
- Impact: Easy to forget RLS context on a new query. Divergent handling of errors and claims.
- Fix approach: Add a multi-statement helper to `db/client.ts` and route all tenant queries through it.

**Hand-applied SQL migrations with no runner:**
- Issue: `apps/worker/src/db/schema.sql` and the numbered files in `apps/worker/src/db/migrations/` are applied by hand. Nothing records which migrations ran in a given environment.
- Files: `apps/worker/src/db/schema.sql`, `apps/worker/src/db/migrations/001-add-store-number.sql` through `004-fred-integration.sql`
- Impact: Environments can drift from the code. A new deploy can reference columns that a given database does not have (for example `is_ranged` and `reporting_period` were added via later migrations).
- Fix approach: Adopt a migration tool or a `schema_migrations` table, and make `schema.sql` reflect the latest state.

**Plan-limit values duplicated in logic:**
- Issue: Tier names are checked as literal strings in several places (`'paid'` mapped to `'pro'` in `match.ts`, a `'free' | 'pro' | 'enterprise'` ternary for `upgrade_to` repeated in `match.ts`, and the default `'pro'` in the webhook).
- Files: `apps/worker/src/routes/match.ts`, `apps/worker/src/routes/webhook.ts`, `apps/worker/src/lib/plans.ts`
- Impact: Adding a tier requires edits in several files, and legacy `paid` rows keep leaking into logic.
- Fix approach: Centralise the tier-to-upgrade mapping and the legacy `paid` normalisation in `lib/plans.ts`.

**Client-side cost storage in localStorage:**
- Issue: Cost-of-stock values entered by the user are persisted in browser `localStorage`, keyed by org and store.
- Files: `apps/web/src/components/CostReport.tsx` (around lines 46 and 102)
- Impact: Values are per-browser and lost on a device change or cleared storage. They are not visible to other members of the same org, which is inconsistent with the server-side multi-tenant model.
- Fix approach: Persist these values through the worker in a tenant-scoped table, or document the limitation in the UI.

**Lint suppressions on effect dependencies:**
- Issue: `react-hooks/exhaustive-deps` is disabled inline in two places.
- Files: `apps/web/src/components/UploadModal.tsx` (line ~128), `apps/web/src/pages/BillingPage.tsx` (line ~102)
- Impact: Stale closures are possible if the suppressed dependencies change.
- Fix approach: Make the dependencies explicit or move the logic into a handler.

**Oversized page component:**
- Issue: `MatchPage.tsx` is about 1,200 lines with about 22 `useState`/`useEffect` calls, mixing data fetching, filtering, and presentation.
- Files: `apps/web/src/pages/MatchPage.tsx`
- Impact: Hard to change safely; feeds the fragile-area concern below.
- Fix approach: Extract the filter state and results table into hooks and sub-components (`apps/web/src/hooks/useMatchRun.ts` already exists as a starting point).

## Known Bugs

**Stripe events marked processed before handling completes:**
- Symptoms: If a webhook handler throws after the `processed_webhook_events` insert succeeds, Stripe retries the event, the dedupe insert returns no row, and the handler returns 200 without re-applying the change. The subscription update is then lost permanently.
- Files: `apps/worker/src/routes/webhook.ts` (dedupe insert near the top of the handler; the handler body writes to `subscriptions` afterwards)
- Trigger: A transient Neon error during the `subscriptions` upsert or update.
- Workaround: Manually correct the `subscriptions` row from the Stripe dashboard.
- Fix approach: Record the event as processed only after its DB writes succeed, in the same transaction as the writes. Alternatively delete the dedupe row on failure.

**Match run consumes quota before the run can fail:**
- Symptoms: The `usage_meters` counter is incremented before the dead-stock and ROU data are fetched and the match is computed. If those steps fail, the handler returns 500 and the user has used a run.
- Files: `apps/worker/src/routes/match.ts` (usage increment ~Step 3; the 500 catch at the end of the handler)
- Trigger: A database error while loading `dead_stock` or `rou_data`, or an exception in `matchTransfers`.
- Workaround: None in-app. Reset the count in `usage_meters` manually.
- Fix approach: Decrement on failure, or move the increment to after the results are built and before the response is returned.

**Store-count gate and run increment are not atomic:**
- Symptoms: Two concurrent match requests from the same org can both pass the store-count check before either increments usage.
- Files: `apps/worker/src/routes/match.ts` (Step 2 store gate and Step 3 increment are separate transactions)
- Trigger: Double-click or two browser tabs.
- Workaround: None.
- Fix approach: Combine the gate and the increment into one transaction, or enforce the limit in the same atomic statement.

**Tier from Stripe metadata written without validation:**
- Symptoms: `checkout.session.completed` writes `session.metadata.plan_tier` directly into `subscriptions.plan_tier` with a fallback of `'pro'`. There is no whitelist check.
- Files: `apps/worker/src/routes/webhook.ts` (checkout handler)
- Trigger: Only if metadata is set with an unexpected value. Stripe metadata is server-set in `billing.ts`, so the practical risk is low.
- Workaround: None.
- Fix approach: Validate against `'pro' | 'enterprise'` before writing.

## Security Considerations

**FRED base URL points to a QAT environment in the deployed config:**
- Risk: `FRED_API_BASE_URL` in the deployed `wrangler.jsonc` targets `api-qat.fred.com.au`. If production is later expected to use the live FRED API, this is an easy-to-miss misconfiguration. The config also states that per-org `base_url` values must never be used as request targets, which protects against SSRF but depends on developers respecting that comment.
- Files: `apps/worker/wrangler.jsonc`, `apps/worker/src/lib/fred-client.ts` (comment near line 48), `apps/worker/src/db/migrations/004-fred-integration.sql`
- Current mitigation: Comments in `wrangler.jsonc` and `fred-client.ts`. The client reads the base URL from `c.env` only.
- Recommendations: Add a test that asserts the request target equals `c.env.FRED_API_BASE_URL`. Make environment selection explicit in a named wrangler environment.

**FRED integration code is not wired to any route:**
- Risk: `lib/fred-client.ts` and `lib/fred-crypto.ts` are implemented and tested, but no file in `apps/worker/src/routes/` imports them. The `fred_connections` table exists, but no endpoint stores or uses an encrypted key. Nothing currently exercises the KEK path end to end.
- Files: `apps/worker/src/lib/fred-client.ts`, `apps/worker/src/lib/fred-crypto.ts`, `apps/worker/src/index.ts` (no FRED route mounted)
- Current mitigation: AES-GCM with the org id bound as additional authenticated data, and a 64-hex-character check on the KEK.
- Recommendations: Before a route is added, decide the production authorization model. The memory notes describe a consent-mediated, admin-only flow that differs from the paste-a-key QAT approach. Add a KEK rotation plan, since `kek_version` exists but no rotation code does.

**Secrets and runtime bindings typed loosely:**
- Risk: Bindings are declared in `apps/worker/src/types.ts` as plain `string`. A missing `FRED_ENCRYPTION_KEY` or `STRIPE_PRICE_ID_*` value is only detected at call time.
- Files: `apps/worker/src/types.ts`, `apps/worker/src/routes/billing.ts`, `apps/worker/src/routes/webhook.ts`
- Current mitigation: `hexToBytes` throws on a malformed KEK. Other values are not checked.
- Recommendations: Validate required bindings once at worker startup, or in a middleware that returns 500 with a clear message.

**Public Stripe webhook route with no rate limit:**
- Risk: `POST /stripe/webhook` is mounted before auth. Signature verification happens first, which limits abuse, but each request still performs a Stripe client construction and, for valid signatures, DB writes.
- Files: `apps/worker/src/index.ts` (mount order), `apps/worker/src/routes/webhook.ts`
- Current mitigation: `constructEventAsync` signature verification before any DB access.
- Recommendations: Keep the mount order (required, documented). Consider a Cloudflare rate-limiting rule on the path.

**Error detail leakage in auth:**
- Risk: The Clerk middleware catch logs the full error and returns a generic 401, which is good. Route catch blocks log `console.error` with full error objects, which can include SQL text in Neon error messages.
- Files: `apps/worker/src/middleware/auth.ts`, `apps/worker/src/routes/match.ts`, `apps/worker/src/routes/billing.ts`, `apps/worker/src/routes/upload.ts`
- Current mitigation: Responses return generic messages. Wrangler observability is enabled (`apps/worker/wrangler.jsonc`), so logs are retained.
- Recommendations: Log error names and codes, not full objects, in tenant-scoped handlers.

**Upload size check only on the file, not the body:**
- Risk: The 5 MB limit is checked per `File` (`f.size > MAX_BYTES`) after the multipart body is parsed. Oversized multipart bodies are parsed in full before the check.
- Files: `apps/worker/src/routes/upload.ts` (line ~64 and ~129)
- Current mitigation: Per-file size check and the Workers request body limit.
- Recommendations: Check `Content-Length` before calling `c.req.formData()`.

## Performance Bottlenecks

**Full-table reads on every match run:**
- Problem: `POST /api/match` loads all `dead_stock` and `rou_data` rows for the org into memory, then filters by store name in JavaScript.
- Files: `apps/worker/src/routes/match.ts` (the two `withOrgContext` SELECTs and the `storeFilter` filters)
- Cause: The store filter is applied after the query rather than in SQL. Matching runs once per dead-stock store over the full ROU set.
- Improvement path: Push the `storeFilter` into the SQL `WHERE`. Index `(org_id, store_id)` on `rou_data` and `dead_stock`. Build the SKU index once across stores rather than per store in `apps/worker/src/matcher.ts` callers.

**Row-by-row SKU matching inside each store loop:**
- Problem: `matchTransfers` builds a SKU index from the full ROU list on every call, and the route calls it once per dead-stock store.
- Files: `apps/worker/src/matcher.ts` (`skuIndex` construction near line 166), `apps/worker/src/routes/match.ts` (per-store loop)
- Cause: The index is rebuilt for each store with the same ROU data.
- Improvement path: Build the index once in the route and pass it in, or change `matchTransfers` to accept a pre-built index.

**Bulk inserts build large array parameters:**
- Problem: Upload converts every parsed row into parallel arrays and sends them in one `UNNEST` statement.
- Files: `apps/worker/src/routes/upload.ts` (ROU and dead-stock inserts)
- Cause: No chunking. Within the 5 MB file limit this is probably fine, but the parameter payload grows with file size.
- Improvement path: Chunk inserts (for example 2,000 rows per statement) if larger exports appear.

## Fragile Areas

**Upload route ordering and partial state:**
- Files: `apps/worker/src/routes/upload.ts`
- Why fragile: The handler performs ROU, dead-stock, and snapshot writes in sequence with no transaction, and each step depends on the previous one succeeding. The comments explain the chosen ordering, but a change to any step can silently change the failure mode.
- Safe modification: Make any change behind a test that forces a failure at each step. Existing tests are in `apps/worker/src/__tests__/upload.test.ts`.
- Test coverage: Happy paths and validation errors are covered. Mid-sequence failure leaving partial data is not.

**Webhook idempotency and ordering:**
- Files: `apps/worker/src/routes/webhook.ts`
- Why fragile: Dedupe, business logic, and response code are interleaved. A new event type added below the dedupe insert inherits the lost-event bug above.
- Safe modification: Move the dedupe insert into the same transaction as the writes before adding new event types.
- Test coverage: `apps/worker/src/__tests__/webhook.test.ts` covers signature and basic event handling. It does not cover handler failure after dedupe.

**Matcher algorithm:**
- Files: `apps/worker/src/matcher.ts`, `apps/worker/src/ALGORITHM-SPEC.md`
- Why fragile: Ranged-first sort, months-cover cap, and cost fallbacks interact. Changes need to match the spec file.
- Safe modification: Update `ALGORITHM-SPEC.md` and `apps/worker/src/__tests__/matcher.test.ts` together.
- Test coverage: Unit tests exist for the matcher. Interactions across multiple stores are covered only through `match.test.ts`.

**Stripe subscription lookup fallbacks:**
- Files: `apps/worker/src/routes/webhook.ts` (`customer.subscription.updated` and `.deleted` handlers)
- Why fragile: Org resolution falls back from Stripe metadata to a DB lookup by subscription id, then by customer id. If the DB lookup misses, the update is silently skipped and no error is raised.
- Safe modification: Log when org resolution fails, and add a test for each fallback path.

## Scaling Limits

**Single-plan limits in code:**
- Current capacity: Free allows 1 match run per month and 3 stores; Pro allows 10 runs and 10 stores; Enterprise is unlimited (`apps/worker/src/lib/plans.ts`).
- Limit: Checked only at match time. A free org can upload more than 3 stores, and only the match is rejected.
- Scaling path: Decide whether upload should enforce the store cap as well. Keep the limits in `plans.ts` as the single source.

**Neon HTTP driver for every request:**
- Current capacity: Each `withOrgContext` call creates a new `neon()` client (`apps/worker/src/db/client.ts`).
- Limit: Many small transactions per request, which adds round trips. Matters most for upload.
- Scaling path: Reuse one client per request, and batch statements where the transaction helper allows it.

## Dependencies at Risk

**SheetJS (`xlsx`) for XLSX parsing:**
- Risk: The `xlsx` package is parsed from user-supplied files. Historical advisories have affected SheetJS parsing of crafted files, and it is not maintained on the npm registry in the same way as mainstream packages.
- Impact: A crafted XLSX upload could cause a crash or resource use in the worker.
- Migration plan: Pin the version, keep the 5 MB upload cap, and consider a maintained parser (for example ExcelJS) or CSV-only uploads for FRED exports if the XLSX format is not required. Verify current advisories with `npm audit --prefix apps/worker`.

**Pinned `xlsx` with unknown patch level:**
- Risk: The worker and web app can depend on different releases of shared libraries. Check both `apps/worker/package.json` and `apps/web/package.json` before relying on the same behaviour.
- Impact: Divergent parsing if the web app ever parses files client-side.
- Migration plan: Keep parsing in the worker only.

## Missing Critical Features

**No automated database migration on deploy:**
- Problem: Migrations in `apps/worker/src/db/migrations/` are applied manually, and CI does not verify the schema.
- Blocks: Safe, repeatable deploys and environment parity checks.

**No end-to-end test of the upload-to-match flow:**
- Problem: Worker tests mock the database. Web tests mock the API.
- Blocks: Catching RLS policy regressions and SQL errors before deploy.

## Test Coverage Gaps

**Partial-write failure in upload:**
- What's not tested: A failure in the second or third write of `upload.ts` leaves the earlier writes committed.
- Files: `apps/worker/src/routes/upload.ts`, `apps/worker/src/__tests__/upload.test.ts`
- Risk: Silent data loss for a store, as described under Tech Debt.
- Priority: High

**Webhook handler failure after dedupe:**
- What's not tested: A DB error inside the event handler, followed by a Stripe retry.
- Files: `apps/worker/src/routes/webhook.ts`, `apps/worker/src/__tests__/webhook.test.ts`
- Risk: Subscription changes lost permanently.
- Priority: High

**Concurrent match runs:**
- What's not tested: Two simultaneous `POST /api/match` calls against the same org near the usage limit.
- Files: `apps/worker/src/routes/match.ts`, `apps/worker/src/__tests__/match.test.ts`
- Risk: Limit bypass for free and pro tiers.
- Priority: Medium

**RLS policies:**
- What's not tested: That a query with a different `org_id` in claims returns no rows for every tenant table.
- Files: `apps/worker/src/db/schema.sql`
- Risk: Cross-tenant data exposure if a policy is missing on a new table.
- Priority: High

**Web components with large logic:**
- What's not tested: `apps/web/src/pages/MatchPage.tsx` has only a gate test (`MatchPage.ee-gate.test.tsx`). Filtering and results rendering are untested.
- Files: `apps/web/src/pages/MatchPage.tsx`
- Risk: Regressions in the primary user flow.
- Priority: Medium

---

*Concerns audit: 2026-12-28*
