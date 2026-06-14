// FILE: apps/worker/src/routes/upload.ts
// This file defines the upload API routes for the PharmIQ Stock Transfer Worker.
// POST /upload — accepts multipart form data (storeName, storeNumber, rouFile, dsFile),
//               validates file size, parses via parser module, and bulk-inserts into NEON.
// GET /stores — returns the per-org store list with per-file upload timestamps.
//
// MIGRATION REQUIRED: ALTER TABLE stores ADD COLUMN store_number TEXT;
// Run once against NEON before deploying this route.
//
// MIGRATION REQUIRED (Phase 7): ALTER TABLE rou_data ADD COLUMN IF NOT EXISTS is_ranged BOOLEAN NOT NULL DEFAULT false;
// Run via NEON SQL editor as neondb_owner before deploying. Do NOT use DATABASE_URL (pharmiq_app has no DDL rights).
//
// MIGRATION REQUIRED (Phase 16): ALTER TABLE dead_stock ADD COLUMN IF NOT EXISTS department TEXT;
// Run via NEON SQL editor as neondb_owner before deploying. Do NOT use DATABASE_URL (pharmiq_app has no DDL rights).
//
// MIGRATION REQUIRED (Phase 19): Run via NEON SQL editor as neondb_owner before deploying.
// Do NOT use DATABASE_URL (pharmiq_app has no DDL rights). Safe to re-run — every
// statement is idempotent (IF NOT EXISTS / DO $$ guard on the policy).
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
// DO $$ BEGIN
//   IF NOT EXISTS (
//     SELECT FROM pg_policies WHERE policyname = 'org_isolation' AND tablename = 'dead_stock_snapshots'
//   ) THEN
//     CREATE POLICY org_isolation ON dead_stock_snapshots
//       FOR ALL USING (org_id = (current_setting('request.jwt.claims', true)::json->>'org_id'));
//   END IF;
// END $$;
// GRANT SELECT, INSERT, UPDATE, DELETE ON dead_stock_snapshots TO pharmiq_app;
//
// MIGRATION REQUIRED (Phase 19 — reporting_period): Run via NEON SQL editor as neondb_owner.
// Do NOT use DATABASE_URL (pharmiq_app has no DDL rights). Safe to re-run; runs in one transaction
// with a SHARE ROW EXCLUSIVE lock and archives deduped rows. Full SQL lives in
// apps/worker/src/db/migrations/003-snapshot-reporting-period.sql.
// DEPLOY ORDERING (F3): deploy THIS worker (the upsert in this file, plan 19-07) BEFORE running migration 003,
//   so the old plain-INSERT worker never hits the UNIQUE constraint after dead_stock was already replaced.
// Summary:
//   ALTER TABLE dead_stock_snapshots ADD COLUMN IF NOT EXISTS reporting_period DATE;  -- backfill from snapshot_date
//   ALTER TABLE dead_stock_snapshots ALTER COLUMN reporting_period SET DEFAULT date_trunc('month', now())::date;
//   ALTER TABLE dead_stock_snapshots ALTER COLUMN reporting_period SET NOT NULL;
//   ALTER TABLE dead_stock_snapshots ADD CONSTRAINT uq_dead_stock_snapshots_period
//     UNIQUE (org_id, store_id, reporting_period);  -- one snapshot per store per period (latest wins)

import { Hono } from 'hono';
import type { Env, Variables } from '../types';
import { withOrgContext } from '../db/client';
import { parseRouFile, parseDeadStockFile } from '../lib/parser';
import type { DataQualityWarning } from '../matcher';

const uploadRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

// Phase 19 gap closure — derive a first-of-month reporting period (YYYY-MM-01) from an optional user
// date, else from "now". Returns null for a malformed, calendar-invalid, or future date so the caller 400s.
// F7: exact-format parse — accept ONLY YYYY-MM-DD or YYYY-MM; reject anything Date would silently coerce.
// F12: UTC normalization — Date.UTC + getUTC* keeps "first-of-month" identical regardless of the Worker's
//      timezone, so a snapshot never lands in an adjacent month near local midnight.
function computeReportingPeriod(raw: string | null): string | null {
  let year: number;
  let month: number; // 1-12
  if (raw === null || raw === '') {
    const now = new Date();
    year = now.getUTCFullYear();
    month = now.getUTCMonth() + 1;
  } else {
    const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    const ym = /^(\d{4})-(\d{2})$/.exec(raw);
    if (!full && !ym) return null; // not the contracted format
    year = Number((full ?? ym)![1]);
    month = Number((full ?? ym)![2]);
    if (month < 1 || month > 12) return null;
    if (full) {
      const day = Number(full[3]);
      // Round-trip: a real calendar date must reconstruct the same Y-M-D (rejects 2026-02-31 etc.).
      const d = new Date(Date.UTC(year, month - 1, day));
      if (d.getUTCFullYear() !== year || d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) {
        return null;
      }
      // Future guard: reject any day strictly after today's UTC date.
      const now = new Date();
      const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      if (Date.UTC(year, month - 1, day) > todayUTC) return null;
    } else {
      // YYYY-MM: reject a month strictly after the current UTC month.
      const now = new Date();
      if (year > now.getUTCFullYear() || (year === now.getUTCFullYear() && month > now.getUTCMonth() + 1)) {
        return null;
      }
    }
  }
  const mm = String(month).padStart(2, '0');
  return `${year}-${mm}-01`;
}

