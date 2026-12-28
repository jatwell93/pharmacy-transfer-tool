---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
# Testing Patterns

**Analysis Date:** 2026-12-28

## Test Framework

**Runner:**
- Vitest in both apps. `apps/web/package.json` pins `vitest` `^4.1.5`; `apps/worker/package.json` pins `vitest` `^4.1.2`.
- Web config: `apps/web/vitest.config.ts`. Environment is `jsdom`, `globals: true`, setup file `./src/__tests__/setup.ts`, which imports `@testing-library/jest-dom`. The React plugin is loaded.
- Worker config: `apps/worker/vitest.config.ts`. Uses `cloudflarePool` from `@cloudflare/vitest-pool-workers` with `wrangler.configPath: './wrangler.jsonc'`. Tests run inside the Workers runtime, not Node.
- Assertion library: Vitest `expect`, plus `@testing-library/jest-dom` matchers in the web app.
- Web component testing: `@testing-library/react` (`render`, `screen`, `fireEvent`, `waitFor`).

**Run Commands:**
```bash
npm test --prefix apps/web                  # Run all web tests (vitest run)
npm test --prefix apps/web -- --run         # Same, explicit single run
npm test --prefix apps/worker -- --run      # Run all worker tests once (CI form)
npm test --prefix apps/worker               # Worker tests in watch mode (no --run)
npm run typecheck --prefix apps/web         # tsc -b --noEmit
npm run typecheck --prefix apps/worker      # tsc --noEmit
npm run build --prefix apps/web             # vite build (CI runs this too)
```
- Coverage: no coverage script, no `@vitest/coverage-*` dependency, and no coverage config. Not detected.
- CI (`.github/workflows/ci.yml`) runs worker typecheck, worker tests, web typecheck, web tests, and the web build, in that order. Run them all before opening a PR.

## Test File Organization

**Location:**
- Worker: all tests are in `apps/worker/src/__tests__/`. Nothing is co-located.
- Web: two patterns coexist.
  - Co-located with the component: `apps/web/src/components/UploadModal.test.tsx`, `apps/web/src/components/DeadStockScorecard.test.tsx`, `apps/web/src/components/EthicalExchangePDF.test.tsx`, `apps/web/src/pages/MatchPage.ee-gate.test.tsx`
  - Centralised: `apps/web/src/__tests__/BillingPage.test.tsx`, `apps/web/src/__tests__/UpgradeModal.test.tsx`, plus the shared `apps/web/src/__tests__/setup.ts`
- For a new web component, co-locate the test next to it. For a new worker module, add `apps/worker/src/__tests__/<module>.test.ts`.

**Naming:**
- `<module-or-route>.test.ts` in the worker (`match.test.ts`, `webhook.test.ts`, `fred-crypto.test.ts`)
- `<ComponentName>.test.tsx` in the web app
- Test file names mirror the source module, not the route path. For example, `dead-stock-summary.test.ts` covers `apps/worker/src/routes/dead-stock-summary.ts`.

**Quote style in tests:**
- Worker test files use double quotes (`import { describe, it, expect, vi, beforeEach } from "vitest";`). Worker source uses single quotes.
- Web test files use single quotes, matching web source.

**Structure:**
```
apps/worker/src/__tests__/
├── setup and mocks are inline at the top of each file (no shared setup file)
├── auth.test.ts, upload.test.ts, match.test.ts, webhook.test.ts, ...
apps/web/src/__tests__/
├── setup.ts                 # jest-dom import only
├── BillingPage.test.tsx
└── UpgradeModal.test.tsx
apps/web/src/components/
└── UploadModal.test.tsx     # co-located
```

## Test Structure

**Suite Organization (worker, from `apps/worker/src/__tests__/match.test.ts`):**
```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";

vi.mock("../db/client", () => ({
  withOrgContext: vi.fn(),
}));

import { withOrgContext } from "../db/client";
import { clerkAuth, requireOrg } from "../middleware/auth";
import matchRoute from "../routes/match";
import type { Env, Variables } from "../types";

function buildApp() {
  const app = new Hono<{ Bindings: Env; Variables: Variables }>();
  app.use("/api/*", clerkAuth, requireOrg);
  app.route("/api", matchRoute);
  return app;
}

const TEST_ENV = {
  DATABASE_URL: "postgres://test",
  CLERK_SECRET_KEY: "sk_test",
  CLERK_PUBLISHABLE_KEY: "pk_test",
  ALLOWED_ORIGIN: "http://localhost:5173",
};

describe("POST /api/match", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // per-test defaults set here
  });

  it("returns 400 when monthsCoverTarget is missing from body", async () => {
    const app = buildApp();
    const res = await app.request("/api/match", { method: "POST", body: JSON.stringify({}), headers: { "Content-Type": "application/json" } }, TEST_ENV);
    expect(res.status).toBe(400);
  });
});
```
- Each route file gets one top-level `describe("METHOD /api/path", ...)` block. Individual cases are `it("returns <status> when <condition>", ...)`. Keep this phrasing: the name states the status and the trigger.
- Use `beforeEach(() => { vi.clearAllMocks(); ... })` to reset call history and set the default mock return values for the test.
- Web tests use the same `describe` / `it` shape and reset mocks in `beforeEach` (`apps/web/src/__tests__/BillingPage.test.tsx`).

