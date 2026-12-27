# Product

<!-- impeccable:product-schema 1 -->

<!-- Created once by brand-identity/setup.mjs and then yours to edit. Fill every
TODO, or run `/impeccable init` and answer its questions. -->

## Platform

web

## Stack

- Web app (`apps/web`): React 19, TypeScript, Vite, React Router 7, Tailwind CSS 4. No component library; Lucide icons, Recharts charts, `@react-pdf/renderer` exports.
- API (`apps/worker`): Hono on Cloudflare Workers, NEON Postgres, SheetJS parsing.
- Clerk for sign-in and pharmacy groups; Stripe for billing.

## Users

PharmIQ serves Australian community pharmacy: independent owners, pharmacists, dispensary managers, multi-site operators and pharmacy staff. They work in high-interruption environments, across desktop, tablet, phone and handheld PDT devices.

This tool is for pharmacy managers and owners in multi-store groups. They upload each store's reports, run a match and act on the transfer list.

90% or more of use is expected on Windows desktop or laptop PCs. Design for that first, and keep phone widths usable.

## Product Purpose

Find dead stock in one store that another store in the group can sell. Success: the manager uploads all store reports and sees exactly which stores should exchange which items, without overstocking the receiving store.

## Positioning

PharmIQ turns pharmacy data into timely action that protects margin and compliance. It is plain-spoken infrastructure, not a generic analytics platform.

Every recommended transfer is capped by a months-of-cover target, net of the stock the receiving store already holds. It works from standard FRED Office exports, so the pharmacy's workflow does not change.

## Operating Context

- Flow: sign in, set up the pharmacy group, add stores, upload ROU and dead-stock reports (CSV or XLSX) per store, set months cover, run the match, filter, export PDF.
- Also: dead-stock scorecard and cost report, Ethical Exchange listing for items with no internal destination (Pro and Enterprise), billing.
- Integrations: FRED Office exports. Direct FRED API sync is in development (v1.3) for paid tiers.
- Roles: everyone in a group has the same access.
- Connectivity: online only.

## Capabilities and Constraints

- Free: 1 match run a month, 3 stores. Pro ($10 AUD a month): 10 runs, 10 stores. Enterprise ($100 AUD a month): unlimited. Enforced by the API.
- Data is scoped to the pharmacy group and held in NEON Postgres. A new upload replaces that store's dead-stock data; monthly snapshots keep the trend.
- No offline support.

## Brand Commitments

- Name: PharmIQ. Introduce a module as part of PharmIQ. Tiers are **Free** and **Pro**.
- Tagline: "Infrastructure for Choice. Clarity for Growth."
- Personality: authoritative, calm, precise, commercially grounded.
- Voice: confident and plain-spoken. Short, specific, action-oriented UI copy. Australian English.
- Visual system: `DESIGN.md` and `brand-identity/`.
- Anti-references: generic SaaS, sterile corporate healthcare software, consumer gamification, vanity-metric dashboards.

## Evidence on Hand

Sample FRED exports for two stores in `sample-data/`. No testimonials or user research are recorded in the repo. Do not invent numbers or quotes.

## Product Principles

1. Clarity before chrome: the next action is easier to find than the decoration.
2. Respect pharmacy pressure: screens survive interruptions, handheld use and patchy connectivity.
3. Urgency is functional: amber and warning language appear only when the user must act.
4. Data is accountable: counts, dates and money are specific, traceable and easy to compare.
5. Clinical dignity: restrained patterns and familiar controls over novelty.

## Accessibility & Inclusion

WCAG AA or better. Large touch targets, keyboard navigation, visible focus, screen-reader-friendly status text, reduced-motion support, and no state conveyed by colour alone.
