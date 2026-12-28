---
phase: 24-health-version
reviewed: 2026-12-28T09:01:12Z
depth: standard
files_reviewed: 5
files_reviewed_list:
  - apps/web/src/__tests__/AppShell.test.tsx
  - apps/web/src/components/AppShell.tsx
  - apps/web/src/hooks/useApiVersion.ts
  - apps/worker/src/__tests__/health.test.ts
  - apps/worker/src/routes/health.ts
findings:
  critical: 0
  warning: 1
  info: 3
  total: 4
  necessity: 0
status: issues_found
---

# Phase 24: Code Review Report

**Reviewed:** 2026-12-28T09:01:12Z
**Depth:** standard
**Files Reviewed:** 5
**Status:** issues_found

## Summary

Reviewed the `version` field added to `GET /api/health`, the `useApiVersion` hook, the sidebar label and their tests. No correctness or security defect was found in the production code. The route stays behind `clerkAuth` and `requireOrg`, the hook checks both `res.ok` and the type of `version`, and all its failures are caught.

The one warning is a test gap: the type check on `version` can be removed and all five web tests still pass.

Checks run:

- `tsc` type check for both apps: passed.
- `AppShell.test.tsx`: 5 of 5 passed.
- The same tests with `if (!res.ok) return;` removed in memory: the 403 case failed, so that guard is covered.
- The same tests with the `typeof` check replaced by `true` in memory: 5 of 5 passed (see WR-01).
- Worker tests were not run.

The label shows the manually maintained `version` in `apps/worker/package.json`, so it does not identify a deploy. This is a recorded decision (D-05, with per-deploy versions deferred), not a finding.

## Narrative Findings (AI reviewer)

## Warnings

### WR-01: No test covers a `version` that is not a string

**File:** `apps/web/src/__tests__/AppShell.test.tsx:43-48` (guard at `apps/web/src/hooks/useApiVersion.ts:16`)
**Issue:** Replacing `typeof data.version === 'string'` with `true` leaves all five tests passing. The "no version" case cannot detect it, because `setVersion(undefined)` renders nothing with or without the guard. The guard is the stated mitigation for T-24-04. Without it, an object value would be rendered as a React child and throw, and `apps/web/src` has no error boundary, so the whole page would go blank.
**Fix:** Add non-string cases to the `it.each` table:
```tsx
['the version is a number', () => Promise.resolve(jsonResponse(200, { version: 5 }))],
['the version is an object', () => Promise.resolve(jsonResponse(200, { version: { major: 1 } }))],
```

## Info

### IN-01: The version is fetched again on every page change

**File:** `apps/web/src/components/AppShell.tsx:25`
**Issue:** Each page renders its own `AppShell` (`Dashboard.tsx`, `UploadPage.tsx`, `MatchPage.tsx`, `BillingPage.tsx`), so navigating remounts the hook with `null`. Going by the code (not observed in a browser), the label disappears and reappears, and each navigation sends another authenticated request. The plan chose to have no cache.
**Fix:** If the flicker is noticeable, keep the last value in a module-level variable and use it as the initial state, or move `AppShell` to a layout route.

### IN-02: Route comment no longer describes the response

**File:** `apps/worker/src/routes/health.ts:7`
**Issue:** The comment says the route returns the verified `orgId`. It now also returns the worker version, which the web app depends on.
**Fix:** `// GET /health: returns the verified orgId and the worker version (shown in the web sidebar).`

### IN-03: Default `React` import is against the project convention

**File:** `apps/web/src/components/AppShell.tsx:1`
**Issue:** `CLAUDE.md` says to import only the React names used, never `React` itself. This line predates the phase, and the 24-02 plan said to leave it.
**Fix:** `import { useEffect, useRef, useState, type ReactNode } from 'react';` and use `children: ReactNode`.

---

_Reviewed: 2026-12-28T09:01:12Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
