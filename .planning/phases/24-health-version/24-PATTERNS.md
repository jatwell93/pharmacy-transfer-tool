# Phase 24: Health Version - Pattern Map

**Mapped:** 2026-12-28
**Files analyzed:** 5
**Analogs found:** 5 / 5

## File Classification

| New/Modified File | Plan | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|---|
| `apps/worker/src/routes/health.ts` (modify) | 24-01 | route | request-response | itself | exact |
| `apps/worker/src/__tests__/health.test.ts` (modify) | 24-01 | test | request-response | itself | exact |
| `apps/web/src/hooks/useApiVersion.ts` (new) | 24-02 | hook | request-response | `apps/web/src/hooks/useUsage.ts` | exact |
| `apps/web/src/components/AppShell.tsx` (modify) | 24-02 | component | request-response | itself | exact |
| `apps/web/src/__tests__/AppShell.test.tsx` (new) | 24-02 | test | request-response | `apps/web/src/__tests__/BillingPage.test.tsx` | role-match |

All analogs are git-tracked. None of the five files is a protected path.

## Pattern Assignments

### `apps/worker/src/routes/health.ts`

Current file (lines 1-13). Add the named import and the `version` field, and keep `orgId`.

```ts
import { Hono } from 'hono';
import type { Env, Variables } from '../types';

const healthRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

healthRoute.get('/health', (c) => {
  const orgId = c.get('orgId');
  return c.json({ orgId });
});

export default healthRoute;
```

Use `import { version } from '../../package.json';`, never a default import, which would bundle the whole file (RESEARCH Finding 1). Auth is applied where the route is mounted, so this file needs none.

### `apps/worker/src/__tests__/health.test.ts`

Extend the existing test rather than adding a file. It uses double quotes, unlike the route.

- Lines 7-17: `vi.mock("@hono/clerk-auth", ...)`, declared before the imports at lines 19-20.
- Lines 24-33: mounts `clerkAuth, requireOrg` and `healthRoute` on a fresh Hono app.
- Lines 48-50, the assertion to extend:

```ts
    // Verify body contains the orgId from the mocked auth state
    const body = (await res.json()) as { orgId: string };
    expect(body.orgId).toBe("org_456");
```

Compare `body.version` with the imported `version`, not a literal.

### `apps/web/src/hooks/useApiVersion.ts`

**Analog:** `apps/web/src/hooks/useUsage.ts` (lines 1-2, 11-39). `useStores.ts` has the same shape.

```ts
import { useState, useEffect, useCallback } from 'react';
import { useFetch } from './useFetch';
// ...
export function useUsage() {
  const fetchApi = useFetch();
  const [usage, setUsage] = useState<UsageData | null>(null);
  // ...
      const res = await fetchApi('/api/usage');
      if (res.ok) {
        const data = (await res.json()) as UsageData;
        setUsage(data);
        setError(null);
      } else {
        setError('Could not load usage');
      }
    } catch {
      setError('Could not load usage');
    }
  // ...
  useEffect(() => {
    refresh();
  }, [refresh]);
```

**Differences for the new hook:** return `string | null` only. No `loading`, `error` or `refresh`, so no `useCallback`. Failures are silent. Check `typeof data.version === 'string'` before setting it. RESEARCH "24-02: hook" has the full code.

`useFetch` (`apps/web/src/hooks/useFetch.ts`) returns a stable callback that adds the Clerk token and returns the raw `Response`. It does not check `res.ok` or catch errors.

### `apps/web/src/components/AppShell.tsx`

**Imports** (lines 1-7). Add the hook import beside the relative `./NavItem` import.

```tsx
import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { UserButton, SignOutButton } from '@clerk/react';
// lucide-react icons
import NavItem from './NavItem';
```

The existing default `React` import is used for `React.ReactNode`. Leave it, and do not copy it into new files.

Call `useApiVersion()` with the other hooks at the top of the component (lines 16-23).

**Sidebar footer** (lines 143-159). Put the label after `</SignOutButton>`, inside the footer `div`.

```tsx
          {/* Sidebar footer */}
          <div className="border-t border-[var(--hairline-strong)] py-3 flex flex-col gap-1">
            {/* Settings NavItem */}
            <SignOutButton>
              <button type="button" className="...">...</button>
            </SignOutButton>
          </div>
```

Colour with `text-[var(--ink-muted)]`, as the neighbouring items do.

### `apps/web/src/__tests__/AppShell.test.tsx`

**Analog:** `apps/web/src/__tests__/BillingPage.test.tsx` (lines 1-15) for imports and hook mocking.

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
// ...
vi.mock('../hooks/useFetch', () => ({
  useFetch: vi.fn(() => vi.fn()),
}));
```

**Do not copy these parts of the analog:**

- `useFetch: vi.fn(() => vi.fn())` returns a new function on each render, which re-runs the effect. Use one `vi.hoisted` `fetchApi`.
- The `AppShell` mock. This test renders the real `AppShell`, inside `MemoryRouter`, with `@clerk/react` mocked.
- Keep braces on `beforeEach(() => { fetchApi.mockReset(); })`, or Vitest runs the returned mock as a teardown.

RESEARCH "24-02: test" has the full file.

## Shared Patterns

| Concern | Source | Applies to |
|---|---|---|
| Auth: `clerkAuth` then `requireOrg` on `/api/*` | `apps/worker/src/index.ts`, `apps/worker/src/middleware/auth.ts` | 24-01, unchanged |
| Authenticated API calls go through `useFetch` | `apps/web/src/hooks/useFetch.ts` | new hook |
| Colours from CSS variables | `apps/web/src/index.css` | AppShell label |

## No Analog Found

None.

## Metadata

**Search scope:** `apps/worker/src`, `apps/web/src`
**Pattern extraction date:** 2026-12-28
