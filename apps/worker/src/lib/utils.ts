// FILE: apps/worker/src/lib/utils.ts
// Shared utilities for the PharmIQ Worker.
// Extracted from scorecard.ts:17 and dead-stock-summary.ts:17 (Phase 20).

import type { Context } from 'hono';
import { withOrgContext } from '../db/client';
import type { Env, Variables } from '../types';
import type { PlanTier } from './plans';

// Explicit boolean parser — the NEON HTTP driver serialises SQL `false` as the string "false".
// Boolean("false") === true, which corrupts any boolean column read-back.
// Use toBool() on every NEON boolean field, never Boolean() or !!.
export const toBool = (v: unknown): boolean => v === true || v === 'true';

type FredCtx = Context<{ Bindings: Env; Variables: Variables }>;

// Deny-by-default tier allowlist. A switch (not an object lookup) so prototype keys such as
// 'constructor' can never resolve truthy. 'paid' is legacy v1 back-compat (same as match.ts).
function resolveProTier(raw: string | null | undefined): PlanTier | null {
  switch (raw) {
    case 'pro':
      return 'pro';
    case 'enterprise':
      return 'enterprise';
    case 'paid':
      return 'pro';
    default:
      return null;
  }
}

// Single source-of-truth Pro/Enterprise gate for FRED routes (FRED-13).
// Deny-by-default allowlist: only pro / enterprise / legacy paid pass; no row, null, '', 'free',
// unknown and case-variant tiers are all refused. subscriptions.status is intentionally not
// consulted because match.ts gates on plan_tier only and the Stripe webhook resets plan_tier to
// 'free' when a subscription is deleted (parity with match.ts).
// Returns the resolved PlanTier on success, OR a 403 Response when the org is not entitled.
// Callers MUST check `tier instanceof Response` and return it immediately.
export async function requireProTier(c: FredCtx): Promise<PlanTier | Response> {
  const orgId = c.get('orgId');
  const rows = await withOrgContext<Array<{ plan_tier: string | null }>>(
    c.env.DATABASE_URL,
    orgId,
    (tx) => tx`SELECT plan_tier FROM subscriptions WHERE org_id = ${orgId} LIMIT 1`,
  );
  const tier = resolveProTier(rows[0]?.plan_tier);
  if (tier === null) {
    return c.json({ error: 'FRED API integration requires a Pro or Enterprise plan.' }, 403);
  }
  return tier;
}