// --- POST /upload ---

uploadRoute.post('/upload', async (c) => {
  try {
    const body = await c.req.parseBody();
    const orgId = c.get('orgId');
    const warnings: DataQualityWarning[] = [];
    const storeName = (body['storeName'] as string)?.trim();
    const storeNumber = (body['storeNumber'] as string)?.trim() || null;
    const reportingDateRaw = (body['reportingDate'] as string)?.trim() || null;
    const rouFile = body['rouFile'];
    const dsFile = body['dsFile'];

    // Validation
    if (!storeName) return c.json({ error: 'storeName is required' }, 400);
    if (!(rouFile instanceof File) && !(dsFile instanceof File)) {
      return c.json({ error: 'At least one file must be provided' }, 400);
    }

    // Size checks BEFORE arrayBuffer() — per D-13, Pitfall 3
    for (const [label, f] of [['rouFile', rouFile], ['dsFile', dsFile]] as const) {
      if (f instanceof File && f.size > MAX_BYTES) {
        const mb = (f.size / 1024 / 1024).toFixed(1);
        return c.json(
          {
            error: `File too large — maximum 5 MB. Your file is ${mb} MB.`,
            field: label,
          },
          413,
        );
      }
    }

    // Phase 19 gap closure (CR-03 fix) — validate and compute the reporting period BEFORE any DB write.
    // computeReportingPeriod(null) yields the current-period default; it returns null ONLY for a
    // user-supplied malformed/invalid/future date. Validating here (ahead of the org/store upserts and
    // ROU writes) guarantees a bad reportingDate can never leave an orphan store/org or ROU rows behind.
    const reportingPeriod = computeReportingPeriod(reportingDateRaw);
    if (reportingPeriod === null) {
      return c.json(
        { error: 'Reporting date is invalid or in the future. Use YYYY-MM or YYYY-MM-DD in the current month or earlier.', field: 'reportingDate' },
        400,
      );
    }

    // Ensure org row exists (FK: stores → orgs)
    const dbUrl = c.env.DATABASE_URL;
    await withOrgContext<void>(
      dbUrl,
      orgId,
      (tx) => tx`INSERT INTO orgs (org_id) VALUES (${orgId}) ON CONFLICT DO NOTHING`,
    );

    // Upsert store — get-or-create (per D-01)
    const existing = await withOrgContext<{ id: string }[]>(
      dbUrl,
      orgId,
      (tx) => tx`SELECT id FROM stores WHERE org_id = ${orgId} AND name = ${storeName}`,
    );

    let storeId: string;
    if (existing.length > 0) {
      storeId = existing[0].id;
      // Update store_number if provided
      if (storeNumber !== null) {
        await withOrgContext<void>(
          dbUrl,
          orgId,
          (tx) => tx`UPDATE stores SET store_number = ${storeNumber} WHERE id = ${storeId}`,
        );
      }
    } else {
      const created = await withOrgContext<{ id: string }[]>(
        dbUrl,
        orgId,
        (tx) =>
          tx`INSERT INTO stores (org_id, name, store_number, created_at)
             VALUES (${orgId}, ${storeName}, ${storeNumber}, NOW()) RETURNING id`,
      );
      storeId = created[0].id;
    }

    let rouRowCount: number | undefined;
    let dsRowCount: number | undefined;

    // Process ROU file if provided
    if (rouFile instanceof File) {
      let rows;
      try {
        const buf = await rouFile.arrayBuffer();
        rows = parseRouFile(buf, rouFile.name);
      } catch (_err) {
        return c.json(
          {
            error: 'ROU Report could not be read. Expected columns: Item Code/SKU, Item Description, Stock on Hand/SOH, Rate of Usage/ROU (Ranged optional). Check the file is a valid FRED Office export.',
            field: 'rouFile',
          },
          400,
        );
      }

      rouRowCount = rows.length;

      // DELETE existing ROU data for this store (per RESEARCH Pattern 6)
      await withOrgContext<void>(
        dbUrl,
        orgId,
        (tx) => tx`DELETE FROM rou_data WHERE org_id = ${orgId} AND store_id = ${storeId}`,
      );

      // Bulk INSERT via UNNEST — per RESEARCH Pattern 5
      if (rows.length > 0) {
        const skus = rows.map((r) => r.sku);
        const descriptions = rows.map((r) => r.description);
        const rous = rows.map((r) => r.rou);
        const sohs = rows.map((r) => r.soh);
        const ranged = rows.map((r) => r.isRanged);

        await withOrgContext<void>(
          dbUrl,
          orgId,
          (tx) => tx`
            INSERT INTO rou_data (org_id, store_id, sku, description, rou, soh, is_ranged, uploaded_at)
            SELECT ${orgId}, ${storeId}::uuid,
                   unnest(${skus}::text[]),
                   unnest(${descriptions}::text[]),
                   unnest(${rous}::float8[]),
                   unnest(${sohs}::float8[]),
                   unnest(${ranged}::boolean[]),
                   NOW()
          `,
        );
      }
    }

    // Process dead-stock file if provided
    if (dsFile instanceof File) {
      let rows;
      try {
        const buf = await dsFile.arrayBuffer();
        rows = parseDeadStockFile(buf, dsFile.name);
      } catch (_err) {
        return c.json(
          {
            error: 'Dead-Stock Report could not be read. Expected columns: Item Code/SKU, Item Description, Stock on Hand/SOH (Ranged optional). Check the file is a valid FRED Office export.',
            field: 'dsFile',
          },
          400,
        );
      }

      dsRowCount = rows.length;

      // D-09: negative cost_ex is a data entry error — emit warning, store NULL
      for (const row of rows) {
        if (!Number.isNaN(row.costEx) && row.costEx < 0) {
          warnings.push({
            sku: row.sku,
            field: "cost",
            reason: "cost_ex is negative — likely a data entry error in FRED; stored as null",
          });
        }
      }

      // Phase 19 — D-02: compute snapshot totals from the INCOMING rows.
      // (reportingPeriod was validated/computed before any DB write — see CR-03 fix above.)
      // Mirror the null logic from the cost coercion below: costEx valid when not NaN and >= 0.
      let snapshotValue = 0;
      let snapshotUnits = 0;
      for (const row of rows) {
        const validCost = !Number.isNaN(row.costEx) && row.costEx >= 0;
        const validSoh = !Number.isNaN(row.soh);
        if (validCost && validSoh) snapshotValue += row.costEx * row.soh;
        if (validSoh) snapshotUnits += row.soh;
      }

      await withOrgContext<void>(
        dbUrl,
        orgId,
        (tx) => tx`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}`,
      );

      if (rows.length > 0) {
        const skus = rows.map((r) => r.sku);
        const descriptions = rows.map((r) => r.description);
        const sohs = rows.map((r) => r.soh);
        const ranged = rows.map((r) => r.isRanged);
        const costs: (number | null)[] = rows.map((r) => {
          // D-08: zero is valid (preserved). D-09: negative → NULL (warning emitted above). NaN → NULL.
          if (Number.isNaN(r.costEx)) return null;
          if (r.costEx < 0) return null;
          return r.costEx;
        });
        const departments = rows.map((r) => r.department);

        await withOrgContext<void>(
          dbUrl,
          orgId,
          (tx) => tx`
            INSERT INTO dead_stock (org_id, store_id, sku, description, soh, is_ranged, cost_ex, department, uploaded_at)
            SELECT ${orgId}, ${storeId}::uuid,
                   unnest(${skus}::text[]),
                   unnest(${descriptions}::text[]),
                   unnest(${sohs}::float8[]),
                   unnest(${ranged}::boolean[]),
                   unnest(${costs}::float8[]),
                   unnest(${departments}::text[]),
                   NOW()
          `,
        );
      }

      // Phase 19 gap closure — one snapshot per (org, store, reporting_period); latest upload wins.
      // reporting_period comes from the optional reportingDate (first-of-month) or NOW(). Re-uploading
      // the same store+period REPLACES the prior snapshot (mirrors dead_stock's delete-and-replace).
      //
      // ATOMICITY NOTE (F4): withOrgContext runs ONE query per transaction (see db/client.ts), so the
      // dead_stock DELETE/INSERT above and this snapshot upsert are SEPARATE transactions — they are NOT
      // atomic. We deliberately issue the snapshot upsert LAST: if it fails, the request 500s after
      // dead_stock was already replaced, leaving this period's snapshot history stale (not falsely written).
      // Ordering snapshot-last preserves the existing invariant that a FAILED upload records no NEW false
      // history; the residual risk is a stale (not phantom) snapshot for the just-uploaded period, which a
      // re-upload (upsert) immediately self-heals. A single atomic write would require extending the
      // withOrgContext helper to accept multiple statements — out of scope for this gap closure.
      await withOrgContext<void>(
        dbUrl,
        orgId,
        (tx) => tx`
          INSERT INTO dead_stock_snapshots (org_id, store_id, snapshot_date, reporting_period, total_value, total_units)
          VALUES (${orgId}, ${storeId}::uuid, NOW(), ${reportingPeriod}::date, ${snapshotValue}, ${snapshotUnits})
          ON CONFLICT (org_id, store_id, reporting_period) DO UPDATE
            SET total_value = EXCLUDED.total_value,
                total_units = EXCLUDED.total_units,
                snapshot_date = EXCLUDED.snapshot_date
        `,
      );
    }

    return c.json({ ok: true, storeId, storeName, rouRows: rouRowCount, dsRows: dsRowCount, warnings });
  } catch (err) {
    console.error('[upload] handler error:', err);
    return c.json({ error: 'Upload failed — database error. Please try again.' }, 500);
  }
});

