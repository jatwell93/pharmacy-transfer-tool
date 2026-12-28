---
last_mapped_commit: db9c13b7c0d3da8b9b77f3e426882897e710dea2
last_mapped_at: 2026-12-28
---
# Coding Conventions

**Analysis Date:** 2026-12-28

## Naming Patterns

**Files:**
- React components: PascalCase `.tsx`, one component per file, e.g. `apps/web/src/components/StoreCard.tsx`, `apps/web/src/components/UploadModal.tsx`
- React hooks: camelCase starting with `use`, `.ts` extension, e.g. `apps/web/src/hooks/useFetch.ts`, `apps/web/src/hooks/useMatchRun.ts`
- Pages: PascalCase in `apps/web/src/pages/`, e.g. `MatchPage.tsx`, `BillingPage.tsx`
- Pure helpers and PDF theme modules: camelCase, e.g. `apps/web/src/components/pdfTheme.ts`
- Worker route modules: kebab-case in `apps/worker/src/routes/`, e.g. `dead-stock-summary.ts`, `match.ts`, `upload.ts`
- Worker library and core modules: lowercase single words or kebab-case, e.g. `apps/worker/src/lib/parser.ts`, `apps/worker/src/lib/fred-client.ts`, `apps/worker/src/matcher.ts`
- Migrations: numbered, kebab-case SQL, e.g. `apps/worker/src/db/migrations/004-fred-integration.sql`
- Tests: `*.test.ts` / `*.test.tsx`. Web tests sit beside the component (`apps/web/src/components/UploadModal.test.tsx`) or in `apps/web/src/__tests__/`. Worker tests live in `apps/worker/src/__tests__/`, named after the module (`match.test.ts`, `upload.test.ts`)

**Functions:**
- camelCase for all functions: `computeReportingPeriod` (`apps/worker/src/routes/upload.ts`), `requireProTier` (`apps/worker/src/lib/utils.ts`), `withOrgContext` (`apps/worker/src/db/client.ts`)
- React components are `export default function Name(...)`, e.g. `apps/web/src/components/StoreCard.tsx`
- Hooks are named exports: `export function useFetch()` (`apps/web/src/hooks/useFetch.ts`)
- Hono middleware is a named export created with `createMiddleware`: `clerkAuth`, `requireOrg` in `apps/worker/src/middleware/auth.ts`
- Route modules export a Hono instance as default: `export default uploadRoute` pattern, mounted in `apps/worker/src/index.ts`

**Variables:**
- camelCase locals and props. Constants in SCREAMING_SNAKE_CASE for module-level limits: `MAX_BYTES` in `apps/worker/src/routes/upload.ts`
- Boolean helpers are explicit: `toBool` in `apps/worker/src/lib/utils.ts`. Use it on every NEON boolean column, never `Boolean()` or `!!`, because the HTTP driver returns the string `"false"`

**Types:**
- Interfaces for props and API shapes: `interface StoreCardProps` in `apps/web/src/components/StoreCard.tsx`; `export interface MatchResult` in `apps/web/src/hooks/useMatchRun.ts`
- Web API response types are mirrored by hand from the worker. `apps/web/src/hooks/useMatchRun.ts` says to keep them in sync with `apps/worker/src/matcher.ts`
- Type-only imports use `import type` (`apps/worker/src/routes/match.ts`, `apps/worker/src/types.ts` consumers)
- Shared worker bindings are typed in `apps/worker/src/types.ts` as `Env` and `Variables`

## Code Style

**Formatting:**
- No Prettier config is present in either app. Not detected.
- Indentation is 2 spaces. Semicolons are used.
- Quote style differs by app and by file type:
  - Web source and web tests use single quotes (`apps/web/src/components/StoreCard.tsx`, `apps/web/src/hooks/useFetch.ts`)
  - Worker source uses single quotes (`apps/worker/src/routes/match.ts`)
  - Worker tests use double quotes (`apps/worker/src/__tests__/match.test.ts`)
  - When editing a file, match the quote style already used in that file
