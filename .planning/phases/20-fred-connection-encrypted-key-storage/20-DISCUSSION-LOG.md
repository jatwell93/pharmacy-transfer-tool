# Phase 20: FRED Connection + Encrypted Key Storage - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-18
**Phase:** 20-fred-connection-encrypted-key-storage
**Areas discussed:** Page placement & entry, Store selection UX, Test Connection flow, Disconnect & rotate, New-store handling, Free-tier teaser

---

## Page placement & entry point

| Option | Description | Selected |
|--------|-------------|----------|
| Enable Settings page | Turn on the disabled Settings nav item (AppShell.tsx:84); FRED connection as a Settings section | ✓ |
| New 'Integrations' nav item | Dedicated sidebar entry for third-party connections | |
| On the Upload page | Connect-FRED panel above the store cards | |

**User's choice:** Enable Settings page
**Notes:** Reuses an existing (currently disabled) nav slot; leaves room for future integrations/settings.

---

## Store selection UX

| Option | Description | Selected |
|--------|-------------|----------|
| Match by number, all on | Auto-match FRED store numbers to cards via storeNumber; all selected by default | ✓ |
| Match by number, all off | Same match, user opts each store in | |
| Manual mapping UI | User explicitly maps each FRED store to an app store | |

**User's choice:** Match by number, all on
**Notes:** Fastest path; assumes most orgs want all their covered stores synced.

---

## Test Connection flow & status

| Option | Description | Selected |
|--------|-------------|----------|
| Test-before-save | Key only persisted after a successful live /store test | ✓ |
| Save-then-test | Save immediately; Test is a separate button afterwards | |
| Save with optional test | Always saves; testing advisory, never blocks | |

**User's choice:** Test-before-save
**Notes:** Guarantees stored keys are valid. States: Connected / Failed / Disconnected + last-synced.

---

## Disconnect & rotate

| Option | Description | Selected |
|--------|-------------|----------|
| Keep data; rotate re-tests | Disconnect leaves synced data; replacing a key must pass Test Connection first | ✓ |
| Clear data; rotate re-tests | Disconnect clears FRED-synced rows; rotate still re-tests | |
| Keep data; rotate no re-test | Disconnect keeps data; rotate overwrites key without forced test | |

**User's choice:** Keep data; rotate re-tests
**Notes:** Disconnect is a clean off-ramp — synced data behaves like a past upload; only the credential leaves.

---

## New-store handling (follow-up to Store selection)

| Option | Description | Selected |
|--------|-------------|----------|
| Auto-create store card | Create an app store for an unmatched FRED number on connect, checked and ready | ✓ |
| List but don't create | Show in FRED list; create card only on first successful sync | |
| Ignore unmatched | Only offer FRED stores that already map to an app store | |

**User's choice:** Auto-create store card
**Notes:** Unmatched FRED number (e.g. 4503) creates "Store 4503" (editable later), appears in grid immediately.

---

## Free-tier teaser

| Option | Description | Selected |
|--------|-------------|----------|
| Match Ethical Exchange pattern | Reuse the existing shipped Free-tier teaser/upgrade pattern + CTA wiring | ✓ |
| Full-page lock | Distinct full-page locked state for the Settings > FRED section | |

**User's choice:** Match Ethical Exchange pattern
**Notes:** Presentational only; backend routes must independently 403 for Free-tier JWTs.

---

## Claude's Discretion

- Exact copy/wording for status messages, teaser, and error strings
- Visual layout of the Settings page shell and the FRED section
- Whether store-toggle list and existing store grid are one combined view or two
- Form/field-level validation beyond the test-before-save contract

## Deferred Ideas

- Per-store vs per-org FRED key scope — validate with a live QAT key during execution (schema handles either)
- ROU window selector (3/6/12 mo) — Phase 21/23
- Connection health re-validation on page load — "should have" differentiator
- Production FRED base URL cutover — out of scope for v1.3 (QAT only)
- isRanged for FRED-sourced rows — deferred to FRED-F04