**Patterns:**
- Setup: build a fresh Hono app per test with `buildApp()`. Pass bindings as the third argument to `app.request(path, init, env)`.
- Teardown: none beyond `vi.clearAllMocks()`. Restore mutated globals explicitly when a test changes them. `BillingPage.test.tsx` redefines `window.location` in `beforeEach`.
- Assertions: check `res.status`, then parse the body with `(await res.json()) as { error: string }` and check `body.error` with `toContain`. Check `body.field` when the route returns one.

## Mocking

**Framework:** Vitest's `vi` (`vi.mock`, `vi.fn`, `vi.mocked`, `vi.clearAllMocks`).

**Worker patterns (from `apps/worker/src/__tests__/upload.test.ts` and `match.test.ts`):**
```typescript
// Clerk: middleware is a passthrough; getAuth returns a fixed user and org.
vi.mock("@hono/clerk-auth", () => ({
  clerkMiddleware: (_opts?: unknown) => {
    return async (_c: unknown, next: () => Promise<void>) => {
      await next();
    };
  },
  getAuth: () => ({ userId: "user_test", orgId: "org_test" }),
}));

// Database: withOrgContext is a vi.fn; queue results per call with mockResolvedValueOnce.
vi.mock("../db/client", () => ({
  withOrgContext: vi.fn(),
}));
const mockedWithOrgContext = vi.mocked(withOrgContext);
mockedWithOrgContext
  .mockResolvedValueOnce(undefined)   // call 1: org upsert
  .mockResolvedValueOnce([])          // call 2: SELECT stores
  .mockResolvedValueOnce(undefined);  // call 3: INSERT

// Direct NEON transactions (match.ts, webhook.ts): mock the neon() factory.
const mockMatchTransaction = vi.fn();
vi.mock("@neondatabase/serverless", () => ({
  neon: vi.fn(() => ({ transaction: mockMatchTransaction })),
}));
```
- The worker mocks the database layer and the auth layer. It does not run a live NEON connection.
- Mock call order matters. Comments in the test list the expected call sequence (`// Call sequence: org upsert, SELECT (no store), INSERT store, DELETE rou_data, INSERT rou_data`). Keep that comment when you add a call.

**Web patterns (from `apps/web/src/components/UploadModal.test.tsx`):**
```typescript
vi.mock('../hooks/useFetch', () => ({
  useFetch: vi.fn(),
}));
vi.mock('@clerk/react', () => ({
  useAuth: vi.fn(() => ({ getToken: vi.fn(async () => 'tok') })),
}));

import { useFetch } from '../hooks/useFetch';
const mockUseFetch = vi.mocked(useFetch);
```
- Mock the hook (`useFetch`, `useUsage`) rather than Clerk or `fetch` where possible. The component test then controls responses with a `vi.fn` that returns `{ ok, status, json }`.
- Mock child layout components when the test is about the page body: `vi.mock('../components/AppShell', () => ({ default: ({ children }) => <div>{children}</div> }))` in `apps/web/src/__tests__/BillingPage.test.tsx`.
- Mock the module default export as `{ default: ... }` when the component uses a default export.

**What to Mock:**
- Clerk auth (`@hono/clerk-auth` in the worker; `@clerk/react` or `useFetch` in the web app)
- Database access (`withOrgContext`, `neon`)
- Network calls made from hooks (`useFetch`), and `window.location` for redirect or query-string logic
- Child components that are not under test (`AppShell`)

**What NOT to Mock:**
- The Hono routing, the route handler itself, and the middleware chain under test. Build the real app with `buildApp()`.
- The pure matching algorithm in `apps/worker/src/matcher.ts`. Its tests (`apps/worker/src/__tests__/matcher.test.ts`) call the real function with fixture data.
- The file parser. `apps/worker/src/__tests__/parser.test.ts` runs the real `apps/worker/src/lib/parser.ts` on inline CSV content.
- The test subject for pure helpers such as `toBool` and `computeReportingPeriod`

## Fixtures and Factories

