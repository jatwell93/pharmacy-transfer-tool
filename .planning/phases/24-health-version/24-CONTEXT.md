# Phase 24: Health Version - Context

**Gathered:** 2026-12-28
**Status:** Ready for planning
**Source:** Stage 4 (trial phase) of the owner's factory-install plan, plus the owner's answers at plan-phase time. No discuss-phase session.

<domain>
## Phase Boundary

`GET /api/health` returns a version field, and the web app shows it. This is the software factory's trial phase: it proves that a `pr: per-change` run moves from one task to the next on its own, before Phase 20 is handed to the factory.

</domain>

<decisions>
## Implementation Decisions

### Scope and plan shape
- **D-01:** Two small plans. `24-01` adds a version field to `GET /api/health` (`apps/worker/src/routes/health.ts`). `24-02` shows that version in the web app.
- **D-02:** Each plan adds its own test.
- **D-03:** Both plans are `autonomous: true`, with no `checkpoint:*` tasks.
- **D-04:** `24-02` depends on `24-01`, written in the short form `depends_on: [01]`, so the factory's handling of short dependencies is exercised.

### Version value
- **D-05:** The version is the `version` field of `apps/worker/package.json` (`0.0.1` today). The file is read, never edited.

### Factory limits
- **D-06:** Neither plan edits a protected path (`protected_paths` in `factory.config.yml`, plus the factory baseline), so no owner task is created.

### Claude's Discretion
- Where and how the web app shows the version.
- The response field name and shape, as long as the existing `orgId` field stays.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### How the factory builds these plans
- `.claude/skills/run-spec/SKILL.md` — how a plan is read, which verify commands the runner can run, when it stops
- `factory.config.yml` — gates and protected paths
- `AGENTS.md` — change id and label rules

### Code this phase touches
- `apps/worker/src/routes/health.ts` — the route that gains the version field
- `apps/worker/src/__tests__/health.test.ts` — its integration test

</canonical_refs>

<code_context>
## Existing Code Insights

### Established Patterns
- `/api/health` sits behind `clerkAuth` and `requireOrg`, so the web app can only call it for a signed-in user with an active organisation.
- The web app calls the API through `hooks/useFetch.ts`, which adds the Clerk token.

</code_context>

<deferred>
## Deferred Ideas

- `factory.yml` (`pr: per-change`), the `factory:health-version` label and the plan PR are owner steps after planning, not plan tasks.
- A per-deploy version (Cloudflare version metadata) is out: it needs a `wrangler.jsonc` edit, which is a protected path.

</deferred>
