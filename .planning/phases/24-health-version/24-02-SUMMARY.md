---
phase: 24-health-version
plan: 02
subsystem: 'web-ui'
tags: ['health', 'version', 'sidebar']
provides:
  - 'useApiVersion(): string | null hook and an "API v<version>" label in the sidebar footer'
key-files:
  created:
    - 'apps/web/src/hooks/useApiVersion.ts'
    - 'apps/web/src/__tests__/AppShell.test.tsx'
  modified:
    - 'apps/web/src/components/AppShell.tsx'
key-decisions:
  - 'Every failure of /api/health leaves the version null, so the label is silent and the shell still renders'
coverage:
  - id: D1
    description: 'Sidebar footer shows the worker version'
    verification:
      - kind: unit
        ref: 'apps/web/src/__tests__/AppShell.test.tsx#shows the worker version from /api/health'
        status: pass
    human_judgment: false
  - id: D2
    description: 'No version is shown when the API refuses, rejects, sends no version or non-JSON'
    verification:
      - kind: unit
        ref: 'apps/web/src/__tests__/AppShell.test.tsx#shows no version when %s'
        status: pass
    human_judgment: false
duration: 8min
completed: 2026-12-28
status: complete
---

# Phase 24 Plan 02: Show the API version in the sidebar Summary

**The sidebar footer now shows `API v<version>` from GET /api/health, and nothing when it cannot be read.**

## Accomplishments

- Wrote AppShell.test.tsx first (5 cases) and saw all five fail, then added the hook and label.
- All five gates pass (worker tests and typecheck, web tests, typecheck and build).

## Task Commits

1. Task 1: `feat(24-02): show the API version in the sidebar footer`

## Files Created/Modified

- `apps/web/src/hooks/useApiVersion.ts` (created)
- `apps/web/src/__tests__/AppShell.test.tsx` (created)
- `apps/web/src/components/AppShell.tsx` (modified)

## Deviations from Plan

None

## Next Phase Readiness

All plans of phase 24 are built; the phase still needs the owner's verification.