**Test Data:**
- Inline per test. No shared factory module and no fixtures directory exists. Not detected.
- Typed fixture objects are declared at the top of the file. From `apps/web/src/components/UploadModal.test.tsx`:
  ```typescript
  const existingStore: Store = {
    id: 'store-uuid-1234',
    name: 'Balwyn',
    storeNumber: '001',
    createdAt: '2026-01-01T00:00:00Z',
    rouUploadedAt: '2026-05-01T00:00:00Z',
    dsUploadedAt: '2026-05-01T00:00:00Z',
  };
  ```
- Helpers build test inputs locally. `makeFile(name = 'ds.csv')` in `UploadModal.test.tsx` builds a `File`. Worker upload tests build `FormData` with `new File(["sku,rou,soh\nABC,1,5"], "rou.csv", { type: "text/csv" })`.
- Large-payload tests generate content in code, e.g. `"a".repeat(6 * 1024 * 1024)`, so the test does not depend on a file on disk.

**Location:**
- Fixtures are declared inside the test file that uses them. Put a fixture that several files need in its own module under `__tests__/` and import it. None exists yet.

## Coverage

**Requirements:** None enforced. No threshold in any config or CI step.

**View Coverage:** Not configured. Coverage tooling is not installed in either app, so there is no project command for it.

## Test Types

**Unit Tests:**
- Pure modules in the worker: `matcher.ts`, `lib/parser.ts`, `lib/fred-crypto.ts`, `lib/utils.ts`, `lib/plans.ts`. Real implementations, no mocks, inline inputs.
- Web pure logic: `apps/web/src/components/pdfTheme.ts` is covered indirectly through `EthicalExchangePDF.test.tsx`.

**Integration Tests (route level):**
- Worker route tests are the main integration layer. Each one builds a Hono app with the real middleware chain (`clerkAuth`, `requireOrg`) and the real route, mocks only the database and Clerk, and calls `app.request(...)`. Examples: `apps/worker/src/__tests__/upload.test.ts`, `billing.test.ts`, `webhook.test.ts`, `scorecard.test.ts`.
- Tests run inside the Workers runtime through `@cloudflare/vitest-pool-workers`, which matches production behaviour for `Request`, `Response`, `File`, and `FormData`.

**Component Tests (web):**
- React Testing Library with jsdom. Render the component, drive it with `fireEvent`, and assert with `screen` queries. Use `waitFor` for async state. Examples: `apps/web/src/components/UploadModal.test.tsx`, `apps/web/src/components/DeadStockScorecard.test.tsx`.
- Prefer role and text queries (`getByRole`, `getByText`) over test IDs. The components use accessible names (`aria-hidden`, `type="button"`).

**E2E Tests:**
- Not used. No Playwright, Cypress, or equivalent config exists. Not detected.

**Gating tests:**
- `apps/web/src/pages/MatchPage.ee-gate.test.tsx` covers the Enterprise/Pro feature gate on the match page. Changes to plan gating should extend this file.

## Common Patterns

**Async Testing (worker):**
```typescript
it("returns 200 with ok:true for valid ROU upload", async () => {
  const app = buildApp();
  mockedWithOrgContext.mockResolvedValueOnce(undefined);
  const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean };
  expect(body.ok).toBe(true);
});
```

**Async Testing (web):**
```typescript
fireEvent.click(screen.getByRole('button', { name: /upload files/i }));
await waitFor(() => expect(screen.getByText(/uploaded/i)).toBeInTheDocument());
```

**Error Testing (worker):**
- Assert the status code and the `error` field. Where the route sets one, also assert `field`:
```typescript
expect(res.status).toBe(413);
const body = (await res.json()) as { error: string; field: string };
expect(body.error).toContain("File too large");
expect(body.field).toBe("rouFile");
```
- For the 500 path, mock the database call to reject (`mockRejectedValueOnce(new Error(...))`) and assert the generic message, not the thrown error text. The route logs the real error and returns the safe message.

**Error Testing (web):**
- Make the mocked `fetch` return `{ ok: false, status: 4xx, json: async () => ({ error: '...' }) }` and assert the error text appears in the UI. The hook surfaces `body.error` as the message.

**Dynamic mock state:**
- Use `mockResolvedValueOnce` to script a sequence of database results, one per call, in the order the route makes them. When a route makes a different number of calls on a branch, set up the calls for that branch in the test.

**Runtime notes:**
- Worker tests run in workerd. Do not add Node-only APIs (`fs`, `process.env`) to worker tests. Pass configuration through the `env` argument to `app.request`.
- Web tests run in jsdom. Browser APIs such as `window.location` must be redefined per test when a test depends on them.

---

*Testing analysis: 2026-12-28*
