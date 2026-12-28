---
status: complete
phase: 24-health-version
source: [24-01-SUMMARY.md, 24-02-SUMMARY.md]
started: 2026-12-28T08:50:47Z
updated: 2026-12-28T08:54:18.960Z
---

## Current Test

[testing complete]

## Tests

### 1. GET /api/health returns orgId and the version
expected: GET /api/health returns orgId and the package.json version
result: pass
source: automated
coverage_id: D1

### 2. Sidebar footer shows the worker version
expected: Sidebar footer shows the worker version
result: pass
source: automated
coverage_id: D1

### 3. No version on a failed request
expected: No version is shown when the API refuses, rejects, sends no version or non-JSON
result: pass
source: automated
coverage_id: D2

### 4. Confirm the API version in the sidebar
expected: Signed in with an active organisation, the bottom of the sidebar (under "Sign out") reads "API v0.0.1".
result: pass

## Summary

total: 4
passed: 4
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

[none yet]
