---
phase: 25-version-label-polish
reviewed: 2026-12-29T11:35:01Z
depth: standard
files_reviewed: 4
files_reviewed_list:
  - apps/web/src/__tests__/AppShell.test.tsx
  - apps/web/src/components/AppShell.tsx
  - apps/web/src/hooks/useApiVersion.ts
  - apps/worker/src/routes/health.ts
findings:
  critical: 0
  warning: 4
  info: 2
  total: 6
  necessity: 1
status: issues_found
---

# Phase 25: Code Review Report

**Reviewed:** 2026-12-29T11:35:01Z
**Depth:** standard
**Files Reviewed:** 4
**Status:** issues_found

## Summary

No critical issues or security vulnerabilities were found. The `health.ts` change since `3d1e6dd` is a comment only, and the version is returned behind the Clerk and organisation middleware.

The version cache works for the sequential case (load, then change page). It does not cover requests that overlap, and one behaviour the plan asked for (keeping a version that arrives after unmount) has no test. WR-03, WR-04 and IN-01 are in `AppShell.tsx` lines that this phase did not change.

The nine tests in `AppShell.test.tsx` pass. I also ran three in-memory mutations of the hook. Removing the `typeof` check or the `res.ok` check makes tests fail, so those negative cases are not passing vacuously. The third mutation survived (WR-02).

## Warnings

### WR-01: Overlapping requests are not shared, so the label can stay hidden although the version is known

**File:** `apps/web/src/hooks/useApiVersion.ts:13-32`
**Issue:** Only a finished request is remembered. While one is in flight, every new `AppShell` starts another, and nothing passes the first result to a later instance.

1. Page A mounts and request 1 is pending.
2. The user moves to page B, which starts request 2 with `version === null`.
3. Request 1 succeeds. It sets `knownVersion`, but A is unmounted and B is not told.
4. Request 2 fails. B shows no label until another page change, even though `knownVersion` is set.

This also contradicts the "once per page load" comment on lines 6-8. In development, `StrictMode` (`main.tsx`) runs the effect twice, so two requests are sent on first load.

**Fix:** Share the in-flight promise and let every mounted instance read the result.
```ts
let knownVersion: string | null = null;
let pending: Promise<void> | null = null;

async function requestVersion(fetchApi: ReturnType<typeof useFetch>) {
  try {
    const res = await fetchApi('/api/health');
    if (!res.ok) return;
    const data = (await res.json()) as { version?: unknown };
    if (typeof data.version === 'string') knownVersion = data.version;
  } catch {
    // leave the version null
  }
}

// inside useApiVersion
useEffect(() => {
  let active = true;
  if (!knownVersion) {
    pending ??= requestVersion(fetchApi).finally(() => {
      pending = null;
    });
  }
  Promise.resolve(pending).then(() => {
    if (active) setVersion(knownVersion);
  });
  return () => {
    active = false;
  };
}, [fetchApi]);
```
With a shared promise, a request that never settles would block retries until it does. Consider passing `signal: AbortSignal.timeout(...)`, and update the `toHaveBeenCalledWith` assertion if you do.

### WR-02: No test covers a version that arrives after the page was left

**File:** `apps/web/src/__tests__/AppShell.test.tsx:47-66` (behaviour at `apps/web/src/hooks/useApiVersion.ts:22-23`)
**Issue:** `25-02-PLAN.md` requires the version to be stored "even if the component has unmounted". Changing line 22 to `if (active) knownVersion = data.version;` leaves all nine tests passing, so this behaviour can regress unnoticed. Both caching tests wait for the response before unmounting.
**Fix:** Add a case with a delayed response (not run as part of this review).
```ts
it('remembers a version that arrives after the page was left', async () => {
  let respond!: (res: Response) => void;
  fetchApi.mockReturnValue(new Promise<Response>(resolve => { respond = resolve; }));
  renderShell().unmount();
  respond(jsonResponse(200, { version: '9.8.7' }));
  await new Promise(resolve => setTimeout(resolve, 0));
  renderShell();
  expect(screen.getByText('API v9.8.7')).toBeInTheDocument();
  expect(fetchApi).toHaveBeenCalledTimes(1);
});
```

### WR-03: The narrow-screen drawer stays open when the current page is selected

**File:** `apps/web/src/components/AppShell.tsx:27-28` (links at `:80` and `:118-143`)
**Issue:** The drawer is closed only when `pathname` changes. Selecting the nav item for the page already shown (for example "Dashboard" on `/`) leaves `pathname` unchanged, so the drawer and backdrop stay up and `<main>` stays `inert`. The header logo behaves the same way on the dashboard while the drawer is open. This is from reading the code; it was not reproduced in a browser.
**Fix:** Close the drawer on any link click as well.
```tsx
<nav
  aria-label="Main navigation"
  className="flex-1 py-3 flex flex-col gap-1"
  onClick={e => {
    if ((e.target as Element).closest('a[href]')) setMenuOpen(false);
  }}
>
```
Add `onClick={() => setMenuOpen(false)}` to the logo `Link` too.

### WR-04: Impossible-state guard - `typeof window` check in a client-only app

**File:** `apps/web/src/components/AppShell.tsx:19`
**Category:** necessity
**Issue:** `typeof window !== 'undefined'` cannot be false here. The app is rendered only in the browser with `createRoot` (`apps/web/src/main.tsx`), `apps/web/vite.config.ts` configures no server rendering, and the tests run in jsdom. The same component also uses `window`, `document` and `localStorage` without the check.
**Fix:** `useState(() => localStorage.getItem('theme') === 'dark')`. The failure that can happen on this line is a different one, described in IN-01.

## Info

### IN-01: Theme storage access is unguarded, unlike the bootstrap script

**File:** `apps/web/src/components/AppShell.tsx:19, 54, 57`
**Issue:** `apps/web/index.html` wraps its `localStorage` read in `try/catch`, but `AppShell` does not. If the browser blocks storage, the read on line 19 throws during render and takes down the whole page. Such a browser may also fail to sign in through Clerk, which I did not check.
**Fix:** Read the current state from `document.documentElement.classList.contains('dark')`, which the bootstrap script has already set, and wrap the two `setItem` calls in `try/catch`.

### IN-02: The version shown is likely to stay at 0.0.1 across deployments

**File:** `apps/worker/src/routes/health.ts:3, 11`
**Issue:** The value comes from `apps/worker/package.json`, which reads `0.0.1`. The `deploy` script is a plain `wrangler deploy`, and `ci.yml` has no version step. Unless someone bumps the number by hand, the label cannot tell one deployment from another. This rests on judgment about how releases are made.
**Fix:** Bump the version as part of releasing, or return a build identifier such as the commit hash.

---

_Reviewed: 2026-12-29T11:35:01Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
