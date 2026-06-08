// FILE: apps/worker/src/routes/scorecard.ts
// GET /scorecard — returns all four scorecard datasets in one response.
// SCORE-01 top-5 SKU holdings, SCORE-02 top-5 departments, SCORE-03 monthly trend,
// SCORE-04 rolling-30 MoM, plus a hasCostData flag (D-13).
// All aggregation runs in the Worker per the Architectural Responsibility Map.
// 5 sequential withOrgContext queries (NEON HTTP driver does not support parallel async on one connection).

import { Hono } from 'hono';
import type { Env, Variables } from '../types';
import { withOrgContext } from '../db/client';

const scorecardRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

// Explicit boolean parser — the NEON HTTP driver may serialize SQL booleans as the
// strings "true"/"false". The built-in coercion of the string "false" is truthy, which would
// corrupt SCORE-04 (hasPriorData) and the missing-cost notice (hasCostData). Parse explicitly:
const toBool = (v: unknown) => v === true || v === 'true';

scorecardRoute.get('/scorecard', async (c) => {
  try {
    const orgId = c.get('orgId');
    const dbUrl = c.env.DATABASE_URL;

    // Query 1 — Top-5 SKU holdings (SCORE-01, D-10 per store-holding, D-12 value = cost_ex*soh,
    // D-13 null-cost holdings excluded). HAVING guard drops all-null-cost holdings even when
    // fewer than 5 valued rows exist. MAX(description) collapses inconsistent FRED descriptions.
    const q1 = await withOrgContext<Array<{
      store_name: string;
      sku: string;
      description: string | null;
      value: number;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        SELECT
          s.name AS store_name,
          d.sku,
          MAX(d.description) AS description,
          SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) AS value
        FROM dead_stock d
        JOIN stores s ON s.id = d.store_id
        WHERE d.org_id = ${orgId}
        GROUP BY d.store_id, s.name, d.sku
        HAVING SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) IS NOT NULL
        ORDER BY value DESC
        LIMIT 5
      `,
    );

    // Query 2 — Top-5 departments (SCORE-02, D-11 merged org-wide, D-14 blank/null dept bucket,
    // D-13 null-cost departments excluded via the HAVING guard).
    const q2 = await withOrgContext<Array<{
      dept: string;
      value: number;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        SELECT
          COALESCE(NULLIF(TRIM(d.department), ''), '(No department)') AS dept,
          SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) AS value
        FROM dead_stock d
        WHERE d.org_id = ${orgId}
        GROUP BY dept
        HAVING SUM(d.cost_ex * d.soh) FILTER (WHERE d.cost_ex IS NOT NULL AND d.soh IS NOT NULL) IS NOT NULL
        ORDER BY value DESC
        LIMIT 5
      `,
    );

    // Query 3 — Monthly trend (SCORE-03, D-05). Keeps the latest snapshot per store per
    // calendar month (Pitfall 5), then sums across stores per month.
    const q3 = await withOrgContext<Array<{
      month: string;
      total_value: number;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        WITH latest_per_store_month AS (
          SELECT DISTINCT ON (store_id, date_trunc('month', snapshot_date))
            store_id,
            date_trunc('month', snapshot_date) AS month,
            total_value
          FROM dead_stock_snapshots
          WHERE org_id = ${orgId}
          ORDER BY store_id, date_trunc('month', snapshot_date), snapshot_date DESC
        )
        SELECT month, SUM(total_value) AS total_value
        FROM latest_per_store_month
        GROUP BY month
        ORDER BY month ASC
      `,
    );

    // Query 4 — Rolling-30 MoM (SCORE-04, D-12 rolling 30 vs prior 30, D-15 average-of-snapshots per store then sum).
    const q4 = await withOrgContext<Array<{
      current_total: number;
      prior_total: number;
      has_prior_data: boolean;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        WITH current_window AS (
          SELECT store_id, AVG(total_value) AS avg_value
          FROM dead_stock_snapshots
          WHERE org_id = ${orgId} AND snapshot_date >= NOW() - INTERVAL '30 days'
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
          COALESCE(SUM(c.avg_value), 0) AS current_total,
          COALESCE(SUM(p.avg_value), 0) AS prior_total,
          (COUNT(p.store_id) > 0)       AS has_prior_data
        FROM current_window c
        FULL OUTER JOIN prior_window p USING (store_id)
      `,
    );

    // Query 5 — hasCostData (D-13, reuse dead-stock-summary idiom).
    const q5 = await withOrgContext<Array<{
      has_cost_data: boolean;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        SELECT (COUNT(d.cost_ex) FILTER (WHERE d.cost_ex IS NOT NULL) > 0) AS has_cost_data
        FROM dead_stock d
        WHERE d.org_id = ${orgId}
      `,
    );

    // Build the response. Number() on EVERY numeric, explicit toBool() on EVERY boolean (never the built-in coercion).
    // With the HAVING ... IS NOT NULL guards on Q1 & Q2, no returned value is SQL NULL, so unvalued
    // holdings/departments never appear as a fabricated $0 (D-13). month is an ISO string the frontend formats.
    return c.json({
      topSkus: q1.map((r) => ({ storeName: r.store_name, sku: r.sku, description: r.description ?? '', value: Number(r.value) })),
      topDepartments: q2.map((r) => ({ dept: r.dept, value: Number(r.value) })),
      // WR-03: normalize month to an ISO string here so the wire contract is
      // independent of whether the NEON HTTP driver returns a Date or a string.
      monthlyTrend: q3.map((r) => ({ month: new Date(r.month as string | Date).toISOString(), totalValue: Number(r.total_value) })),
      mom: {
        currentTotal: Number(q4[0]?.current_total ?? 0),
        priorTotal: Number(q4[0]?.prior_total ?? 0),
        hasPriorData: toBool(q4[0]?.has_prior_data),
      },
      hasCostData: toBool(q5[0]?.has_cost_data),
    });
  } catch (err) {
    console.error('[scorecard] handler error:', err);
    return c.json({ error: 'Failed to load scorecard. Please try again.' }, 500);
  }
});

export default scorecardRoute;
