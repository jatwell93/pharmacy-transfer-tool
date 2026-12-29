---
phase: 25-version-label-polish
plan: 01
subsystem: 'web sidebar, worker health route'
tags: ['tests', 'polish']
provides:
  - 'Test cover for a non-string API version'
key-files:
  created: []
  modified:
    - 'apps/web/src/__tests__/AppShell.test.tsx'
    - 'apps/web/src/components/AppShell.tsx'
    - 'apps/worker/src/routes/health.ts'
key-decisions:
  - 'No behaviour change; only tests, one comment and one import'
coverage:
  - id: D1
    description: 'A version that is a number or an object shows no label'
    verification:
      - kind: unit
        ref: 'apps/web/src/__tests__/AppShell.test.tsx#shows no version when the version is a number'
        status: pass
      - kind: unit
        ref: 'apps/web/src/__tests__/AppShell.test.tsx#shows no version when the version is an object'
        status: pass
    human_judgment: false
  - id: D2
    description: 'health.ts comment and AppShell.tsx import corrected (IN-02, IN-03)'
    verification:
      - kind: unit
        ref: 'npm run typecheck --prefix apps/web'
        status: pass
    human_judgment: false
duration: 10min
completed: 2026-12-29
status: complete
---

# Phase 25 Plan 01: Version label tests and tidy Summary

**A version that is not a string is now proven to show no label, and two review nits are fixed.**

## Accomplishments

- Added two silent cases (number, object) to AppShell.test.tsx. With the `typeof data.version === 'string'` check temporarily replaced by `true`, exactly these two failed (the number case rendered "API v5"; the object case crashed the page, with an unhandled React error) and the other five passed. The check was then restored; useApiVersion.ts has no diff.
- health.ts comment now says the route returns the orgId and the worker version.
- AppShell.tsx uses named React imports only.

## Task Commits

1. test(25-01): cover a version that is a number or an object
2. chore(25-01): correct the health route comment and the React import

## Files Created/Modified

See key-files.

## Deviations from Plan

None

## Next Phase Readiness

Plan 02 is open. All five gates passed.
