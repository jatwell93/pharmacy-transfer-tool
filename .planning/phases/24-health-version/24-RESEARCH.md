# Phase 24: Health Version - Research

**Researched:** 2026-12-28
**Domain:** Hono worker JSON response, React hook and app shell label, software factory limits
**Confidence:** HIGH (both changes and their tests were run in a throwaway copy of the apps)

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

### Scope and plan shape
- **D-01:** Two small plans. `24-01` adds a version field to `GET /api/health` (`apps/worker/src/routes/health.ts`). `24-02` shows that version in the web app.
- **D-02:** Each plan adds its own test.
- **D-03:** Both plans are `autonomous: true`, with no `checkpoint:*` tasks.
- **D-04:** `24-02` depends on `24-01`, written in the short form `depends_on: [01]`, so the factory's handling of short dependencies is exercised.

### Version value
- **D-05:** The version is the `version` field of `apps/worker/package.json` (`0.0.1` today). The file is read, never edited.

### Factory limits
- **D-06:** Neither plan edits a protected path (`protected_paths` in `factory.config.yml`, plus the factory baseline), so no owner task is created.

### Claude's Discretion
- Where and how the web app shows the version.
- The response field name and shape, as long as the existing `orgId` field stays.

### Deferred Ideas (OUT OF SCOPE)
- `factory.yml` (`pr: per-change`), the `factory:health-version` label and the plan PR are owner steps after planning, not plan tasks.
- A per-deploy version (Cloudflare version metadata) is out: it needs a `wrangler.jsonc` edit, which is a protected path.
</user_constraints>

<phase_requirements>
## Phase Requirements

No requirement IDs are mapped (TBD). Plans can use `requirements: []` and trace to D-01 to D-06 above. `.planning/REQUIREMENTS.md` has nothing to tick for this phase. [VERIFIED: search of `.planning/REQUIREMENTS.md` for "health" and "Phase 24" returned no lines]
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- Two independent npm apps with no root `package.json`. Run commands from the repo root with `--prefix apps/web` or `--prefix apps/worker`.
- TypeScript `strict` in both apps. The web app also fails on unused locals and parameters.
- Components are PascalCase files, hooks are `useX.ts`, worker routes are kebab-case files in `src/routes/`.
- JSX uses the automatic runtime: import only the React names used, never `React` itself.
- Worker tests live in `apps/worker/src/__tests__/` (Workers runtime). Web tests sit next to the component or in `apps/web/src/__tests__/` (jsdom).
- Colours come from CSS variables such as `var(--ink)`. See `DESIGN.md`.
- API errors are JSON `{ error }`.
- Web code calls the API through `hooks/useFetch.ts`, not `fetch` directly.
- Every `/api/*` route passes `clerkAuth` then `requireOrg`. Keep that order. Never take an org id from the body or query.
- Factory runs follow the `run-spec` skill and `AGENTS.md`, not GSD commands.

## Summary

Both changes work as the codebase stands. The worker can import the `version` field from its own `package.json` with **no change** to `tsconfig.json`, `wrangler.jsonc`, `vitest.config.ts` or `package.json`. With a named import (`import { version } from '../../package.json'`), the deployed bundle contains only `var version = "0.0.1";`. With a default import, the whole `package.json` (name, scripts, dependencies) is inlined. Use the named import. [VERIFIED: scratch copy, TypeScript 6.0.2, vitest 4.1.12, wrangler 4.177.0 `deploy --dry-run`]

For the web app, put the label in the `AppShell` sidebar footer, fed by a small `useApiVersion` hook. `AppShell` wraps all four signed-in, org-required pages, and every existing test that renders one of those pages mocks `AppShell`, so no existing test changes. The new `AppShell` test failed (5 of 5) without the change and the full web suite passed (29 of 29) with it, plus type check and build. [VERIFIED: scratch copy]

**Primary recommendation:** `24-01` returns `{ orgId, version }` using the named JSON import. `24-02` shows `API v{version}` in the sidebar footer and shows nothing on any failure or missing field.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Version value | API / Backend (worker) | — | D-05 makes the worker's `package.json` the source; it is inlined at bundle time |
| Reading the version | Browser / Client | API / Backend | Hook calls `/api/health` with the Clerk token |
| Showing the version | Browser / Client | — | A label in `AppShell` |

## Standard Stack

No new dependencies. Adding one would need a protected lockfile edit.

