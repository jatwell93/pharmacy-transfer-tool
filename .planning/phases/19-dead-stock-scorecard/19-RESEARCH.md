# Phase 19: Dead Stock Scorecard — Research

**Researched:** 2026-06-01
**Domain:** NEON Postgres (new table + snapshot write) · Hono Worker route · React/recharts dashboard panel
**Confidence:** HIGH — all findings verified against live codebase files

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** New NEON table `dead_stock_snapshots`: `org_id TEXT`, `store_id UUID FK→stores`, `snapshot_date TIMESTAMPTZ DEFAULT now()`, `total_value DOUBLE PRECISION NOT NULL`, `total_units DOUBLE PRECISION NOT NULL`. One row per store per dead-stock upload.
- **D-02:** Snapshot written inside the dead-stock branch of `upload.ts` — compute totals from incoming `rows`. D-02 permits writing the snapshot BEFORE the `DELETE FROM dead_stock` **or immediately after the new insert**, provided it captures the *incoming* upload's position (not the soon-to-be-deleted prior rows). **This phase takes the "immediately after the new insert" option** (see Plan 19-02): the `INSERT INTO dead_stock_snapshots` is issued AFTER the successful `DELETE` + `INSERT INTO dead_stock`, with totals still computed from the in-memory incoming `rows`. This prevents false trend/MoM history on a failed upload (per REVIEWS.md HIGH finding). `total_value = Σ(cost_ex × soh)` where `cost_ex` is non-null; `total_units = Σ(soh)`.
- **D-03:** Snapshots written on dead-stock uploads only (never ROU).
- **D-04:** Schema: add DDL to `schema.sql`; add `-- MIGRATION REQUIRED (Phase 19)` comment block in `upload.ts` header. Run as `neondb_owner` via NEON SQL editor before deploy. RLS policy MUST match `org_id = current_setting('request.jwt.claims', true)::json->>'org_id'`.
- **D-05:** Trend chart: one point per calendar month = sum across stores of each store's LATEST snapshot that month.
- **D-06:** Top-5 SKUs and Top-5 Departments work immediately from `dead_stock` table. Trend chart and MoM show collecting-state messages until ≥2 points / prior window exists.
- **D-07:** Rendered in `Dashboard.tsx` populated state, below existing CTAs. Widen page container beyond `max-w-xl`. Empty state unchanged.
- **D-08:** Free tier — no plan_tier gate.
- **D-09:** Vertical layout: (1) MoM headline, (2) two side-by-side ranked lists, (3) full-width trend chart.
- **D-10:** Top-5 SKUs ranked per `(store, sku)` holding. Same SKU can appear from multiple stores. Show SKU + description + source store + value.
- **D-11:** Top-5 Departments merged org-wide (sum across stores, group by department name, ranked desc, top 5).
- **D-12:** MoM = rolling 30 days vs prior 30 days (NOT calendar month). Green when value drops, red when it rises. Show $ change and % change.
- **D-12-value:** Value = `cost_ex × soh` everywhere (`SUM(cost_ex * soh) FILTER (WHERE cost_ex IS NOT NULL AND soh IS NOT NULL)`).
- **D-13:** Null `cost_ex` rows excluded from rankings. Reuse `hasCostData` signal for "Some items have no cost" note.
- **D-14:** Blank/null `department` → bucket `"(No department)"`. Ranks like any other department.
- **D-15:** Rolling-30 total = average-of-snapshots per store in window, then sum across stores. Applied to both current and prior 30-day windows.
- **D-16:** No prior-window data → show current period total with muted "No prior period to compare yet" label, no arrow.
- **D-17:** PLAN MUST include a task to reword REQUIREMENTS.md SCORE-04 and ROADMAP.md Phase 19 criterion #4 from "previous calendar month" to "rolling 30-day vs prior 30-day".

### Claude's Discretion