- Trailing commas appear in multi-line arguments and objects
- Long JSX class strings are kept on one line in `className`; multi-line JSX attributes are used when a tag has several props

**Linting:**
- No ESLint config or ESLint dependency in `apps/web/package.json` or `apps/worker/package.json`. Not detected.
- Type checking is the enforced static gate:
  - `apps/web/tsconfig.app.json`: `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedSideEffectImports`, `isolatedModules`, `jsx: react-jsx`
  - `apps/worker/tsconfig.json`: `strict`, `skipLibCheck`, `noEmit`. It does not set `noUnusedLocals`.
- Unused variables in the web app fail the typecheck. Prefix intentionally unused catch bindings with `_` (`catch (_err)` in `apps/worker/src/routes/upload.ts`)

## Import Organization

**Order (observed):**
1. Framework and third-party packages (`react`, `hono`, `@clerk/react`, `@neondatabase/serverless`)
2. Shared types with `import type` (`../types`, `../matcher`)
3. Local modules (`../db/client`, `../lib/parser`, `./FileStatusBadge`)

**Path Aliases:**
- None configured. Use relative imports (`../hooks/useStores`, `../db/client`). Web `tsconfig` sets `moduleResolution: bundler` and `allowImportingTsExtensions`, but code does not use aliases.

**React imports:**
- The automatic JSX runtime is in use. Import only the React names you use (`import { useCallback, useRef } from 'react'`). Never import the `React` namespace for JSX.
- Exception: `apps/web/src/__tests__/BillingPage.test.tsx` imports `React` because it uses `React.ReactNode` as a type.

## Error Handling

**Worker route handlers** (`apps/worker/src/routes/*.ts`):
- Each handler body is wrapped in `try { ... } catch (err)`. The catch logs with a bracketed module tag and returns a generic JSON 500:
  ```typescript
  } catch (err) {
    console.error('[match] handler error:', err);
    return c.json({ error: 'Match run failed — please try again.' }, 500);
  }
  ```
  Examples: `apps/worker/src/routes/match.ts`, `apps/worker/src/routes/scorecard.ts`, `apps/worker/src/routes/billing.ts`
- Validation failures return early with 400 and a message, before any database write: `return c.json({ error: '...' }, 400);`. Validate all input before the first write. See the CR-03 comment in `apps/worker/src/routes/upload.ts`.
- Add `field` to the error body when a single form field is at fault: `{ error: '...', field: 'rouFile' }` (413 and 400 in `apps/worker/src/routes/upload.ts`)
- Authentication and tenancy failures use middleware: 401 from `clerkAuth`, 403 from `requireOrg` (`apps/worker/src/middleware/auth.ts`)
- Non-throwing guard helpers return a `Response` and callers must check it: `requireProTier` returns `PlanTier | Response`; callers check `tier instanceof Response` and return it immediately (`apps/worker/src/lib/utils.ts`)
- Error bodies are always JSON `{ error }`. Do not return plain text errors from `/api/*` routes.

**Web hooks** (`apps/web/src/hooks/*.ts`):
- Async actions wrap the call in `try / catch / finally`, store the message in state, and clear dependent data on failure. From `apps/web/src/hooks/useMatchRun.ts`:
  ```typescript
  } catch (err) {
    setError(err instanceof Error ? err.message : 'Match run failed');
    setResults([]);
    } finally {
    setLoading(false);
  }
  ```
- Read the server error body and surface `body.error` when `res.ok` is false: `throw new Error(body.error || \`Match run failed (${res.status})\`)`

**Logging errors on the server:**
- Use `console.error` with a bracketed prefix naming the module: `'[billing] usage error:'`, `'[webhook] signature verification failed:'`. No logging framework is used.

## Logging

**Framework:** `console` only (`console.error` in worker routes and middleware).

