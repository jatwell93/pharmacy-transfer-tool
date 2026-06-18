// FILE: apps/worker/src/lib/utils.ts
// Shared utilities for the PharmIQ Worker.
// Extracted from scorecard.ts:17 and dead-stock-summary.ts:17 (Phase 20).

import { neon } from '@neondatabase/serverless';
import type { Context } from 'hono';
import type { Env, Variables } from '../types';
import type { PlanTier } from './plans';

// Explicit boolean parser — the NEON HTTP driver serialises SQL `false` as the string "false".
// Boolean("false") === true, which corrupts any boolean column read-back.
// Use toBool() on every NEON boolean field, never Boolean() or !!.
export const toBool = (v: unknown): boolean => v === true || v === 'true';

type FredCtx = Context<{ Bindings: Env; Variables: Variables }>;

// Single source-of-truth Pro/Enterprise gate for FRED routes (FRED-13).
// Reproduces the match.ts:60-70 tier read verbatim (plan_tier FROM subscriptions,
// 'paid' -> 'pro' back-compat). Billing gates are security-relevant — one copy reduces drift.
// Returns the resolved PlanTier on success, OR a 403 Response when the org is on the free tier.
// Callers MUST check `tier instanceof Response` and return it immediately.
export async function requireProTier(c: FredCtx): Promise<PlanTier | Response> {
  const orgId = c.get('orgId');
  const claims = JSON.stringify({ org_id: orgId });
  const sql = neon(c.env.DATABASE_URL);
  const planResults = await sql.transaction((tx) => [
    tx`SELECT set_config('request.jwt.claims', ${claims}, true)`,
    tx`SELECT plan_tier FROM subscriptions WHERE org_id = ${orgId} LIMIT 1`,
  ]);
  const rawTier = (planResults[1] as Array<{ plan_tier: string }>)[0]?.plan_tier ?? 'free';
  const planTier: PlanTier = rawTier === 'paid' ? 'pro' : (rawTier as PlanTier);
  if (planTier === 'free') {
    return c.json({ error: 'FRED API integration requires a Pro or Enterprise plan.' }, 403);
  }
  return planTier;
}
