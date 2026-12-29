---
phase: 25-version-label-polish
plan: 02
subsystem: 'web sidebar'
tags: ['hook', 'tests', 'polish']
provides:
  - 'useApiVersion remembers the version for the life of the page load'
key-files:
  created: []
  modified:
    - 'apps/web/src/hooks/useApiVersion.ts'
    - 'apps/web/src/__tests__/AppShell.test.tsx'
key-decisions:
  - 'Version kept in a module-level variable; no localStorage, context or new dependency'
  - 'Tests reset modules in beforeEach instead of exporting a reset function'
coverage:
  - id: D1
    description: 'Once known, the next page shows the version on first render with no further /api/health request'
    verification:
      - kind: unit
        ref: 'apps/web/src/__tests__/AppShell.test.tsx#keeps the version when the user changes page'
        status: pass
    human_judgment: false
  - id: D2
    description: 'A failed first request is retried on the next page'
    verification:
      - kind: unit
        ref: 'apps/web/src/__tests__/AppShell.test.tsx#asks again on the next page when the first request failed'
        status: pass
    human_judgment: false
duration: 10min
completed: 2026-12-29
status: complete
---

# Phase 25 Plan 02: Keep the version across pages Summary

**The API version label now stays in the sidebar when the user changes page, with one successful request per page load.**

## Accomplishments

- Wrote the tests first. The "keeps the version" case failed against the old hook and passes with the new one. The retry case passes both before and after, as a guard against remembering a failure.
- `useApiVersion` stores a string version in a module-level variable, uses it as the initial state, and skips the request when it is set.
- AppShell.test.tsx has nine passing tests. All five gates passed.

## Task Commits

1. feat(25-02): keep the API version across page changes

## Files Created/Modified

See key-files.

## Deviations from Plan

None

## Next Phase Readiness

All plans of phase 25 are done. The phase still needs `/gsd-verify-work`.