**Patterns:**
- Log only in `catch` blocks, with a `[module]` prefix. Do not log request bodies, tokens, or FRED credentials. `apps/worker/src/middleware/auth.ts` logs the Clerk error object only.
- No `console.log` in production paths of `apps/worker/src` or `apps/web/src`.

## Comments

**When to Comment:**
- File headers in worker modules: a `// FILE: apps/worker/src/...` line followed by a description of the route or module (`apps/worker/src/routes/upload.ts`, `apps/worker/src/routes/match.ts`)
- Comments explain *why*, especially for workarounds and ordering rules. Examples: why `clerkAuth` passes `authorizedParties` (`apps/worker/src/middleware/auth.ts`), why the NEON transaction callback must be synchronous (`apps/worker/src/db/client.ts`), and why `toBool` exists (`apps/worker/src/lib/utils.ts`)
- Tag decisions with the phase or finding ID they came from, e.g. `// Phase 19 gap closure (CR-03 fix)`, `// F7:`, `// RESEARCH Pitfall 6`. Keep these tags so the reasoning can be traced.
- Migration instructions live as comments in the route that depends on them (`MIGRATION REQUIRED` blocks in `apps/worker/src/routes/upload.ts`). Keep those blocks current when you add a migration.

**JSDoc/TSDoc:**
- Not used as a formal convention. Short `//` comments above functions are the norm (`computeReportingPeriod` in `apps/worker/src/routes/upload.ts`, `requireProTier` in `apps/worker/src/lib/utils.ts`).

## Function Design

**Size:** Route handlers are long, with the full flow inline (`apps/worker/src/routes/upload.ts`, `apps/worker/src/routes/match.ts`). Extract pure logic into a helper when it needs its own tests (`computeReportingPeriod`, `matchTransfers` in `apps/worker/src/matcher.ts`).

**Parameters:** Typed explicitly. Web components destructure props from a named interface: `({ store, onUploadClick }: StoreCardProps)`.

**Return Values:**
- Route handlers return `c.json(...)` with an explicit status code.
- Hooks return a plain object of state plus actions (`{ results, warnings, unmatched, loading, error, hasRun, runMatch, upgradeTo }` in `apps/web/src/hooks/useMatchRun.ts`).

**Stable callbacks:** `apps/web/src/hooks/useFetch.ts` keeps `getToken` in a ref and uses empty `useCallback` deps so the returned fetch function does not change between renders. Use this pattern when a hook must not re-run on Clerk session refresh.

## Module Design

**Exports:**
- Components: default export. Hooks, utilities, and types: named exports.
- Worker route modules: default export of a Hono instance. Shared worker helpers: named exports (`withOrgContext`, `toBool`, `requireProTier`).

**Barrel Files:** Not used. Import each module directly.

**Worker database access:**
- Tenant queries go through `withOrgContext(c.env.DATABASE_URL, orgId, (tx) => tx\`...\`)` from `apps/worker/src/db/client.ts`. Pass a synchronous callback that returns the query.
- Direct `neon()` transactions are used only in `apps/worker/src/routes/match.ts` and `apps/worker/src/routes/webhook.ts`, with comments explaining why.
- Read the org from context with `c.get('orgId')`. Never take `orgId` from the body or query string.

**Web data fetching:**
- Call the worker only through `useFetch()` (`apps/web/src/hooks/useFetch.ts`), which adds the Clerk bearer token. Do not call `fetch` directly from components.
- The base URL is `import.meta.env.VITE_WORKER_URL`.

**Styling:**
- Use Tailwind utility classes with the CSS variables from `apps/web/src/index.css`, e.g. `bg-[var(--surface-1)]`, `text-[var(--ink)]`, `text-[var(--color-teal-text)]`. Do not hard-code colour hex values in components. See `DESIGN.md`.
- Interactive elements meet a 44px target: `min-h-[44px]`, and keyboard focus uses `focus-visible:outline-2`. See `apps/web/src/components/StoreCard.tsx`.

---

*Convention analysis: 2026-12-28*
