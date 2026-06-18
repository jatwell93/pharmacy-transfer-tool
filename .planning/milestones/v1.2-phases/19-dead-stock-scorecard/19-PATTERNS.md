# Phase 19: Dead Stock Scorecard — Pattern Map

**Mapped:** 2026-06-01
**Files analyzed:** 9 new/modified files
**Analogs found:** 9 / 9

---

## File Classification

| New / Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---------------------|------|-----------|----------------|---------------|
| `apps/worker/src/db/schema.sql` | config | CRUD | self (existing `dead_stock` block lines 40–51, 85–87, 96–98, 112, 120) | exact |
| `apps/worker/src/routes/upload.ts` | route | file-I/O + CRUD | self (dead-stock branch lines 149–211) | exact |
| `apps/worker/src/routes/scorecard.ts` (**new**) | route | request-response | `apps/worker/src/routes/dead-stock-summary.ts` | exact |
| `apps/worker/src/index.ts` | config | request-response | self (line 35 `app.route('/api', summaryRoute)`) | exact |
| `apps/web/src/hooks/useScorecard.ts` (**new**) | hook | request-response | `apps/web/src/hooks/useDeadStockSummary.ts` | exact |
| `apps/web/src/components/DeadStockScorecard.tsx` (**new**) | component | request-response | `apps/web/src/components/CostReport.tsx` + `DeadStockChart.tsx` | role-match |
| `apps/web/src/pages/Dashboard.tsx` | component | request-response | self (populated branch lines 43–79) | exact |
| `.planning/REQUIREMENTS.md` | docs | — | self (SCORE-04, line ~31) | exact |
| `.planning/ROADMAP.md` | docs | — | self (Phase 19 criterion #4) | exact |

---

## Pattern Assignments

---

### `apps/worker/src/db/schema.sql` (config, DDL modification)

**Analog:** self — mirror the `dead_stock` DDL block verbatim.

**Table definition pattern** (lines 40–51 — mirror this block after `dead_stock`):
```sql
CREATE TABLE IF NOT EXISTS dead_stock (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      TEXT NOT NULL,
  store_id    UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  sku         TEXT NOT NULL,
  description TEXT,
  soh         DOUBLE PRECISION,
  cost_ex     DOUBLE PRECISION,
  is_ranged   BOOLEAN NOT NULL DEFAULT false,
  department  TEXT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```
New table to add immediately after (same structure, different columns):
```sql
CREATE TABLE IF NOT EXISTS dead_stock_snapshots (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        TEXT NOT NULL,
  store_id      UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  snapshot_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_value   DOUBLE PRECISION NOT NULL,
  total_units   DOUBLE PRECISION NOT NULL
);
```

**Index pattern** (lines 85–87 — append after `idx_dead_stock_sku`):
```sql
CREATE INDEX IF NOT EXISTS idx_dead_stock_org   ON dead_stock(org_id);
CREATE INDEX IF NOT EXISTS idx_dead_stock_store ON dead_stock(store_id);
CREATE INDEX IF NOT EXISTS idx_dead_stock_sku   ON dead_stock(sku);
```
New indexes to add:
```sql
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_org   ON dead_stock_snapshots(org_id);
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_store ON dead_stock_snapshots(store_id);
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_date  ON dead_stock_snapshots(snapshot_date);
```

**RLS enable/force pattern** (lines 97–98 — append after `dead_stock` block):
```sql
ALTER TABLE dead_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE dead_stock FORCE ROW LEVEL SECURITY;
```
New lines:
```sql
ALTER TABLE dead_stock_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE dead_stock_snapshots FORCE ROW LEVEL SECURITY;
```

**Policy pattern** (line 112 — exact string to copy and adapt):
```sql
CREATE POLICY org_isolation ON dead_stock FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
```
New policy:
```sql
CREATE POLICY org_isolation ON dead_stock_snapshots FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
```

**GRANT pattern** (line 120 — extend existing GRANT, do not add a second line):
```sql
-- Existing:
GRANT SELECT, INSERT, UPDATE, DELETE ON orgs, stores, rou_data, dead_stock, usage_meters, subscriptions TO pharmiq_app;
-- Becomes:
GRANT SELECT, INSERT, UPDATE, DELETE ON orgs, stores, rou_data, dead_stock, dead_stock_snapshots, usage_meters, subscriptions TO pharmiq_app;
```

---

### `apps/worker/src/routes/upload.ts` (route, file-I/O + CRUD — modification)

**Analog:** self — two insertion points: (1) migration comment block at file header, (2) snapshot write in the dead-stock branch.

**Migration comment pattern** (lines 7–14 — exact style to mirror):
```typescript
// MIGRATION REQUIRED: ALTER TABLE stores ADD COLUMN store_number TEXT;
// Run once against NEON before deploying this route.
//
// MIGRATION REQUIRED (Phase 7): ALTER TABLE rou_data ADD COLUMN IF NOT EXISTS is_ranged BOOLEAN NOT NULL DEFAULT false;
// Run via NEON SQL editor as neondb_owner before deploying. Do NOT use DATABASE_URL (pharmiq_app has no DDL rights).
//
// MIGRATION REQUIRED (Phase 16): ALTER TABLE dead_stock ADD COLUMN IF NOT EXISTS department TEXT;
// Run via NEON SQL editor as neondb_owner before deploying. Do NOT use DATABASE_URL (pharmiq_app has no DDL rights).
```
New block to append (Phase 19):
```typescript
// MIGRATION REQUIRED (Phase 19): Run via NEON SQL editor as neondb_owner before deploying.
// Do NOT use DATABASE_URL (pharmiq_app has no DDL rights).
//
// CREATE TABLE IF NOT EXISTS dead_stock_snapshots (
//   id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
//   org_id        TEXT NOT NULL,
//   store_id      UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
//   snapshot_date TIMESTAMPTZ NOT NULL DEFAULT now(),
//   total_value   DOUBLE PRECISION NOT NULL,
//   total_units   DOUBLE PRECISION NOT NULL
// );
// CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_org   ON dead_stock_snapshots(org_id);
// CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_store ON dead_stock_snapshots(store_id);
// CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_date  ON dead_stock_snapshots(snapshot_date);
// ALTER TABLE dead_stock_snapshots ENABLE ROW LEVEL SECURITY;
// ALTER TABLE dead_stock_snapshots FORCE ROW LEVEL SECURITY;
// CREATE POLICY org_isolation ON dead_stock_snapshots
//   FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
// GRANT SELECT, INSERT, UPDATE, DELETE ON dead_stock_snapshots TO pharmiq_app;
```

**Dead-stock branch integration point** (lines 162–180 — insertion target is between line 175 and line 177):

Lines 162–181 for full context:
```typescript
      } catch (_err) {
        return c.json(
          {
            error: 'Dead-Stock Report could not be read...',
            field: 'dsFile',
          },
          400,
        );
      }

      dsRowCount = rows.length;

      // D-09: negative cost_ex warnings loop (lines 167–175)
      for (const row of rows) {
        if (!Number.isNaN(row.costEx) && row.costEx < 0) {
          warnings.push({ ... });
        }
      }

      // <<< SNAPSHOT WRITE INSERTS HERE — before the DELETE >>>

      await withOrgContext<void>(
        dbUrl,
        orgId,
        (tx) => tx`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}`,
      );
```

