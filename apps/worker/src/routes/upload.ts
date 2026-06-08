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

import { Hono } from 'hono';
import type { Env, Variables } from '../types';
import { withOrgContext, withOrgContextBatch } from '../db/client';
import { parseRouFile, parseDeadStockFile } from '../lib/parser';
import type { DataQualityWarning } from '../matcher';

const uploadRoute = new Hono<{ Bindings: Env; Variables: Variables }>();

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

// --- POST /upload ---

uploadRoute.post('/upload', async (c) => {
  try {
    const body = await c.req.parseBody();
    const orgId = c.get('orgId');
    const warnings: DataQualityWarning[] = [];
    const storeName = (body['storeName'] as string)?.trim();
    const storeNumber = (body['storeNumber'] as string)?.trim() || null;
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
      // WR-02: guard against an empty RETURNING result so created[0].id
      // never throws a bare TypeError swallowed by the outer catch.
      if (!created[0]?.id) {
        return c.json({ error: 'Upload failed — could not create store. Please try again.' }, 500);
      }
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

      // Bulk INSERT via UNNEST — per RESEARCH Pattern 5
      if (rows.length > 0) {
        const skus = rows.map((r) => r.sku);
        const descriptions = rows.map((r) => r.description);
        const rous = rows.map((r) => r.rou);
        // WR-01: coerce NaN soh → NULL (mirrors the dead-stock branch).
        const sohs: (number | null)[] = rows.map((r) => (Number.isNaN(r.soh) ? null : r.soh));
        const ranged = rows.map((r) => r.isRanged);

        // CR-02: DELETE + INSERT run in ONE transaction so a failed INSERT rolls
        // back the DELETE — a failed upload can never wipe a store's ROU data.
        await withOrgContextBatch(dbUrl, orgId, (tx) => [
          tx`DELETE FROM rou_data WHERE org_id = ${orgId} AND store_id = ${storeId}`,
          tx`
            INSERT INTO rou_data (org_id, store_id, sku, description, rou, soh, is_ranged, uploaded_at)
            SELECT ${orgId}, ${storeId}::uuid,
                   unnest(${skus}::text[]),
                   unnest(${descriptions}::text[]),
                   unnest(${rous}::float8[]),
                   unnest(${sohs}::float8[]),
                   unnest(${ranged}::boolean[]),
                   NOW()
          `,
        ]);
      } else {
        // Empty ROU file: clear existing ROU rows for this store (per RESEARCH Pattern 6).
        await withOrgContext<void>(
          dbUrl,
          orgId,
          (tx) => tx`DELETE FROM rou_data WHERE org_id = ${orgId} AND store_id = ${storeId}`,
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
      // Mirror the null logic from the cost coercion below: costEx valid when not NaN and >= 0.
      let snapshotValue = 0;
      let snapshotUnits = 0;
      for (const row of rows) {
        const validCost = !Number.isNaN(row.costEx) && row.costEx >= 0;
        const validSoh = !Number.isNaN(row.soh);
        if (validCost && validSoh) snapshotValue += row.costEx * row.soh;
        if (validSoh) snapshotUnits += row.soh;
      }

      if (rows.length > 0) {
        const skus = rows.map((r) => r.sku);
        const descriptions = rows.map((r) => r.description);
        // WR-01: coerce NaN soh → NULL (mirrors cost_ex) so the scorecard
        // SUM(cost_ex * soh) never turns an entire group's value into NaN.
        const sohs: (number | null)[] = rows.map((r) => (Number.isNaN(r.soh) ? null : r.soh));
        const ranged = rows.map((r) => r.isRanged);
        const costs: (number | null)[] = rows.map((r) => {
          // D-08: zero is valid (preserved). D-09: negative → NULL (warning emitted above). NaN → NULL.
          if (Number.isNaN(r.costEx)) return null;
          if (r.costEx < 0) return null;
          return r.costEx;
        });
        const departments = rows.map((r) => r.department);

        // CR-02: DELETE + INSERT + snapshot run in ONE transaction so a failed
        // INSERT rolls back the DELETE — a failed upload can never wipe a store's
        // dead stock. CR-01: the snapshot is only written when rows were inserted,
        // so an empty file never records a spurious $0 snapshot.
        await withOrgContextBatch(dbUrl, orgId, (tx) => [
          tx`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}`,
          tx`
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
          tx`
            INSERT INTO dead_stock_snapshots (org_id, store_id, snapshot_date, total_value, total_units)
            VALUES (${orgId}, ${storeId}::uuid, NOW(), ${snapshotValue}, ${snapshotUnits})
          `,
        ]);
      } else {
        // Empty dead-stock file: clear the store's dead stock but write NO snapshot
        // (CR-01) and run the DELETE atomically on its own.
        await withOrgContext<void>(
          dbUrl,
          orgId,
          (tx) => tx`DELETE FROM dead_stock WHERE org_id = ${orgId} AND store_id = ${storeId}`,
        );
      }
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

export default uploadRoute;
