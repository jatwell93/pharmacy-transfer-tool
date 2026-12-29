import { Hono } from 'hono';
import type { Env, Variables } from '../types';
import { version } from '../../package.json';

const healthRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

// GET /health — returns the verified orgId and the worker version, which the web sidebar shows
// This route is behind the auth middleware chain, so reaching it proves auth passed (AUTH-02).
healthRoute.get('/health', (c) => {
  const orgId = c.get('orgId');
  return c.json({ orgId, version });
});

export default healthRoute;