**Snapshot write pattern** (to insert between warnings loop and DELETE call):
```typescript
      // Phase 19 — D-02: compute snapshot totals from incoming rows BEFORE DELETE.
      // Mirror the null logic from the cost coercion below: costEx valid when not NaN and >= 0.
      let snapshotValue = 0;
      let snapshotUnits = 0;
      for (const row of rows) {
        const validCost = !Number.isNaN(row.costEx) && row.costEx >= 0;
        const validSoh  = !Number.isNaN(row.soh);
        if (validCost && validSoh) snapshotValue += row.costEx * row.soh;
        if (validSoh)              snapshotUnits += row.soh;
      }
      await withOrgContext<void>(
        dbUrl,
        orgId,
        (tx) => tx`
          INSERT INTO dead_stock_snapshots (org_id, store_id, snapshot_date, total_value, total_units)
          VALUES (${orgId}, ${storeId}::uuid, NOW(), ${snapshotValue}, ${snapshotUnits})
        `,
      );
```

**withOrgContext call pattern** (lines 177–181 — exact shape every new query must copy):
```typescript
      await withOrgContext<void>(
        dbUrl,
        orgId,
        (tx) => tx`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}`,
      );
```

---

### `apps/worker/src/routes/scorecard.ts` (**new**, route, request-response)

