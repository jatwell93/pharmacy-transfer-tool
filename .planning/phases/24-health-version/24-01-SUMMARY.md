---
phase: 24-health-version
plan: 01
subsystem: 'worker-api'
tags: ['health', 'version']
provides:
  - 'GET /api/health returns { orgId, version }, version from apps/worker/package.json'
key-files:
  created: []
  modified:
    - 'apps/worker/src/routes/health.ts'
    - 'apps/worker/src/__tests__/health.test.ts'
key-decisions:
  - 'Named JSON import of version only, so scripts and dependencies stay out of the bundle'
coverage:
  - id: D1
    description: 'GET /api/health returns orgId and the package.json version'
    verification:
      - kind: unit
        ref: 'apps/worker/src/__tests__/health.test.ts#returns 200 with orgId in JSON body when authenticated with an active org'
        status: pass
    human_judgment: false
duration: 5min
completed: 2026-12-28
status: complete
---

# Phase 24 Plan 01: Return the worker version Summary

**GET /api/health now answers `{ orgId, version }`.**

## Accomplishments

- Test extended first and seen failing ("expected undefined to be '0.0.1'"), then the route changed.
- All five gates pass (worker tests and typecheck, web tests, typecheck and build).

## Task Commits

1. Task 1: `feat(24-01): return worker version from GET /api/health`

## Files Created/Modified

- `apps/worker/src/routes/health.ts` (modified)
- `apps/worker/src/__tests__/health.test.ts` (modified)

## Deviations from Plan

None

## Next Phase Readiness

24-02 can read `version` from the health response.