| Library | Version in use | Role here |
|---------|---------------|-----------|
| hono | `^4.12.9` | Health route |
| typescript (worker) | 6.0.2 installed | JSON import type check |
| vitest (worker) with `@cloudflare/vitest-pool-workers` | 4.1.12 / `^0.23.0` | Worker test |
| react / react-router | `^19.3.1` / `^7.0.0` | Web label |
| vitest (web) with `@testing-library/react` | `^4.1.5` / `^16.3.3` | Web test |

## Package Legitimacy Audit

Not applicable: this phase installs no packages. **Removed [SLOP]:** none. **Flagged [SUS]:** none.

## Architecture Patterns

### System Architecture Diagram

```
apps/worker/package.json "version"
        | (inlined by the bundler at build time, named import)
        v
GET /api/health  <-- clerkAuth (401) <-- requireOrg (403) <-- Authorization: Bearer <token>
        |  { orgId, version }                                          ^
        v                                                              |
useApiVersion() --- useFetch() -----------------------------------------
        |
        +-- ok and typeof version === 'string' --> AppShell footer "API v0.0.1"
        +-- refused / network error / not JSON / no field --> nothing
```

### Recommended file changes

| Plan | File | Change |
|------|------|--------|
| 24-01 | `apps/worker/src/routes/health.ts` | Import `version`, add it to the JSON |
| 24-01 | `apps/worker/src/__tests__/health.test.ts` | Assert `body.version` equals the imported version |
| 24-02 | `apps/web/src/hooks/useApiVersion.ts` (new) | Fetch and return `string \| null` |
| 24-02 | `apps/web/src/components/AppShell.tsx` | Call the hook, render the label |
| 24-02 | `apps/web/src/__tests__/AppShell.test.tsx` (new) | Label shown, and hidden on each failure |

None of these is a protected path.

### Plan frontmatter and factory parsing

- `24-01`: `wave: 1`, `depends_on: []`. `24-02`: `wave: 2`, `depends_on: [01]`. Both `autonomous: true`.
- The unquoted `[01]` works in both readers. The factory's `parsePlan` yields `[1]`, which its `dependencyId` turns into task `24.1`. GSD's `extractFrontmatter` yields `["01"]`, which `phase-plan-index` resolves as an in-phase plan number. [VERIFIED: ran both parsers this session; the resolution step was read in factory `adapters/gsd.js` (`dependencyId`, commit `a3aef3d`) and `.claude/gsd-core/bin/lib/phase.cjs:723-727`]
- The factory takes a task title from the ROADMAP plan line, else from the first line of the plan's `<objective>`. A ROADMAP line must match `- [ ] 24-01-PLAN.md — description`. [VERIFIED: factory `adapters/gsd.js`, `PLAN_LINE` and `titleOf`]

## Protected Paths (the factory may not edit)

Factory baseline, from `lib/baseline.js` at the pinned commit [VERIFIED: factory repository at `a3aef3d`]:

DATA_q7Lm2xVd_START
```js
const BASELINE = [
  '.github/**',
  '.claude/**',
  // The git hooks that refuse commits and pushes to the default branch.
  '.githooks/**',
  'AGENTS.md',
  'CLAUDE.md',
  'factory.config.yml',
];
```
DATA_q7Lm2xVd_END

Project list [VERIFIED: `factory.config.yml:16-27`]:

DATA_n4Rw8cTj_START
```yaml
protected_paths:
  # The install and the gates run these, so they execute on the PR branch.
  - apps/web/package.json
  - apps/web/package-lock.json
  - apps/web/vite.config.ts
  - apps/web/vitest.config.ts
  - apps/worker/package.json
  - apps/worker/package-lock.json
  - apps/worker/vitest.config.ts
  # Deploy settings.
  - apps/web/wrangler.jsonc
  - apps/worker/wrangler.jsonc
```
DATA_n4Rw8cTj_END

The phase's `factory.yml` can add `no_go` entries (the file does not exist yet), and the run may never edit that file. `apps/worker/tsconfig.json` is not protected, and needs no change anyway.

## Finding 1: Importing `package.json` in the worker

In-repo values [VERIFIED: `apps/worker/package.json:3`, `apps/worker/tsconfig.json:4-5,13`]:

DATA_h2Kp9sQa_START
```
"version": "0.0.1",
"module": "ESNext",
"moduleResolution": "bundler",
"include": ["src/**/*.ts", "worker-configuration.d.ts"],
```
DATA_h2Kp9sQa_END