// --- GET /stores ---

uploadRoute.get('/stores', async (c) => {
  try {
    const orgId = c.get('orgId');
    const dbUrl = c.env.DATABASE_URL;

    const stores = await withOrgContext<
      Array<{
        id: string;
        name: string;
        store_number: string | null;
        created_at: string;
        rou_uploaded_at: string | null;
        ds_uploaded_at: string | null;
      }>
    >(
      dbUrl,
      orgId,
      (tx) => tx`
        SELECT s.id, s.name, s.store_number,
               s.created_at,
               MAX(r.uploaded_at) AS rou_uploaded_at,
               MAX(d.uploaded_at) AS ds_uploaded_at
        FROM stores s
        LEFT JOIN rou_data r ON r.store_id = s.id
        LEFT JOIN dead_stock d ON d.store_id = s.id
        WHERE s.org_id = ${orgId}
        GROUP BY s.id, s.name, s.store_number, s.created_at
        ORDER BY s.name ASC
      `,
    );

    // camelCase JSON keys per project conventions
    return c.json({
      stores: stores.map((s) => ({
        id: s.id,
        name: s.name,
        storeNumber: s.store_number,
        createdAt: s.created_at,
        rouUploadedAt: s.rou_uploaded_at,
        dsUploadedAt: s.ds_uploaded_at,
      })),
    });
  } catch (err) {
    console.error('[stores] handler error:', err);
    return c.json({ error: 'Failed to load stores. Please try again.' }, 500);
  }
});

