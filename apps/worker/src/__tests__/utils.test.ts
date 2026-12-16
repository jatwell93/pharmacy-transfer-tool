import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';

// Mock withOrgContext so tests do not require a live NEON connection
vi.mock('../db/client', () => ({
  withOrgContext: vi.fn(),
}));

import { withOrgContext } from '../db/client';
import { requireProTier } from '../lib/utils';
import type { Env, Variables } from '../types';

const mockedWithOrgContext = withOrgContext as ReturnType<typeof vi.fn>;

const DENY_MESSAGE = 'FRED API integration requires a Pro or Enterprise plan.';
const TEST_ENV = { DATABASE_URL: 'postgres://test' } as unknown as Env;

function buildApp() {
  const app = new Hono<{ Bindings: Env; Variables: Variables }>();
  app.use('*', async (c, next) => {
    c.set('orgId', 'org_test');
    await next();
  });
  app.get('/tier', async (c) => {
    const tier = await requireProTier(c);
    if (tier instanceof Response) return tier;
    return c.json({ tier });
  });
  return app;
}

describe('requireProTier', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['pro', 'pro'],
    ['enterprise', 'enterprise'],
    ['paid', 'pro'],
  ])('admits plan_tier %s as %s', async (raw, expected) => {
    mockedWithOrgContext.mockResolvedValueOnce([{ plan_tier: raw }]);
    const res = await buildApp().request('/tier', { method: 'GET' }, TEST_ENV);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tier: expected });
  });

  it.each([
    ['free', [{ plan_tier: 'free' }]],
    ['no row', []],
    ['null', [{ plan_tier: null }]],
    ['empty string', [{ plan_tier: '' }]],
    ['unknown', [{ plan_tier: 'gold' }]],
    ['case variant', [{ plan_tier: 'PRO' }]],
    ['prototype key', [{ plan_tier: 'constructor' }]],
  ])('denies %s with 403', async (_label, rows) => {
    mockedWithOrgContext.mockResolvedValueOnce(rows);
    const res = await buildApp().request('/tier', { method: 'GET' }, TEST_ENV);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: DENY_MESSAGE });
  });

  it('reads the tier through withOrgContext with the db url and org id', async () => {
    mockedWithOrgContext.mockResolvedValueOnce([{ plan_tier: 'pro' }]);
    await buildApp().request('/tier', { method: 'GET' }, TEST_ENV);
    expect(mockedWithOrgContext).toHaveBeenCalledWith('postgres://test', 'org_test', expect.any(Function));
  });
});
