# Phase 25: Version Label Polish - Context

**Gathered:** 2026-12-29
**Status:** Ready for the factory
**Source:** The four open findings in `.planning/phases/24-health-version/24-REVIEW.md`. No discuss-phase session.

<domain>
## Phase Boundary

Close the four findings the Phase 24 code review left open, all about the "API v0.0.1" label in the sidebar. This is also the software factory's second trial: it proves that a `pr: per-change` run gets from the first task to a finished PR without the owner approving any workflow.

</domain>

<decisions>
## Implementation Decisions

- **D-01:** Two small plans. `25-01` covers WR-01, IN-02 and IN-03 (a test gap and two tidy-ups, no change in behaviour). `25-02` covers IN-01 (the label disappears and is fetched again on every page change).
- **D-02:** The version is asked for once per page load. Once it is known, later pages show it at once and send no request. After a failure, the next page asks again.
- **D-03:** The known version is kept in a module-level variable in `useApiVersion.ts`. `AppShell` is not moved to a layout route, which would touch every page.
- **D-04:** Both plans are `autonomous: true`, with no `checkpoint:*` tasks. `25-02` depends on `25-01`, because both edit `AppShell.test.tsx`.
- **D-05:** Neither plan edits a protected path (`protected_paths` in `factory.config.yml`, plus the factory baseline).

### Accepted consequence of D-02

If the worker is deployed while someone has the app open, the label keeps the old version until they reload. The version is the same for every organisation, so keeping it across a sign-out reveals nothing.

</decisions>

<canonical_refs>
## Canonical References

- `.planning/phases/24-health-version/24-REVIEW.md` — the findings
- `apps/web/src/hooks/useApiVersion.ts` — the hook
- `apps/web/src/components/AppShell.tsx` — shows the label; every page renders its own copy
- `apps/web/src/__tests__/AppShell.test.tsx` — the tests both plans extend
- `apps/worker/src/routes/health.ts` — the route whose comment is out of date

</canonical_refs>