**Analog:** `apps/worker/src/routes/dead-stock-summary.ts` — copy all structural elements.

**Imports + route instantiation pattern** (lines 1–12):
```typescript
// FILE: apps/worker/src/routes/dead-stock-summary.ts
import { Hono } from 'hono';
import type { Env, Variables } from '../types';
import { withOrgContext } from '../db/client';

const summaryRoute = new Hono<{ Bindings: Env; Variables: Variables }>();
```
New file starts:
```typescript
// FILE: apps/worker/src/routes/scorecard.ts
// GET /scorecard — returns Dead Stock Scorecard data: top-5 SKUs, top-5 departments,
// monthly trend, rolling-30 MoM, and hasCostData flag.
import { Hono } from 'hono';
import type { Env, Variables } from '../types';
import { withOrgContext } from '../db/client';

const scorecardRoute = new Hono<{ Bindings: Env; Variables: Variables }>();
```

**Handler skeleton + orgId/dbUrl extraction** (lines 14–17):
```typescript
summaryRoute.get('/dead-stock-summary', async (c) => {
  try {
    const orgId = c.get('orgId');
    const dbUrl = c.env.DATABASE_URL;
```
New route:
```typescript
scorecardRoute.get('/scorecard', async (c) => {
  try {
    const orgId = c.get('orgId');
    const dbUrl = c.env.DATABASE_URL;
```

**withOrgContext typed query pattern** (lines 23–43 — template for each of the 5 queries):
```typescript
    const rows = await withOrgContext<Array<{
      name: string;
      total_units: number;
      total_value: number;
      has_cost_data: boolean;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        SELECT
          s.name,
          COALESCE(SUM(d.soh) FILTER (WHERE d.soh IS NOT NULL), 0)                                       AS total_units,
          COALESCE(SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL), 0) AS total_value,
          (COUNT(d.cost_ex) FILTER (WHERE d.cost_ex IS NOT NULL) > 0)                                    AS has_cost_data
        FROM stores s
        LEFT JOIN dead_stock d ON d.store_id = s.id
        WHERE s.org_id = ${orgId}
        GROUP BY s.id, s.name
        ORDER BY s.name ASC
      `,
    );
```

**FILTER (WHERE ... IS NOT NULL) idiom** — canonical dead stock value definition (line 35):
```typescript
COALESCE(SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL), 0) AS total_value,
```

**Defensive coercion pattern** (lines 48–53 — apply to every field in every map()):
```typescript
    return c.json({
      stores: rows.map((r) => ({
        name: r.name,
        totalUnits: Number(r.total_units),
        totalValue: Number(r.total_value),
        hasCostData: Boolean(r.has_cost_data),
      })),
    });
```

**Error handler pattern** (lines 55–58):
```typescript
  } catch (err) {
    console.error('[dead-stock-summary] handler error:', err);
    return c.json({ error: 'Failed to load dead stock summary. Please try again.' }, 500);
  }
```
New route uses:
```typescript
  } catch (err) {
    console.error('[scorecard] handler error:', err);
    return c.json({ error: 'Failed to load scorecard. Please try again.' }, 500);
  }