// --- GET /snapshot-exists?storeId=&reportingDate= ---
// Phase 19 gap closure — lets the upload UI warn that uploading will REPLACE an existing
// store+period snapshot (last-write-wins). reportingDate optional; defaults to current period.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
uploadRoute.get('/snapshot-exists', async (c) => {
  try {
    const orgId = c.get('orgId');
    const dbUrl = c.env.DATABASE_URL;
    const storeId = c.req.query('storeId');
    if (!storeId) return c.json({ error: 'storeId is required' }, 400);
    // F8: validate storeId as a UUID BEFORE the query so a malformed id 400s instead of causing a DB 500.
    if (!UUID_RE.test(storeId)) return c.json({ error: 'storeId must be a valid UUID', field: 'storeId' }, 400);
    const reportingPeriod = computeReportingPeriod(c.req.query('reportingDate') ?? null);
    if (reportingPeriod === null) {
      return c.json({ error: 'reportingDate is invalid or in the future', field: 'reportingDate' }, 400);
    }
    // F13: the NEON HTTP driver may serialize the SQL boolean as the string "true"/"false";
    // type the row as boolean | string so the runtime === 'true' comparison type-checks.
    const rows = await withOrgContext<Array<{ exists: boolean | string }>>(
      dbUrl,
      orgId,
      (tx) => tx`
        SELECT EXISTS (
          SELECT 1 FROM dead_stock_snapshots
          WHERE org_id = ${orgId} AND store_id = ${storeId}::uuid AND reporting_period = ${reportingPeriod}::date
        ) AS exists
      `,
    );
    return c.json({ exists: rows[0]?.exists === true || rows[0]?.exists === 'true' });
  } catch (err) {
    console.error('[snapshot-exists] handler error:', err);
    return c.json({ error: 'Failed to check snapshot. Please try again.' }, 500);
  }
});

export default uploadRoute;
