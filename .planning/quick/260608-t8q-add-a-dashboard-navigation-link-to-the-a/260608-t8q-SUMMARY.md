---
quick_id: 260608-t8q
slug: add-a-dashboard-navigation-link-to-the-a
date: 2026-06-08
status: complete
commit: 6072fe4
---

# Quick Task 260608-t8q: Dashboard navigation link — Summary

## What was done

Added Dashboard navigation to the app sidebar in `apps/web/src/components/AppShell.tsx`:

1. **Dashboard NavItem** at the top of the sidebar `<nav>` (above Upload/Match/Billing),
   `href="/"`, `LayoutDashboard` icon. Reuses the existing `NavItem` component, which
   already routes through react-router's `Link`.
2. **Clickable logo** — the "Pharma IQ / Deadstock Optimiser" block is now wrapped in a
   `<Link to="/">` (with `aria-label="Go to Dashboard"`), preserving the original
   `className` and `Space Grotesk` font styling.

This closes the gap where, after navigating to Upload/Match/Billing, there was no UI
element to return to the Dashboard route (`/`) where the Phase 19 Dead Stock Scorecard
lives — users previously had to use the browser back button or edit the URL.

## Files changed

- `apps/web/src/components/AppShell.tsx` (+10 / -3) — added `LayoutDashboard` + `Link`
  imports, Dashboard `NavItem`, logo `Link` wrapper.

## Verification

- `npx tsc --noEmit` (apps/web) — **0 errors**.
- Web tests: `DeadStockScorecard.test` ✓, `BillingPage.test` ✓.
- `UpgradeModal.test.tsx` (4 tests) fails — **pre-existing**, confirmed independent of
  this change by re-running with the AppShell edit stashed (same 4 failures at HEAD).
  Root cause is a Phase 15 test-mock issue: `MatchPage` `useMemo` reads `unmatched`
  which is `undefined` under the test's mocks (`MatchPage.tsx:97`). Out of scope for
  this task; should be tracked separately.

## Commit

- `6072fe4` feat(260608-t8q): add Dashboard nav link and clickable logo to sidebar

## Notes

- Ran sequentially (no git worktree) — deliberate, given a prior worktree-cleanup
  incident on this Windows machine that recursed through `node_modules` junctions.
- `apps/web/package-lock.json` and `apps/worker/package-lock.json` show unrelated churn
  from an earlier `node_modules` restore; intentionally excluded from this task's commit.
