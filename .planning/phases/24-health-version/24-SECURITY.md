---
phase: "24"
slug: "health-version"
status: verified
threats_open: 0
asvs_level: 1
created: "2026-12-28"
---

# Phase 24 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| browser to worker | Requests to /api/health carry a Clerk token that the worker must verify | Clerk token |
| build to deployed bundle | Anything imported by the worker is shipped with it | package.json version |
| worker to browser | The version in the response is rendered in the page | Version string |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-24-01 | Information disclosure | apps/worker/src/routes/health.ts | medium | mitigate | Named import of `version` only | closed |
| T-24-02 | Elevation of privilege | /api/health mount | high | mitigate | `index.ts` unchanged; `clerkAuth` and `requireOrg` cover `/api/*`; the test mounts the same chain | closed |
| T-24-03 | Information disclosure | version in the response | low | accept | See AR-24-01 | closed |
| T-24-04 | Tampering | version text in AppShell.tsx | low | mitigate | Set only when a string, rendered as React text | closed |
| T-24-05 | Information disclosure | Clerk token in useApiVersion.ts | medium | mitigate | `useFetch` with a fixed path sends the token only to `VITE_WORKER_URL` | closed |
| T-24-06 | Denial of service | AppShell on every signed-in page | medium | mitigate | Failures are caught and leave the version null; covered by AppShell.test.tsx | closed |
| T-24-SC | Tampering | npm installs | high | mitigate | Phase diff (1bc007b..ef62156) changes no package.json or lockfile | closed |

*Severity: critical > high > medium > low — only open threats at or above `high` count toward threats_open*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|
| AR-24-01 | T-24-03 | Only signed-in members of an active organisation can read the version | Plan 24-01 threat model | 2026-12-28 |

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-28 | 7 | 7 | 0 | /gsd-secure-phase (L1, orchestrator) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-28