```

**Export pattern** (line 61):
```typescript
export default summaryRoute;
// → export default scorecardRoute;
```

---

### `apps/worker/src/index.ts` (config, route registration — modification)

**Analog:** self — append one line after the existing `summaryRoute` registration.

**Route registration pattern** (lines 8–9 + 35 — exact shape to copy):
```typescript
import summaryRoute from './routes/dead-stock-summary';
// ...
app.route('/api', summaryRoute);
```
Add:
```typescript
import scorecardRoute from './routes/scorecard';
// ...
app.route('/api', scorecardRoute);
```
Full import block for reference (lines 1–10):
```typescript
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { clerkAuth, requireOrg } from './middleware/auth';
import healthRoute from './routes/health';
import uploadRoute from './routes/upload';
import matchRoute from './routes/match';
import billingRoute from './routes/billing';
import summaryRoute from './routes/dead-stock-summary';
import webhookRoute from './routes/webhook';
import type { Env, Variables } from './types';
```

---

### `apps/web/src/hooks/useScorecard.ts` (**new**, hook, request-response)

**Analog:** `apps/web/src/hooks/useDeadStockSummary.ts` — copy structure in full, change endpoint and types.

**Full source to mirror** (lines 1–48):
```typescript
import { useState, useEffect, useCallback } from 'react';
import { useFetch } from './useFetch';

export interface StoreSummary {
  name: string;
  totalUnits: number;
  totalValue: number;
  hasCostData: boolean;
}

export interface DeadStockSummary {
  stores: StoreSummary[];
}

export function useDeadStockSummary() {
  const fetchApi = useFetch();
  const [summary, setSummary] = useState<DeadStockSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/api/dead-stock-summary');
      if (!res.ok) throw new Error('Failed to load dead stock summary');
      const data = (await res.json()) as DeadStockSummary;
      setSummary(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [fetchApi]);

  useEffect(() => { refetch(); }, [refetch]);

  return { summary, loading, error, refetch };
}
```
Adapt to:
- Interface name: `ScoreData` (matching scorecard JSON response shape)
- State variable: `scorecard` / `setScorecard`
- Endpoint: `'/api/scorecard'`
- Error message: `'Failed to load scorecard'`
- Return: `{ scorecard, loading, error, refetch }`

**useFetch import pattern** (lines 1–2 — use exactly as shown; do not duplicate getToken logic):
```typescript
import { useState, useEffect, useCallback } from 'react';
import { useFetch } from './useFetch';
```

---

### `apps/web/src/components/DeadStockScorecard.tsx` (**new**, component, request-response)

**Analogs:** `apps/web/src/components/CostReport.tsx` (design system tokens, card layout, formatAUD) and `apps/web/src/components/DeadStockChart.tsx` (recharts conventions).

**formatAUD helper** (CostReport.tsx lines 14–21 — copy verbatim):
```typescript
function formatAUD(value: number): string {
  return value.toLocaleString('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
```

**Metric card pattern** (CostReport.tsx lines 126–138):
```typescript
<div className="inline-block rounded-lg border border-[var(--color-border-light)] bg-[var(--color-surface-gray)] p-4 min-w-[160px]">
  <p className="text-[12px] text-[var(--color-text-muted)] mb-1 leading-snug">
    Recoverable Value<br />from matched transfers
  </p>
  <p
    className="text-2xl font-semibold text-[#0F766E]"
    style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
  >
    {formatAUD(recoverableValue)}
  </p>
</div>
```

**Muted collecting-state message pattern** (CostReport.tsx line 55–58):
```typescript
<p className="text-[13px] text-[var(--color-text-muted)]">
  Upload a dead stock file to see values here.
</p>
```
Use same style for "Trend builds as you upload over time" and "No prior period to compare yet" messages (D-06, D-16).

**Grid layout for ranked lists** (CostReport.tsx line 154):
```typescript
<div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 mb-6">
```
Adapt to two fixed columns for SKU list / Dept list side-by-side.

**recharts brand hex palette** (DeadStockChart.tsx lines 3–4 — use these literals in SVG props):
```typescript
// PharmIQ brand hex colours — must be hex literals (CSS variables do not work in SVG fill)
const CHART_COLOURS = ['#0F766E', '#D97706', '#14B8A6', '#B45309', '#0D5D5A'];
```
For the trend AreaChart: primary stroke/fill = `'#0F766E'`, fillOpacity = `0.15`.

**recharts component conventions** (DeadStockChart.tsx lines 86–116):
```typescript
<ResponsiveContainer width="100%" height={300}>
  <PieChart style={{ overflow: 'visible' }}>
    <Pie
      ...
      isAnimationActive={false}   // always false — prevents re-render flicker
    >
```
For AreaChart equivalent:
```typescript
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

<ResponsiveContainer width="100%" height={200}>
  <AreaChart data={trendData}>
    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" />
    <XAxis
      dataKey="month"
      tickFormatter={(val) => new Date(val).toLocaleDateString('en-AU', { month: 'short', year: '2-digit' })}
      tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
    />
    <YAxis
      tickFormatter={(val) => `$${(val / 1000).toFixed(0)}k`}
      tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
    />
    <Tooltip
      contentStyle={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border-light)',
        borderRadius: '8px',
        fontSize: '13px',
      }}
      formatter={(val: number) => [formatAUD(val), 'Dead Stock Value']}
      labelFormatter={(label) => new Date(label).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })}
    />
    <Area
      type="monotone"
      dataKey="totalValue"
      stroke="#0F766E"
      fill="#0F766E"
      fillOpacity={0.15}
      isAnimationActive={false}
    />
  </AreaChart>