- Exact Dashboard container restructure (widened scorecard vs narrow CTA column).
- Trend chart type: `LineChart` or `AreaChart` (recharts). Use hex brand colours (CSS vars don't work in SVG fill).
- Currency/number formatting helper — follow `formatAUD` from `CostReport.tsx`.
- Two ranked lists: simple `<ul>` or small card components — follow CSS-variable design system.
- New API route shape: recommend `GET /api/scorecard` (new route, not extending dead-stock-summary).

### Deferred Ideas (OUT OF SCOPE)

- Per-store trend breakdown / store toggle on trend chart.
- Department-level or SKU-level trend over time.
- Backfilling historical snapshots.

</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SCORE-01 | User can see a scorecard panel showing the top 5 dead stock SKUs by total value across the org | Answered by D-10: `(store, sku)` holdings ranked by `cost_ex * soh`; query against live `dead_stock` table |
| SCORE-02 | User can see the top 5 departments by total dead stock value across the org | Answered by D-11 + D-14: org-wide group by department, null/blank → "(No department)" bucket |
| SCORE-03 | User can see an all-time trend chart of total dead stock value over time | Answered by D-01 + D-05: new `dead_stock_snapshots` table; monthly aggregation using DISTINCT ON per store per month |
| SCORE-04 | User can see a month-over-month comparison (rolling 30 vs prior 30 days) | Answered by D-12 + D-15 + D-16; REQUIREMENTS.md text must be reworded (D-17) |

</phase_requirements>

---

## Summary

Phase 19 adds a Dead Stock Scorecard panel to `Dashboard.tsx`. The panel has four components: top-5 SKU holdings by value, top-5 departments by value, a monthly trend chart, and a rolling-30-day MoM headline. The most critical new piece is the `dead_stock_snapshots` table — without it, trend and MoM data cannot exist because `upload.ts` does a full `DELETE FROM dead_stock` per store on every upload, leaving no history.

The snapshot write is the riskiest integration point. It computes `total_value` and `total_units` from the parsed `rows` array (which is in memory the whole time), and the `INSERT INTO dead_stock_snapshots` is issued in the existing dead-stock branch of `upload.ts` AFTER the successful `DELETE FROM dead_stock` and `INSERT INTO dead_stock` (D-02's "immediately after the new insert" option). Ordering the snapshot last means a failed upload — which 500s before reaching the snapshot — records no false history. The rest of the backend is a new `GET /api/scorecard` Hono route that mirrors `dead-stock-summary.ts` patterns.

The frontend is a new `useScorecard` hook (mirrors `useDeadStockSummary.ts`) plus a `DeadStockScorecard.tsx` component rendered in `Dashboard.tsx`'s populated branch below the CTA buttons. recharts `AreaChart`/`LineChart` (already a dependency at `^3.8.1`) provides the trend chart; the existing project convention of hex brand colours in SVG applies.

**Primary recommendation:** Implement in four distinct task groups — (1) schema DDL + migration comment, (2) snapshot write in upload.ts, (3) new scorecard Worker route, (4) frontend hook + Dashboard component.

---

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Snapshot capture (history write) | API / Backend (`upload.ts`) | Database | Happens at upload time; frontend never touches this |
| Top-5 SKU query | API / Backend (new route) | Database (RLS-scoped) | Aggregation SQL belongs in Worker, not client |
| Top-5 Department query | API / Backend (new route) | Database | Same; org-wide GROUP BY with null bucket |
| Monthly trend aggregation | API / Backend (new route) | Database | DISTINCT ON + date_trunc SQL complexity belongs in Worker |
| Rolling-30 MoM calculation | API / Backend (new route) | — | Two-window average-of-snapshots; Worker computes, sends result |
| Scorecard panel rendering | Frontend (Dashboard.tsx) | — | React component consuming a single `/api/scorecard` JSON response |
| hasCostData signal | API / Backend (new route) | — | Reuse existing pattern; Worker reads dead_stock and passes flag |

---

## Standard Stack

### Core — already in project, no new installs

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@neondatabase/serverless` | existing | NEON HTTP driver | Already used by all routes; `withOrgContext` wrapper |
| `hono` | existing | Worker route framework | All routes use it; new scorecard route is a Hono route |
| `recharts` | `^3.8.1` [VERIFIED: apps/web/package.json] | Trend chart | Already a dependency; `PostMatchChart`, `DeadStockChart` both use it |
| `react` | `^19.0.0` | Frontend framework | Project standard |

### No new packages required

All capabilities are covered by the existing stack. `recharts` 3.x is already installed; `AreaChart`/`LineChart` are part of the same package as the `PieChart` and `BarChart` already in use.

---

## Architecture Patterns

### System Architecture Diagram

```
Dead-Stock Upload (POST /api/upload)
        │
        ▼
  parseDeadStockFile()           rows: DeadStockRow[]
        │                        (has: sku, soh, costEx, department)
        │
        ├──► Compute snapshot totals from rows (held in memory)
        │      total_value = Σ(costEx * soh) where costEx not NaN/null
        │      total_units = Σ(soh)
        │
        ├──► DELETE FROM dead_stock (store_id)          ──► NEON (RLS org_id)
        │
        ├──► INSERT INTO dead_stock (rows)              ──► NEON (RLS org_id)
        │
        └──► INSERT INTO dead_stock_snapshots           ──► NEON (RLS org_id)
               (issued LAST, only after the dead_stock INSERT succeeds —
                a failed upload 500s above and records NO snapshot;
                totals are still the incoming rows captured pre-DELETE)


GET /api/scorecard  (new Hono route)
        │
        ├── Query 1: Top-5 SKU holdings ──────► dead_stock (latest)
        │     SELECT store_name, sku, description,
        │            SUM(cost_ex*soh) FILTER(cost_ex/soh not null) AS value
        │     GROUP BY store_id, sku
        │     ORDER BY value DESC LIMIT 5
        │
        ├── Query 2: Top-5 Departments ────────► dead_stock (latest)
        │     SELECT COALESCE(NULLIF(department,''),'(No department)') AS dept,
        │            SUM(cost_ex*soh) FILTER(...) AS value
        │     GROUP BY dept ORDER BY value DESC LIMIT 5
        │
        ├── Query 3: Monthly trend ─────────────► dead_stock_snapshots
        │     DISTINCT ON (store_id, month) latest snapshot per store per month
        │     then SUM across stores per month → [ {month, value} ]
        │
        ├── Query 4: Rolling-30 MoM ────────────► dead_stock_snapshots
        │     Per store: AVG(total_value) in [now-30d, now]
        │               AVG(total_value) in [now-60d, now-30d]
        │     SUM across stores for each window → current/prior
        │
        └── Query 5: hasCostData ───────────────► dead_stock
              (COUNT(cost_ex) FILTER(IS NOT NULL) > 0) org-wide
        │
        ▼
  JSON response → useScorecard hook → DeadStockScorecard.tsx → Dashboard.tsx
```

### Recommended Project Structure (new files only)

```
apps/worker/src/routes/
└── scorecard.ts          # New: GET /api/scorecard route

apps/web/src/
├── hooks/
│   └── useScorecard.ts   # New: mirrors useDeadStockSummary pattern
└── components/
    └── DeadStockScorecard.tsx  # New: MoM + ranked lists + trend chart
```

**Modified files:**
- `apps/worker/src/db/schema.sql` — add `dead_stock_snapshots` DDL block
- `apps/worker/src/routes/upload.ts` — add snapshot write + migration comment
- `apps/worker/src/index.ts` — register `scorecardRoute`
- `apps/web/src/pages/Dashboard.tsx` — add scorecard in populated branch
- `.planning/REQUIREMENTS.md` — reword SCORE-04 (D-17)
- `.planning/ROADMAP.md` — reword Phase 19 criterion #4 (D-17)

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Time-series chart | Custom SVG/canvas renderer | `recharts` `AreaChart` / `LineChart` | Already installed; `ResponsiveContainer` handles resize |
| AUD currency formatting | Custom formatter | `value.toLocaleString('en-AU', { style: 'currency', currency: 'AUD', ... })` | `formatAUD` function already in `CostReport.tsx` — copy or import |
| "Latest per store per month" aggregation | JS post-processing | `DISTINCT ON (store_id, date_trunc('month', snapshot_date))` in SQL | NEON does this efficiently; pushing to JS wastes transfer |
| Rolling-30 window averages | Two separate queries with JS averaging | Single SQL query with two conditional aggregates using date filters | Fewer round-trips; NEON handles the window math |
| RLS-scoped query | Wrapping raw `neon()` with manual org_id filter | `withOrgContext(dbUrl, orgId, tx => tx\`...\`)` | Established pattern; RLS policy enforces isolation at DB layer |

---

## Phase 16 Dependency Status — CRITICAL CHECK

**Finding: Phase 16 IS delivered** [VERIFIED: codebase]

Evidence:
1. `apps/worker/src/db/schema.sql` line 49: `department TEXT` column exists in the `dead_stock` table definition [VERIFIED: schema.sql line 49].
2. `apps/worker/src/lib/parser.ts` line 25: `DeadStockRow` interface has `department: string` field [VERIFIED: parser.ts line 25].
3. `apps/worker/src/lib/parser.ts` lines 317–319: `department` is extracted from the upload and stored [VERIFIED: parser.ts lines 317-319].
4. `apps/worker/src/routes/upload.ts` lines 194, 207: `departments` array is populated and inserted into `dead_stock` via UNNEST [VERIFIED: upload.ts lines 194, 207].
5. STATE.md line 124 confirms: "Phase 16: department TEXT column on dead_stock is nullable (no DEFAULT) — null from pre-migration rows coerced to '' in match route".
6. ROADMAP.md marks Phase 16 as "In progress" (checkbox unchecked), but this is a documentation drift — the code is fully implemented and the migration was applied 2026-05-13.

**Conclusion:** The `department` column is live in NEON and populated by uploads. SCORE-02 dependency is satisfied. The ROADMAP checkbox discrepancy is a docs artefact; do not block Phase 19 on Phase 16.

---

## Snapshot Write — Exact Integration Point

**File:** `apps/worker/src/routes/upload.ts`
**Dead-stock branch starts:** Line 149 (`if (dsFile instanceof File) {`)
**Parse completes at:** Line 162 (`rows = parseDeadStockFile(buf, dsFile.name)`)
**DELETE occurs at:** Line 180 (`tx\`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}\``)
**INSERT occurs at:** Lines 199–210 (UNNEST pattern)

**Snapshot ordering (D-02, "immediately after the new insert" option):** Compute `total_value`/`total_units` from the in-memory `rows` (the rows are available the whole time — the compute can sit anywhere after the parse succeeds, e.g. near the negative-cost loop ~lines 175). But the `INSERT INTO dead_stock_snapshots` itself is issued AFTER the successful `INSERT INTO dead_stock` (~lines 199–210). The effective DB call order in the dead-stock branch is:

```
1. DELETE FROM dead_stock        (line ~180)
2. INSERT INTO dead_stock (rows) (lines ~199–210)
3. INSERT INTO dead_stock_snapshots  (NEW — issued only after step 2 succeeds)
```

**Why after the insert, not before the DELETE:** The captured totals are identical either way (they come from the incoming `rows`, not from a DB read). Ordering the snapshot LAST means a failed `DELETE` or `INSERT INTO dead_stock` — which propagates to the outer catch and returns 500 before step 3 — records NO snapshot. A before-DELETE write would persist a snapshot even when the upload subsequently fails, producing false trend/MoM history (REVIEWS.md HIGH finding). D-02 explicitly permits this branch.

**Available fields at write time:**
- `rows[n].costEx` — number (NaN when absent/negative/non-numeric per upload.ts D-08/D-09 coercion, which runs at lines 188–193)
- `rows[n].soh` — number (NaN when non-numeric)
- `orgId` — string from `c.get('orgId')`
- `storeId` — string (UUID) resolved earlier in the handler

**Important:** The `costEx` coercion in the upload handler (lines 188–193) converts negative to `null` and NaN to `null` for DB storage, but the `rows` array still has the raw parsed values. The snapshot write should mirror the same null logic: `cost_ex` is non-null for snapshot purposes when `!Number.isNaN(r.costEx) && r.costEx >= 0`.

**Snapshot compute pattern:**
```typescript
// Compute snapshot totals from incoming rows (D-02)
// Computed from in-memory rows; the INSERT is issued AFTER the dead_stock insert (below).
let snapshotValue = 0;
let snapshotUnits = 0;
for (const row of rows) {
  const validCost = !Number.isNaN(row.costEx) && row.costEx >= 0;
  const validSoh = !Number.isNaN(row.soh);
  if (validCost && validSoh) {
    snapshotValue += row.costEx * row.soh;
  }
  if (validSoh) {
    snapshotUnits += row.soh;
  }
}

// ... DELETE FROM dead_stock ... then INSERT INTO dead_stock (rows) ...

// Write snapshot AFTER the dead_stock INSERT succeeds (one withOrgContext call).
// A failed upload 500s before reaching here, so no false-history snapshot is recorded.
await withOrgContext<void>(
  dbUrl,
  orgId,
  (tx) => tx`
    INSERT INTO dead_stock_snapshots (org_id, store_id, snapshot_date, total_value, total_units)
    VALUES (${orgId}, ${storeId}::uuid, NOW(), ${snapshotValue}, ${snapshotUnits})
  `,
);
```

[VERIFIED: upload.ts structure; pattern derived from existing `withOrgContext` calls in same file]

---

## Schema DDL — Exact Convention to Mirror

**File:** `apps/worker/src/db/schema.sql`

The `dead_stock` block spans lines 40–51 (table), 85–87 (indexes), 96–98 (RLS enable/force), 112 (policy), 120 (GRANT). The `dead_stock_snapshots` table must follow this pattern verbatim:

```sql
-- Add to table definitions section (after dead_stock, before usage_meters):
CREATE TABLE IF NOT EXISTS dead_stock_snapshots (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        TEXT NOT NULL,
  store_id      UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  snapshot_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  total_value   DOUBLE PRECISION NOT NULL,
  total_units   DOUBLE PRECISION NOT NULL
);

-- Add to indexes section:
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_org   ON dead_stock_snapshots(org_id);
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_store ON dead_stock_snapshots(store_id);
CREATE INDEX IF NOT EXISTS idx_dead_stock_snapshots_date  ON dead_stock_snapshots(snapshot_date);

-- Add to RLS enable section:
ALTER TABLE dead_stock_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE dead_stock_snapshots FORCE ROW LEVEL SECURITY;

-- Add to policies section (matches exact pattern from line 112):
CREATE POLICY org_isolation ON dead_stock_snapshots
  FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));

-- Add to GRANT section (line 120):
-- Extend: GRANT SELECT, INSERT, UPDATE, DELETE ON ... dead_stock_snapshots ... TO pharmiq_app;
```

[VERIFIED: schema.sql — verbatim pattern copied from existing tables]

**Migration comment block for `upload.ts` header** (follow Phase 16 pattern at line 13):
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

[VERIFIED: upload.ts lines 7–14 show exact style to mirror]

---

## Aggregation SQL — Four Queries for the Scorecard Route

### Query 1: Top-5 SKU Holdings (SCORE-01, D-10)

Per `(store, sku)` holding, ranked by `cost_ex * soh` descending, top 5. Shows source store.

```sql
SELECT
  s.name AS store_name,
  d.sku,
  d.description,
  SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) AS value
FROM dead_stock d
JOIN stores s ON s.id = d.store_id
WHERE d.org_id = ${orgId}
GROUP BY d.store_id, s.name, d.sku, d.description
ORDER BY value DESC NULLS LAST
LIMIT 5
```

Note: `NULLS LAST` handles stores where ALL rows have null `cost_ex` (value would be NULL from the FILTER aggregate). Those holdings correctly sink to the bottom.

### Query 2: Top-5 Departments (SCORE-02, D-11, D-14)

Org-wide group by department, null/blank → `"(No department)"` bucket.

```sql
SELECT
  COALESCE(NULLIF(TRIM(d.department), ''), '(No department)') AS dept,
  SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) AS value
FROM dead_stock d
WHERE d.org_id = ${orgId}
GROUP BY dept
ORDER BY value DESC NULLS LAST
LIMIT 5
```

### Query 3: Monthly Trend (SCORE-03, D-05)

One point per calendar month = sum across stores of each store's LATEST snapshot in that month. Uses `DISTINCT ON` to get the latest snapshot per store per month, then sums.

```sql
WITH latest_per_store_month AS (
  SELECT DISTINCT ON (store_id, date_trunc('month', snapshot_date))
    store_id,
    date_trunc('month', snapshot_date) AS month,
    total_value
  FROM dead_stock_snapshots
  WHERE org_id = ${orgId}
  ORDER BY store_id, date_trunc('month', snapshot_date), snapshot_date DESC
)
SELECT
  month,
  SUM(total_value) AS total_value
FROM latest_per_store_month
GROUP BY month
ORDER BY month ASC
```

Result: `[{ month: '2026-01-01T00:00:00Z', total_value: 12345.67 }, ...]`

Frontend formats month label as `"Jan 2026"` etc. using `new Date(row.month).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })`.

**Empty state:** If fewer than 2 rows returned, show "Trend builds as you upload over time" (D-06).

### Query 4: Rolling-30 MoM (SCORE-04, D-12, D-15)

Average-of-snapshots method: for each store, average its snapshots in the window, then sum across stores.

```sql
WITH current_window AS (
  SELECT store_id, AVG(total_value) AS avg_value
  FROM dead_stock_snapshots
  WHERE org_id = ${orgId}
    AND snapshot_date >= NOW() - INTERVAL '30 days'
  GROUP BY store_id
),
prior_window AS (
  SELECT store_id, AVG(total_value) AS avg_value
  FROM dead_stock_snapshots
  WHERE org_id = ${orgId}
    AND snapshot_date >= NOW() - INTERVAL '60 days'
    AND snapshot_date < NOW() - INTERVAL '30 days'
  GROUP BY store_id
)
SELECT
  COALESCE(SUM(c.avg_value), 0)         AS current_total,
  COALESCE(SUM(p.avg_value), 0)         AS prior_total,
  (COUNT(p.store_id) > 0)               AS has_prior_data
FROM current_window c
FULL OUTER JOIN prior_window p USING (store_id)
```

`has_prior_data = false` → D-16 collecting state (no arrow, show "No prior period" message).

**MoM direction logic (backend or frontend):**
- `delta = current_total - prior_total`
- `pct_change = (delta / prior_total) * 100`
- Arrow direction: `delta < 0` → ▼ green (good); `delta > 0` → ▲ red (bad) — inverted per D-12.

### Query 5: hasCostData (org-wide, D-13)

Reuse exact idiom from `dead-stock-summary.ts`:

```sql
SELECT (COUNT(d.cost_ex) FILTER (WHERE d.cost_ex IS NOT NULL) > 0) AS has_cost_data
FROM dead_stock d
WHERE d.org_id = ${orgId}
```

---

## Scorecard Route Shape

**File:** `apps/worker/src/routes/scorecard.ts` (new)

Pattern mirrors `dead-stock-summary.ts` exactly: `import { Hono }`, `import { withOrgContext }`, same `Hono<{ Bindings: Env; Variables: Variables }>` generic, same `c.get('orgId')` / `c.env.DATABASE_URL` pattern.

Because all 5 queries are independent reads, they can be executed as 5 separate `withOrgContext` calls (no transaction needed). The NEON HTTP driver does not support parallel async calls within one connection, but sequential calls are fine.

**Registration in `index.ts`:**
```typescript
import scorecardRoute from './routes/scorecard';
// ... after summaryRoute:
app.route('/api', scorecardRoute);
```

[VERIFIED: index.ts line 35 shows `app.route('/api', summaryRoute)` as the template]

**Response shape (proposed):**
```typescript
{
  topSkus: Array<{ storeName: string; sku: string; description: string; value: number }>;
  topDepartments: Array<{ dept: string; value: number }>;
  monthlyTrend: Array<{ month: string; totalValue: number }>;
  mom: {
    currentTotal: number;
    priorTotal: number;
    hasPriorData: boolean;
  };
  hasCostData: boolean;
}
```

All numerics must be coerced with `Number(r.field)` and booleans with an explicit parser (`v === true || v === 'true'`, NOT `Boolean()`) before returning — NEON HTTP driver serializes aggregate results as strings in some cases [VERIFIED: dead-stock-summary.ts lines 50–54 uses Number() coercion; Boolean("false") === true so an explicit boolean parser is required].

---

## Frontend — Hook and Component Patterns

### useScorecard Hook

**File:** `apps/web/src/hooks/useScorecard.ts` (new)

Mirrors `useDeadStockSummary.ts` exactly:
- `import { useFetch } from './useFetch'`
- `useState`, `useEffect`, `useCallback`
- `fetchApi('/api/scorecard')` inside `refetch`
- Exposes `{ scorecard, loading, error, refetch }`
- `ScoreData` interface mirrors the JSON response shape above

[VERIFIED: useDeadStockSummary.ts — copy structure, change endpoint and types]

### useFetch Pattern

`useFetch` from `apps/web/src/hooks/useFetch.ts` uses a ref to stabilise the Clerk `getToken` callback, preventing infinite render loops. Do not duplicate this pattern — just call `useFetch()` as in all other hooks. [VERIFIED: useFetch.ts]

### Dashboard.tsx Insertion

**File:** `apps/web/src/pages/Dashboard.tsx`

Current structure:
- Lines 1–12: imports + component start
- Line 13: `<div className="max-w-xl">` — the outer container to widen
- Lines 43–79: populated state branch (the insertion target)
- Line 79: end of populated branch (`</>`)

**Insertion point:** After line 78 (the `</div>` closing the CTA flex row), before line 79 (`</>`).

**Container widening approach (Claude's discretion):** Split the outer `div` so the CTA section stays in a narrow column while the scorecard gets more width. Recommended pattern:
```tsx
{/* Populated state */}
<>
  {/* Narrow CTA column — kept at original width */}
  <div className="max-w-xl mb-8">
    <h1 ...>Ready to run a match</h1>
    <p ...>{stores.length} stores...</p>
    <p ...>Select your months-cover...</p>
    <div className="flex items-center gap-3">
      {/* existing CTA buttons */}
    </div>
  </div>

  {/* Scorecard — wider container */}
  <div className="max-w-4xl">
    <DeadStockScorecard ... />
  </div>
</>
```

This keeps the outer `<AppShell>` unchanged and avoids touching the empty state.

### recharts AreaChart Pattern (D-09 full-width chart)

recharts `^3.8.1` is installed [VERIFIED: apps/web/package.json]. The project already uses `BarChart` in `PostMatchChart.tsx` and `PieChart` in `DeadStockChart.tsx`. The `AreaChart`/`LineChart` API is consistent with these.

**Convention from existing charts:**
- `isAnimationActive={false}` on data elements [VERIFIED: DeadStockChart.tsx line 96, PostMatchChart.tsx lines 103, 107]
- `ResponsiveContainer width="100%" height={300}` [VERIFIED: both chart files]
- `XAxis` and `YAxis` ticks use `fill: 'var(--color-text-secondary)'` [VERIFIED: PostMatchChart.tsx line 88] — CSS vars work for SVG `fill` only on TEXT elements, not on `Area`/`Line` `stroke`/`fill` props. Use hex literals for those.
- Tooltip `contentStyle` uses CSS vars for background/border: `background: 'var(--color-surface)'`, `border: '1px solid var(--color-border-light)'` [VERIFIED: PostMatchChart.tsx lines 95-99]
- `CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)"` [VERIFIED: PostMatchChart.tsx line 85]

**Brand hex palette** [VERIFIED: DeadStockChart.tsx line 4]:
```typescript
// PharmIQ brand hex colours — must be hex literals (CSS variables do not work in SVG fill)
const CHART_COLOURS = ['#0F766E', '#D97706', '#14B8A6', '#B45309', '#0D5D5A'];
```

For the trend chart: use `#0F766E` (primary teal) for the area fill.

**AreaChart for monthly trend:**
```tsx
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';

// data: Array<{ month: string; totalValue: number }>
// month is ISO date string, format for display on axis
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
      contentStyle={{ background: 'var(--color-surface)', border: '1px solid var(--color-border-light)', borderRadius: '8px', fontSize: '13px' }}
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

[ASSUMED] The recharts 3.x `AreaChart` API is backwards-compatible with 2.x for this usage pattern. No breaking API change known from training data. Risk: LOW — component names and props are stable.

### Currency Formatting

Copy `formatAUD` from `CostReport.tsx` line 14–18:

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

[VERIFIED: CostReport.tsx lines 14-18]

### Design System Tokens in Use

[VERIFIED: Dashboard.tsx and CostReport.tsx for all tokens]

| Token | Use case |
|-------|----------|
| `var(--color-teal)` | Primary actions; CTA button background |
| `var(--color-teal-dark)` | CTA hover state |
| `var(--color-text-primary)` | Headings, numbers |
| `var(--color-text-secondary)` | Labels, supporting text |
| `var(--color-text-muted)` | Placeholders, collecting-state messages |
| `var(--color-surface)` | Card backgrounds |
| `var(--color-surface-gray)` | Metric card backgrounds (used in CostReport) |
| `var(--color-border-light)` | Card and tooltip borders |
| `#0F766E` | Hex for teal SVG fill (charts, positive numbers in CostReport) |
| `#D97706` | Hex for amber SVG fill |
| `#DC2626` | Hex for red SVG fill |
| `'Space Grotesk'` | Headline font (h1, large numbers) |
| `'Inter'` | Body / label font |

---

## Common Pitfalls

### Pitfall 1: Snapshot ordering — capturing the wrong position or recording false history
**What goes wrong (A):** If the snapshot totals were read from a DB query rather than the in-memory `rows`, a snapshot written after `DELETE FROM dead_stock` would capture the deleted (outgoing) position — meaningless history. **What goes wrong (B):** If the snapshot INSERT is issued BEFORE the DELETE and the subsequent `DELETE`/`INSERT INTO dead_stock` then fails, the upload 500s but the snapshot row persists — recording false trend/MoM history for a failed upload (REVIEWS.md HIGH finding).
**Why it happens:** Either reading totals from the DB instead of memory, or ordering the snapshot first "to be safe."
**How to avoid:** Compute `total_value`/`total_units` from the in-memory `rows` variable (always available pre-DELETE), and issue the `INSERT INTO dead_stock_snapshots` LAST — after the `DELETE` and `INSERT INTO dead_stock` succeed (D-02's "immediately after the new insert" option, taken by Plan 19-02). The captured totals are the incoming upload's position; ordering last means a failed upload records no snapshot.
**Warning signs:** Snapshot `total_value` equals the prior upload's value (reading deleted rows), OR a snapshot exists for an upload that returned 500 (before-DELETE write).

### Pitfall 2: RLS policy missing on `dead_stock_snapshots` → silent empty results
**What goes wrong:** If the `dead_stock_snapshots` table has `ENABLE ROW LEVEL SECURITY` but no `org_isolation` policy, `withOrgContext` queries return zero rows for `pharmiq_app` role (RLS blocks all access when no policy grants it).
**Why it happens:** Forgetting to add the policy after adding the ENABLE/FORCE lines.
**How to avoid:** Add `CREATE POLICY org_isolation ON dead_stock_snapshots ...` immediately after the ENABLE/FORCE lines in `schema.sql`. Run all four DDL statements in one migration.
**Warning signs:** Scorecard renders empty state despite uploads existing.

### Pitfall 3: NEON driver serialises DOUBLE PRECISION as string
**What goes wrong:** `total_value` returned as `"12345.67"` (string) rather than `12345.67` (number); arithmetic in frontend produces NaN.
**Why it happens:** NEON HTTP driver serialises numeric types as strings in some aggregate contexts. Documented in existing code.
**How to avoid:** Wrap all numeric fields from NEON queries with `Number(r.field)` before including in response JSON. [VERIFIED: dead-stock-summary.ts lines 50–54 — project already does this]
**Warning signs:** Chart renders at zero; MoM shows NaN%.

### Pitfall 4: `withOrgContext` synchronous callback constraint
**What goes wrong:** Putting `await` inside the `withOrgContext` callback causes a TypeScript type error or runtime failure.
**Why it happens:** NEON HTTP transaction API requires the callback to return an array of `NeonQueryInTransaction` items synchronously. [VERIFIED: client.ts comment lines 14-16]
**How to avoid:** Each `withOrgContext` call contains a single `tx\`...\`` expression in the callback. For the scorecard's 5 queries, use 5 separate `await withOrgContext(...)` calls sequentially.
**Warning signs:** TypeScript error on `fn` callback type; or transaction completes but results are wrong.

### Pitfall 5: `DISTINCT ON` ordering requirement
**What goes wrong:** `DISTINCT ON (store_id, month) ORDER BY store_id, month` without appending `snapshot_date DESC` returns an arbitrary row from the group, not the latest.
**Why it happens:** Postgres `DISTINCT ON` keeps the FIRST row in the ordering; to get the latest, `snapshot_date DESC` must be the next sort key after the DISTINCT keys.
**How to avoid:** Always write `ORDER BY store_id, date_trunc('month', snapshot_date), snapshot_date DESC` when using `DISTINCT ON (store_id, date_trunc('month', snapshot_date))`.
**Warning signs:** Trend chart shows values that don't match what `dead-stock-summary` reports for the same period.

### Pitfall 6: CSS vars don't work in SVG `stroke`/`fill` (chart lines/areas)
**What goes wrong:** `<Area stroke="var(--color-teal)" />` renders grey or invisible in most browsers because SVG `stroke`/`fill` attributes don't inherit CSS custom properties from `<style>` in this context.
**Why it happens:** SVG presentation attributes resolve in a different cascade than CSS properties.
**How to avoid:** Use hex literals (`"#0F766E"`) for chart stroke/fill. CSS vars ARE safe for SVG `fill` on `<text>` elements (XAxis/YAxis ticks use them already in PostMatchChart). [VERIFIED: DeadStockChart.tsx line 3 comment; CHART_COLOURS array uses hex]
**Warning signs:** Chart area/line is grey or missing colour.

---

## Code Examples

### Route registration pattern (index.ts)

```typescript
// Source: apps/worker/src/index.ts line 35
app.route('/api', summaryRoute);
// New line to add below:
app.route('/api', scorecardRoute);
```

### withOrgContext call pattern (two queries in sequence)

```typescript
// Source: apps/worker/src/routes/dead-stock-summary.ts lines 23-43
const topSkus = await withOrgContext<Array<{ store_name: string; sku: string; description: string; value: number }>>(
  dbUrl,
  orgId,
  (tx) => tx`
    SELECT s.name AS store_name, d.sku, d.description,
           SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) AS value
    FROM dead_stock d
    JOIN stores s ON s.id = d.store_id
    WHERE d.org_id = ${orgId}
    GROUP BY d.store_id, s.name, d.sku, d.description
    ORDER BY value DESC NULLS LAST
    LIMIT 5
  `,
);
```

### Defensive coercion pattern

```typescript
// Source: apps/worker/src/routes/dead-stock-summary.ts lines 50-54
return c.json({
  topSkus: topSkus.map(r => ({
    storeName: r.store_name,
    sku: r.sku,
    description: r.description ?? '',
    value: Number(r.value),   // NEON may return numeric as string
  })),
  // ...
});
```

### Hook skeleton (mirrors useDeadStockSummary.ts)

```typescript
// Source: apps/web/src/hooks/useDeadStockSummary.ts — copy and adapt
export function useScorecard() {
  const fetchApi = useFetch();
  const [scorecard, setScorecard] = useState<ScoreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/api/scorecard');
      if (!res.ok) throw new Error('Failed to load scorecard');
      setScorecard((await res.json()) as ScoreData);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, [fetchApi]);

  useEffect(() => { refetch(); }, [refetch]);
  return { scorecard, loading, error, refetch };
}
```

---

## State of the Art

| Old Approach | Current Approach | Notes |
|--------------|------------------|-------|
| REQUIREMENTS.md SCORE-03 assumed `uploaded_at` from existing `dead_stock` for trend | New `dead_stock_snapshots` table (D-01) | Historical requirement superseded; delete-and-replace makes `uploaded_at` useless |
| REQUIREMENTS.md SCORE-04 referenced "previous calendar month" | Rolling 30-day vs prior-30-day (D-12) | User confirmed change; D-17 requires updating docs |
| Phase 16 ROADMAP shows "In progress" | Phase 16 is fully delivered in code + migration applied 2026-05-13 | Documentation drift; schema.sql and parser.ts confirm delivery |

---

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | recharts 3.x `AreaChart` API is backwards-compatible with 2.x for `Area`, `XAxis`, `YAxis`, `Tooltip`, `ResponsiveContainer` | Code Examples / recharts pattern | LOW — if breaking change, planner must check recharts 3 changelog; components already used in project with 3.x |

All other claims in this research were verified against live codebase files.

---

## Open Questions

1. **Phase 16 ROADMAP checkbox discrepancy**
   - What we know: Code and migration are fully delivered (verified in schema.sql, parser.ts, upload.ts, STATE.md).
   - What's unclear: The ROADMAP.md Phase 16 checkbox remains unchecked (`- [ ]`).
   - Recommendation: D-17's task scope should include marking Phase 16 complete in ROADMAP.md as a housekeeping step, or note it as a separate quick task.

2. **Snapshot INSERT failure handling**
   - What we know: The existing upload.ts catch-all at line 215 returns a 500 on any DB error.
   - What's unclear: If the snapshot INSERT fails (e.g. schema not yet migrated), should the upload still succeed (snapshot failure is silent) or should it propagate?
   - Recommendation: Let the outer try/catch handle it — a snapshot failure returns 500 along with the upload failure. Because the snapshot is the LAST DB call (after the dead_stock INSERT), a snapshot failure means the dead_stock rows are already committed; the migration comment makes pre-deploy migration a prerequisite, so this should not occur in a correctly-migrated environment. No special partial-failure handling needed.

---

## Environment Availability

Step 2.6: SKIPPED — Phase 19 is a code/config-only change against an existing NEON + Cloudflare Workers + Vite environment that is already confirmed operational (Phase 18 UAT 10/10 completed 2026-06-01).

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest (Workers pool via `@cloudflare/vitest-pool-workers`) |
| Config file | `apps/worker/vitest.config.ts` (inferred from existing test structure) |
| Quick run command | `cd apps/worker && npx vitest run` |
| Full suite command | `cd apps/worker && npx vitest run` |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| SCORE-01 | Top-5 SKU query returns correct rows | unit (route mock) | `npx vitest run --reporter=verbose` | ❌ Wave 0: `apps/worker/src/__tests__/scorecard.test.ts` |
| SCORE-02 | Top-5 departments merges org-wide; null dept → "(No department)" | unit (route mock) | same | ❌ Wave 0 |
| SCORE-03 | Monthly trend query returns one point per month per latest snapshot | unit (route mock) | same | ❌ Wave 0 |
| SCORE-04 | Rolling-30 MoM returns correct current/prior/hasPriorData | unit (route mock) | same | ❌ Wave 0 |
| SCORE-04 | Snapshot write occurs AFTER the dead_stock INSERT, computes correct totals; failed upload writes no snapshot | unit (upload mock) | `npx vitest run src/__tests__/upload.test.ts` | ✅ (file exists; new test cases needed) |

### Sampling Rate

- **Per task commit:** `cd apps/worker && npx vitest run`
- **Per wave merge:** `cd apps/worker && npx vitest run`
- **Phase gate:** Full suite green before `/gsd-verify-work`

### Wave 0 Gaps

- [ ] `apps/worker/src/__tests__/scorecard.test.ts` — covers SCORE-01..04 route behaviour via `withOrgContext` mock (follow `dead-stock-summary.test.ts` pattern exactly)
- [ ] New test cases in `apps/worker/src/__tests__/upload.test.ts` — snapshot write tests: correct `total_value`/`total_units` computed, snapshot inserted AFTER the dead_stock INSERT (not before DELETE), a failed dead_stock insert produces NO snapshot row, snapshot skipped on ROU-only upload

---

## Security Domain

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V4 Access Control | yes | `withOrgContext` RLS policy on `dead_stock_snapshots`; same `org_isolation` pattern as all other tables |
| V5 Input Validation | partial | Snapshot values computed from already-validated `rows`; no new user input surface |
| V2 Authentication | no | Route is behind existing `clerkAuth + requireOrg` middleware; no change needed |

**Threat patterns specific to this phase:**

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Cross-org snapshot leakage | Information Disclosure | RLS `org_isolation` policy on `dead_stock_snapshots` — must be applied before any data is written |
| Snapshot forgery via `org_id` injection | Elevation of Privilege | `withOrgContext` sets `org_id` from JWT claim, never from request body — same as all existing routes |
| False history on failed upload | Tampering (data integrity) | Snapshot INSERT issued LAST (after the dead_stock INSERT); a failed upload 500s before the snapshot, so no orphan/false-history row is recorded |

---

## Sources

### Primary (HIGH confidence)
- `apps/worker/src/db/schema.sql` — RLS pattern, table DDL, index conventions, GRANT pattern (verified directly)
- `apps/worker/src/routes/upload.ts` — Dead-stock branch structure, exact line positions, `rows` shape, `withOrgContext` call pattern (verified directly)
- `apps/worker/src/routes/dead-stock-summary.ts` — Full route analog: Hono shape, `FILTER (WHERE ...)` idiom, `hasCostData`, defensive coercions (verified directly)
- `apps/worker/src/db/client.ts` — `withOrgContext` constraint (synchronous callback) (verified directly)
- `apps/worker/src/index.ts` — Route registration pattern (verified directly)
- `apps/worker/src/lib/parser.ts` — `DeadStockRow` shape, `department` field, `costEx` NaN semantics (verified directly)
- `apps/web/src/pages/Dashboard.tsx` — Populated/empty branch structure, `max-w-xl` container (verified directly)
- `apps/web/src/components/DeadStockChart.tsx` — recharts conventions: hex colours, `isAnimationActive={false}`, `ResponsiveContainer` (verified directly)
- `apps/web/src/components/PostMatchChart.tsx` — recharts `BarChart` conventions: XAxis/YAxis tick fill CSS vars, Tooltip contentStyle, CartesianGrid (verified directly)
- `apps/web/src/components/CostReport.tsx` — `formatAUD` implementation, card design tokens (verified directly)
- `apps/web/src/hooks/useDeadStockSummary.ts` — Hook pattern to mirror (verified directly)
- `apps/web/src/hooks/useFetch.ts` — Auth fetch wrapper (verified directly)
- `apps/web/package.json` — recharts `^3.8.1` confirmed (verified directly)
- `.planning/STATE.md` — Phase 16 migration applied date, accumulated decisions (verified directly)

### Secondary (MEDIUM confidence)
- recharts 3.x `AreaChart`/`LineChart` API — assumed backwards-compatible based on existing project usage of recharts 3.x; not verified against official changelog

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all packages verified in package.json
- Architecture: HIGH — all integration points verified against live source files
- SQL queries: HIGH (Queries 1-2) / MEDIUM (Queries 3-4) — DISTINCT ON + window patterns are standard Postgres but not verified against NEON-specific behaviour
- Pitfalls: HIGH — each pitfall is grounded in verified existing code patterns

**Research date:** 2026-06-01
**Valid until:** 2026-07-01 (stable stack)
</content>
</invoke>
