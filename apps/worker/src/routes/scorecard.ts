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

    // Query 3 — Monthly trend (SCORE-03, D-05). Phase 19 gap closure: buckets by the canonical
    // reporting_period column (NOT upload time), so backfilled historical uploads land in their
    // reporting month. Keeps the latest snapshot per store per period, then sums across stores.
    const q3 = await withOrgContext<Array<{
      month: string;
      total_value: number;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        WITH latest_per_store_period AS (
          SELECT DISTINCT ON (store_id, reporting_period)
            store_id,
            reporting_period AS month,
            total_value
          FROM dead_stock_snapshots
          WHERE org_id = ${orgId}
          ORDER BY store_id, reporting_period, snapshot_date DESC
        )
        SELECT month, SUM(total_value) AS total_value
        FROM latest_per_store_period
        GROUP BY month
        ORDER BY month ASC
      `,
    );

    // Query 4 — MoM (SCORE-04, D-12). Phase 19 gap closure (F1): windows are defined by reporting_period,
    // NOT upload time. CURRENT = the latest reporting_period present; PRIOR = the reporting_period
    // immediately before it. Latest snapshot per store via reporting_period DESC, snapshot_date DESC
    // (snapshot_date only tie-breaks the SAME period = last-upload-wins). Supersedes the snapshot_date /
    // AVG-of-snapshots method so a backfilled prior month lands in the prior window and a late-uploaded
    // historical month can never supersede the current period.
    const q4 = await withOrgContext<Array<{
      current_total: number;
      prior_total: number;
      has_prior_data: boolean;
    }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        WITH periods AS (
          SELECT reporting_period,
                 ROW_NUMBER() OVER (ORDER BY reporting_period DESC) AS rn
          FROM (
            SELECT DISTINCT reporting_period
            FROM dead_stock_snapshots
            WHERE org_id = ${orgId}
          ) p
        ),
        cur_period AS (SELECT reporting_period FROM periods WHERE rn = 1),
        prior_period AS (SELECT reporting_period FROM periods WHERE rn = 2),
        current_window AS (
          SELECT DISTINCT ON (store_id) store_id, total_value
          FROM dead_stock_snapshots
          WHERE org_id = ${orgId} AND reporting_period = (SELECT reporting_period FROM cur_period)
          ORDER BY store_id, reporting_period DESC, snapshot_date DESC
        ),
        prior_window AS (
          SELECT DISTINCT ON (store_id) store_id, total_value
          FROM dead_stock_snapshots
          WHERE org_id = ${orgId} AND reporting_period = (SELECT reporting_period FROM prior_period)
          ORDER BY store_id, reporting_period DESC, snapshot_date DESC
        )
        SELECT
          COALESCE(SUM(c.total_value), 0)        AS current_total,
          COALESCE(SUM(p.total_value), 0)        AS prior_total,
          (EXISTS (SELECT 1 FROM prior_period))  AS has_prior_data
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
      monthlyTrend: q3.map((r) => ({ month: r.month, totalValue: Number(r.total_value) })),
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