</ResponsiveContainer>
```
Note: CSS vars (`var(--color-text-secondary)`, `var(--color-border-light)`) ARE safe on `tick.fill` and `CartesianGrid stroke`. They are NOT safe on `Area stroke/fill` — use hex literals there.

**MoM colour semantics** — inverted from standard finance (D-12): green (`#0F766E`) when delta < 0 (value drops = good), red (`#DC2626`) when delta > 0 (value rises = bad).

**Font tokens** (Dashboard.tsx lines 22 + 52 — two font styles in play):
```tsx
// Headings / large numbers:
style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
// Body / labels:
style={{ fontFamily: "'Inter', system-ui, sans-serif" }}
```

**hasCostData nudge pattern** — reuse exact wording from CostReport.tsx line 82:
```typescript
<p className="text-[13px] text-[var(--color-text-muted)]">
  Re-upload dead stock using FRED Stock Valuation report format to see dollar values.
</p>
```
Phase 19 version (D-13): show as a small inline note below the ranked lists, not as a full replacement of the panel.

---

### `apps/web/src/pages/Dashboard.tsx` (component, request-response — modification)

**Analog:** self — target is the populated branch.

**Outer container** (line 13):
```tsx
<div className="max-w-xl">
```
Split into narrow CTA wrapper + wider scorecard wrapper (D-07):
```tsx
<>
  {/* Narrow CTA column — original max-w-xl preserved */}
  <div className="max-w-xl mb-8">
    {/* existing h1, p, p, flex CTA row */}
  </div>
  {/* Scorecard panel — wider container */}
  <div className="max-w-4xl">
    <DeadStockScorecard ... />
  </div>
</>
```
The outer `<AppShell>` and the empty state branch (lines 19–42) remain completely unchanged.

**Populated branch structure** (lines 43–79 — exact insertion target):
```tsx
        ) : (
          /* Populated state */
          <>
            <h1 ...>Ready to run a match</h1>
            <p ...>{stores.length} stores...</p>
            <p ...>Select your months-cover...</p>
            <div className="flex items-center gap-3">
              {/* Run Match button */}
              {/* Manage stores link */}
            </div>
          </>               {/* ← scorecard div goes AFTER this closing </> */}
        )}
```

**Import pattern** (lines 1–3):
```tsx
import { Upload, GitCompare, ArrowRight } from 'lucide-react';
import AppShell from '../components/AppShell';
import { useStores } from '../hooks/useStores';
```
Add:
```tsx
import { DeadStockScorecard } from '../components/DeadStockScorecard';
import { useScorecard } from '../hooks/useScorecard';
```