| Check | Result |
|-------|--------|
| `tsc --noEmit` with the import, tsconfig unchanged | Passes |
| Same, with `--resolveJsonModule false` | `error TS2732: Cannot find module '../../package.json'` |
| vitest workers pool, all worker tests | 13 files, 219 tests pass |
| New assertion with the old route | Fails: `expected undefined to be '0.0.1'` |
| Dry-run bundle, named import | `var version = "0.0.1";` only |
| Dry-run bundle, default import | `var package_default = { name: ..., version: ..., scripts: ... }` (whole file) |

It works without the option because TypeScript 6.0.2 computes `resolveJsonModule` as true when `moduleResolution` is `bundler` [VERIFIED: `typescript/lib/_tsc.js`, `computedOptions.resolveJsonModule`]. The online CLI reference lists the default as `false`, so trust the compiler and the run above, and do not add the option. esbuild (wrangler's bundler) documents that a named JSON import lets it drop the unused properties [CITED: https://esbuild.github.io/content-types/#json].

A build that shows `devDependencies` once in the bundle is not this file: it comes from the `pg` package's own metadata, already present via a dependency.

## Finding 2: Test setup and making each test fail first

**Worker.** `vitest.config.ts` uses `cloudflarePool` with `wrangler.jsonc`. `health.test.ts` mocks `@hono/clerk-auth`, mounts `clerkAuth`, `requireOrg` and `healthRoute` on a fresh Hono app, and calls `app.request`. It needs no `.dev.vars`. Assert against the imported version, not a literal, so a version bump does not break it. It still fails without the change.

**Web.** `vitest.config.ts` uses jsdom, `globals: true`, and `src/__tests__/setup.ts` (jest-dom). No existing test renders `AppShell`: `BillingPage.test.tsx`, `UpgradeModal.test.tsx` and `MatchPage.ee-gate.test.tsx` all `vi.mock('../components/AppShell', ...)`, and `Dashboard` and `UploadPage` have no tests. So the new test must render `AppShell` itself, inside `MemoryRouter`, with `useFetch` and `@clerk/react` (`UserButton`, `SignOutButton`) mocked. Testing through `AppShell` proves the wiring, which a hook-only test would not.

## Finding 3: Web placement and `useFetch` behaviour

`useFetch` [VERIFIED: `apps/web/src/hooks/useFetch.ts:12-21`]:

DATA_c5Yb3nGe_START
```ts
  return useCallback(async (endpoint: string, options?: RequestInit): Promise<Response> => {
    const token = await getTokenRef.current();
    return fetch(`${import.meta.env.VITE_WORKER_URL}${endpoint}`, {
      ...options,
      headers: {
        ...options?.headers,
        Authorization: `Bearer ${token}`,
      },
    });
  }, []); // empty deps — function is created once, ref keeps getToken current
```
DATA_c5Yb3nGe_END

- The callback is stable, so an effect depending on it runs once per mount.
- It returns the raw `Response`. It does not check `res.ok` and catches nothing: a network or CORS failure rejects, and so does a `getToken` error.
- With no active org the worker answers 403 [VERIFIED: `apps/worker/src/middleware/auth.ts:34-35`]: `return c.json({ error: 'Active Clerk organisation required' }, 403);`. A missing or bad token gets 401.
- In normal use `AppShell` only renders on `/`, `/upload`, `/match` and `/billing`, all `ProtectedRoute requireOrg={true}` [VERIFIED: `apps/web/src/App.tsx:19-38`], so an org is present.
- `AppShell` is rendered by each page, so it remounts on navigation and asks again. StrictMode doubles the call in development. This is a cheap GET with no database work; do not add a cache (module-level state would leak between tests).

**Placement.** Sidebar footer, under Sign out (`AppShell.tsx:143-159`). It is visible on desktop and inside the drawer below 1024px. Label it `API v0.0.1`: the number is the worker's, and the web app's own `package.json` says `0.1.0`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead |
|---------|-------------|-------------|
| Getting the version into the worker | A hard-coded constant, a generate script, or a wrangler `define` (protected file) | Named JSON import |
| Authenticated request | Direct `fetch` and token handling | `useFetch` |

## Common Pitfalls

1. **Default-importing `package.json`.** Inlines the whole file into the deployed worker. Use `import { version }`.
2. **`beforeEach(() => fetchApi.mockReset())`.** `mockReset()` returns the mock, and vitest runs a function returned from `beforeEach` as a teardown. In the trial run this called the rejecting mock after the test and failed "request fails". Write it with braces.
3. **An unstable `useFetch` mock.** The existing pattern `useFetch: vi.fn(() => vi.fn())` returns a new function per render. An effect depending on it would run again after every re-render. Return one hoisted `vi.fn()`.
4. **Assuming the field is there.** Web and worker deploy separately, so a new web build can talk to an older worker. Check `typeof data.version === 'string'`, or the label reads `API vundefined`.
5. **Skipping the `catch`.** A rejected request or a non-JSON body becomes an unhandled rejection.
6. **Negative tests that pass before the hook runs.** Wait for `fetchApi` to have been called, then flush, before asserting the label is absent. Written this way they also fail without the change.
7. **`<verify>` commands the runner denies.** `run-spec` says the runner denies most plan verify commands and uses the `gates` commands, one per call, with no `cd` chain. Write `<verify>` with those exact commands.
8. **`.env` files in `<read_first>`.** `run-spec` forbids reading `.env` files, and a local guard blocks `.env.example` too. The variable names are already in `CLAUDE.md`.
9. **Roadmap text for this phase.** It still says `Goal: [To be planned]` and `Depends on: Phase 23`. CONTEXT.md says this trial runs before Phase 20 goes to the factory, so the dependency line is a placeholder. Set the goal, correct the dependency to none, add the two plan lines, and set the Progress row to `0/2`.
10. **STATE.md blockers.** The listed blockers concern deploying Phase 20 and do not stop building Phase 24. `run-spec` reads that section before each task, so a plan can say this in one line.

## Code Examples

All of these were run in the scratch copy.

### 24-01: route

```ts
// apps/worker/src/routes/health.ts
import { version } from '../../package.json';

healthRoute.get('/health', (c) => {
  const orgId = c.get('orgId');
  return c.json({ orgId, version });
});
```

### 24-01: test additions

```ts
import { version } from "../../package.json";
// inside the existing test
const body = (await res.json()) as { orgId: string; version: string };
expect(body.orgId).toBe("org_456");
expect(body.version).toBe(version);
```

### 24-02: hook

```ts
// apps/web/src/hooks/useApiVersion.ts
import { useEffect, useState } from 'react';
import { useFetch } from './useFetch';

/** The worker's version from /api/health, or null while loading or when it cannot be read. */
export function useApiVersion(): string | null {
  const fetchApi = useFetch();
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetchApi('/api/health');
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown };
        if (typeof data.version === 'string') setVersion(data.version);
      } catch {
        // Informational only: show nothing when the API cannot be read.
      }
    }
    void load();
  }, [fetchApi]);

  return version;
}
```

### 24-02: AppShell

```tsx
import { useApiVersion } from '../hooks/useApiVersion';
// in the component body
const apiVersion = useApiVersion();
// in the sidebar footer, directly after </SignOutButton>
{apiVersion && <p className="px-5 pt-1 text-xs text-[var(--ink-muted)]">API v{apiVersion}</p>}
```

### 24-02: test

```tsx
// apps/web/src/__tests__/AppShell.test.tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import AppShell from '../components/AppShell';

// One stable function: the real useFetch returns a memoised callback.
const { fetchApi } = vi.hoisted(() => ({ fetchApi: vi.fn() }));

vi.mock('../hooks/useFetch', () => ({ useFetch: () => fetchApi }));
vi.mock('@clerk/react', () => ({
  UserButton: () => null,
  SignOutButton: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function renderShell() {
  render(
    <MemoryRouter>
      <AppShell>page</AppShell>
    </MemoryRouter>,
  );
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

describe('AppShell API version', () => {
  // Braces matter: a function returned from beforeEach is run as a teardown.
  beforeEach(() => {
    fetchApi.mockReset();
  });

  it('shows the version returned by /api/health', async () => {
    fetchApi.mockResolvedValue(jsonResponse({ orgId: 'org_1', version: '9.8.7' }));

    renderShell();

    expect(await screen.findByText('API v9.8.7')).toBeInTheDocument();
    expect(fetchApi).toHaveBeenCalledWith('/api/health');
  });

  it.each([
    ['the request is refused', () => Promise.resolve(jsonResponse({ error: 'no org', version: '9.8.7' }, 403))],
    ['the request fails', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the worker sends no version', () => Promise.resolve(jsonResponse({ orgId: 'org_1' }))],
    ['the body is not JSON', () => Promise.resolve(new Response('<!doctype html>'))],
  ])('shows no version when %s', async (_name, respond) => {
    fetchApi.mockImplementation(respond);

    renderShell();
    await waitFor(() => expect(fetchApi).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.queryByText(/API v/)).not.toBeInTheDocument();
  });
});
```

## State of the Art

Out of scope, noted only: `npm ci` for the worker warns that `@cloudflare/vitest-pool-workers` has been renamed to `@cloudflare/vitest-plugin`. Changing it edits protected files.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The GitHub runner behaves like the local run for these gates (local: Node 22.20.0 on Windows; runner: Node 22) [ASSUMED] | Validation Architecture | A gate fails in the factory run; the trial would surface it |
| A2 | Nothing deploys the worker on merge (no deploy step in `.github/workflows/ci.yml`); hosting-side Git integrations were not checked [ASSUMED] | Pitfall 4 | None for the plans: the web app tolerates either deploy order |

## Open Questions

None.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node | Both apps | yes | 22.20.0 local | — |
| npm | Install, gates | yes | 11.7.0 | — |
| wrangler | Worker tests, dry run | yes (lockfile install) | 4.177.0 | — |

No database, Clerk key or other service is needed by the tests.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | vitest in both apps (workers pool for the worker, jsdom for the web) |
| Config file | `apps/worker/vitest.config.ts`, `apps/web/vitest.config.ts` |
| Quick run command | `npm test --prefix apps/worker -- --run health` and `npm test --prefix apps/web -- AppShell` |
| Full suite command | The five `gates` below |

Gates [VERIFIED: `factory.config.yml:10-15`]:

DATA_w6Jd1fRs_START
```yaml
gates:
  - run: npm test --prefix apps/worker -- --run
  - run: npm run typecheck --prefix apps/worker
  - run: npm test --prefix apps/web
  - run: npm run typecheck --prefix apps/web
  - run: npm run build --prefix apps/web
```
DATA_w6Jd1fRs_END

### Decisions to Test Map

| ID | Behavior | Test Type | Automated Command | File Exists? |
|----|----------|-----------|-------------------|-------------|
| D-01, D-05 | `/api/health` returns `orgId` and the package version | integration | `npm test --prefix apps/worker -- --run` | yes, extend `health.test.ts` |
| D-01 | `AppShell` shows the version | component | `npm test --prefix apps/web` | no, new in 24-02 |
| D-01 | No label on refusal, network error, non-JSON or missing field | component | `npm test --prefix apps/web` | no, new in 24-02 |
| D-06 | No protected path touched | factory check | run by `run-spec` (`check-no-go.js`) | n/a |

### Sampling Rate

- **Per task commit:** the gates for the app the task touched.
- **Per plan and before push:** all five gates.
- **Phase gate:** all five green before `/gsd-verify-work`.

### Wave 0 Gaps

None. Both test frameworks are in place; `AppShell.test.tsx` is created by 24-02 itself. Baseline before the change: worker 219 tests pass, web 24 tests pass.

## Security Domain

| ASVS Category | Applies | Control |
|---------------|---------|---------|
| V2 Authentication | yes | Existing `clerkAuth` on `/api/*` |
| V3 Session Management | no | Clerk, unchanged |
| V4 Access Control | yes | Existing `requireOrg`; keep the route behind it |
| V5 Input Validation | yes (client side) | `typeof version === 'string'` on the response; React escapes the text |
| V6 Cryptography | no | — |

| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| Dependency and script list leaking into the bundle | Information disclosure | Named JSON import |
| Version disclosure | Information disclosure | Only signed-in org members can read it |
| Health route made public while editing | Elevation of privilege | Do not move the mount in `index.ts`; 24-01 does not edit that file |

## Sources

### Primary (HIGH confidence)
- Repository files read this session, cited above with line ranges.
- Factory repository at the pinned commit `a3aef3d`: `scripts/check-no-go.js`, `lib/baseline.js`, `adapters/gsd.js`.
- Runs in a throwaway copy of both apps (tests, type checks, web build, `wrangler deploy --dry-run`). The working tree was not modified.

### Secondary (MEDIUM confidence)
- https://esbuild.github.io/content-types/#json (named JSON imports and tree-shaking)
- https://www.typescriptlang.org/tsconfig/resolveJsonModule.html (describes the option; does not state the TypeScript 6 default, hence the compiler check)

Context7 was not used (unavailable in this environment).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH, existing dependencies only
- Architecture: HIGH, both changes run end to end in a scratch copy
- Pitfalls: HIGH, most were reproduced; deploy behaviour is assumed

**Research date:** 2026-12-28
**Valid until:** 2027-01-27, or until the factory pin or TypeScript major changes