---

## Shared Patterns

### withOrgContext — RLS-scoped query wrapper
**Source:** `apps/worker/src/db/client.ts` (entire file, 32 lines)
**Apply to:** `scorecard.ts` (all 5 queries), snapshot write in `upload.ts`

Key constraint (client.ts lines 9–11): the callback passed to `withOrgContext` MUST be synchronous and return a single `tx\`...\`` expression. No `await` inside the callback. For multiple queries, use multiple sequential `await withOrgContext(...)` calls.

```typescript
export async function withOrgContext<T>(
  databaseUrl: string,
  orgId: string,
  fn: (tx: NeonQueryFunctionInTransaction<false, false>) => ReturnType<NeonQueryFunctionInTransaction<false, false>>
): Promise<T>
```

### Defensive numeric/boolean coercion
**Source:** `apps/worker/src/routes/dead-stock-summary.ts` lines 48–53
**Apply to:** All scorecard query result maps in `scorecard.ts`

NEON HTTP driver may serialize `DOUBLE PRECISION`, aggregate results, and `BOOLEAN` as strings. Always wrap:
- Numeric fields: `Number(r.field_name)`
- Boolean fields: `Boolean(r.field_name)`

### FILTER (WHERE ... IS NOT NULL) aggregate pattern
**Source:** `apps/worker/src/routes/dead-stock-summary.ts` lines 34–36
**Apply to:** All `SUM(cost_ex * soh)` and `COUNT(cost_ex)` expressions in `scorecard.ts` queries

```sql
COALESCE(SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL), 0) AS total_value,
(COUNT(d.cost_ex) FILTER (WHERE d.cost_ex IS NOT NULL) > 0) AS has_cost_data
```

### useFetch authentication wrapper
**Source:** `apps/web/src/hooks/useFetch.ts` lines 1–22
**Apply to:** `useScorecard.ts` — call `useFetch()` and use the returned `fetchApi` function; do not replicate the `getTokenRef` logic.

```typescript
const fetchApi = useFetch();
// then:
const res = await fetchApi('/api/scorecard');
```

### CSS design token usage in components
**Source:** `apps/web/src/components/CostReport.tsx` (throughout) + `apps/web/src/pages/Dashboard.tsx`
**Apply to:** `DeadStockScorecard.tsx`

| Token | Use |
|-------|-----|
| `var(--color-surface-gray)` | Card / metric tile background |
| `var(--color-border-light)` | Card borders, chart grid, tooltip border |
| `var(--color-text-muted)` | Collecting-state messages, placeholders, notes |
| `var(--color-text-secondary)` | Labels, supporting text, chart tick fill |
| `var(--color-text-primary)` | Headings, primary values |
| `#0F766E` | Positive/improving values, SVG fill for teal area |
| `#DC2626` | Negative/worsening values (MoM red arrow) |
| `#D97706` | Amber / secondary accent |
| `'Space Grotesk'` | Large numbers, headings (`style` prop) |
| `'Inter'` | Body text, labels (`style` prop) |

### Hono route error handler
**Source:** `apps/worker/src/routes/dead-stock-summary.ts` lines 55–58
**Apply to:** `scorecard.ts` catch block

```typescript
  } catch (err) {
    console.error('[<route-name>] handler error:', err);
    return c.json({ error: 'Failed to load <resource>. Please try again.' }, 500);
  }
```

---

## No Analog Found

All files in scope have close analogs. No entries in this section.

---

## Metadata

**Analog search scope:** `apps/worker/src/routes/`, `apps/worker/src/db/`, `apps/web/src/hooks/`, `apps/web/src/components/`, `apps/web/src/pages/`
**Files read for pattern extraction:** 10 (dead-stock-summary.ts, useDeadStockSummary.ts, useFetch.ts, index.ts, Dashboard.tsx, DeadStockChart.tsx, CostReport.tsx, schema.sql, upload.ts excerpt, client.ts)
**Pattern extraction date:** 2026-06-01
