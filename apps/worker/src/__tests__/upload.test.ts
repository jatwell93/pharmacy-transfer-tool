import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";

// Mock @hono/clerk-auth — clerkMiddleware is a passthrough, getAuth returns
// a valid auth state with both userId and orgId to simulate authenticated requests.
vi.mock("@hono/clerk-auth", () => ({
  clerkMiddleware: (_opts?: unknown) => {
    return async (_c: unknown, next: () => Promise<void>) => {
      await next();
    };
  },
  getAuth: () => ({
    userId: "user_test",
    orgId: "org_test",
  }),
}));

// Mock withOrgContext + withOrgContextBatch so tests do not require a live NEON connection.
// CR-02: delete-and-replace now runs as a single atomic batch (withOrgContextBatch),
// so the dead-stock/ROU write paths call the batch helper instead of three separate
// withOrgContext calls.
vi.mock("../db/client", () => ({
  withOrgContext: vi.fn(),
  withOrgContextBatch: vi.fn(),
}));

import { withOrgContext, withOrgContextBatch } from "../db/client";
import { clerkAuth, requireOrg } from "../middleware/auth";
import uploadRoute from "../routes/upload";

// Helper: build a minimal Hono test app with auth middleware + uploadRoute mounted
function buildApp() {
  const app = new Hono<{
    Bindings: { DATABASE_URL: string; ALLOWED_ORIGIN: string };
    Variables: { orgId: string };
  }>();
  app.use("/api/*", clerkAuth, requireOrg);
  app.route("/api", uploadRoute);
  return app;
}

// Standard env bindings for test requests
const TEST_ENV = { DATABASE_URL: "postgres://test", ALLOWED_ORIGIN: "http://localhost:5173" };

// --- POST /api/upload ---

describe("POST /api/upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 400 when storeName is missing", async () => {
    const app = buildApp();

    // FormData with a file but no storeName
    const form = new FormData();
    form.append("rouFile", new File(["sku,rou,soh\nABC,1,5"], "rou.csv", { type: "text/csv" }));

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("storeName is required");
  });

  it("returns 400 when no files provided", async () => {
    const app = buildApp();

    const form = new FormData();
    form.append("storeName", "TestStore");

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toContain("At least one file must be provided");
  });

  it("returns 413 when rouFile exceeds 5 MB", async () => {
    const app = buildApp();

    // Create a File whose content is actually > 5 MB so the .size property reflects it.
    // 6 MB of repeated 'a' characters — realistic size for a large FRED export.
    const bigContent = "a".repeat(6 * 1024 * 1024);
    const bigFile = new File([bigContent], "big.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "TestStore");
    form.append("rouFile", bigFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(413);
    const body = (await res.json()) as { error: string; field: string };
    expect(body.error).toContain("File too large");
    expect(body.field).toBe("rouFile");
  });

  it("returns 413 when dsFile exceeds 5 MB", async () => {
    const app = buildApp();

    const bigContent = "a".repeat(6 * 1024 * 1024);
    const bigFile = new File([bigContent], "big.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "TestStore");
    form.append("dsFile", bigFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(413);
    const body = (await res.json()) as { error: string; field: string };
    expect(body.error).toContain("File too large");
    expect(body.field).toBe("dsFile");
  });

  it("returns 200 with ok:true for valid ROU upload", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // Call sequence: org upsert, SELECT (no store), INSERT store (withOrgContext);
    // CR-02: DELETE + INSERT rou_data now run as one atomic withOrgContextBatch.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "store-uuid-123" }]);  // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT rou_data

    // Minimal valid CSV with required headers
    const csvContent = "Item Code,ROU Value,SOH\nABC123,2.5,10\n";
    const rouFile = new File([csvContent], "rou.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "TestStore");
    form.append("rouFile", rouFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; storeId: string; storeName: string };
    expect(body.ok).toBe(true);
    expect(body.storeId).toBe("store-uuid-123");
    expect(body.storeName).toBe("TestStore");
  });

  it("returns 200 with ok:true for valid ROU upload with Ranged column", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // Call sequence: org upsert, SELECT (no store), INSERT store (withOrgContext);
    // CR-02: DELETE + INSERT rou_data now run as one atomic withOrgContextBatch.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "store-uuid-789" }]);  // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT rou_data

    // CSV content includes "Ranged" column with checked value
    const csvContent = "Item Code,ROU Value,SOH,Ranged\nABC123,2.5,10,checked\n";
    const rouFile = new File([csvContent], "rou.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "TestStoreRanged");
    form.append("rouFile", rouFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; storeId: string; storeName: string };
    expect(body.ok).toBe(true);
    expect(body.storeId).toBe("store-uuid-789");
  });

  it("returns 200 with ok:true for valid dead-stock upload to existing store", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // Dead-stock branch call order: org upsert, SELECT (found existing store) via
    // withOrgContext; CR-02: DELETE + INSERT dead_stock + INSERT snapshot now run as
    // one atomic withOrgContextBatch.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([{ id: "store-uuid-456" }]);  // SELECT stores → found
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    const csvContent = "Item Code,SOH,Ranged\nXYZ789,5,checked\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "ExistingStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; storeId: string; storeName: string };
    expect(body.ok).toBe(true);
    expect(body.storeId).toBe("store-uuid-456");
    expect(body.storeName).toBe("ExistingStore");
  });
});

// --- POST /api/upload — Cost Ex column ---

describe("POST /api/upload — Cost Ex column", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Test A: dead-stock upload WITH Cost Ex column writes cost_ex array; warnings is empty array", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // CR-02: the 3 dead-stock writes (DELETE + INSERT + snapshot) now run as a single
    // atomic withOrgContextBatch call, so withOrgContext only handles org upsert,
    // SELECT store, and INSERT store.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "s1" }]);             // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    const csvContent = "Item Code,SOH,Cost Ex\nABC,5,4.50\nDEF,3,2.25\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "CostStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; warnings: unknown[] };
    expect(body.ok).toBe(true);
    expect(body.warnings).toEqual([]);
    // org upsert + SELECT + INSERT store = 3 withOrgContext calls
    expect(mockedWithOrgContext).toHaveBeenCalledTimes(3);
    // The dead-stock delete-and-replace + snapshot is one atomic batch call.
    expect(vi.mocked(withOrgContextBatch)).toHaveBeenCalledTimes(1);
  });

  it("Test B: dead-stock upload WITHOUT Cost Ex column still succeeds; warnings is empty", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // org upsert, SELECT (no store), INSERT store via withOrgContext; CR-02: the
    // dead-stock DELETE + INSERT + snapshot run as one atomic withOrgContextBatch.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "s1" }]);             // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    const csvContent = "Item Code,SOH\nABC,5\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "NoCostStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; warnings: unknown[] };
    expect(body.ok).toBe(true);
    expect(body.warnings).toEqual([]);
  });

  it("Test C: negative cost emits DataQualityWarning with field: 'cost'", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // org upsert, SELECT (no store), INSERT store via withOrgContext; CR-02: the
    // dead-stock DELETE + INSERT + snapshot run as one atomic withOrgContextBatch.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "s1" }]);             // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    const csvContent = "Item Code,SOH,Cost Ex\nABC,5,4.50\nNEG,3,-1.50\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "NegCostStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      warnings: Array<{ sku: string; field: string; reason: string }>;
    };
    expect(body.ok).toBe(true);
    // NEG row must produce a cost warning
    const negWarning = body.warnings.find((w) => w.sku === "NEG");
    expect(negWarning).toBeDefined();
    expect(negWarning?.field).toBe("cost");
    expect(negWarning?.reason).toMatch(/negative/i);
    // ABC row (positive cost) must NOT produce a warning
    expect(body.warnings.find((w) => w.sku === "ABC")).toBeUndefined();
  });

  it("Test D: zero cost is valid, no warning emitted per D-08", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // org upsert, SELECT (no store), INSERT store via withOrgContext; CR-02: the
    // dead-stock DELETE + INSERT + snapshot run as one atomic withOrgContextBatch.
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert — INSERT INTO orgs ON CONFLICT DO NOTHING
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "s1" }]);             // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    const csvContent = "Item Code,SOH,Cost Ex\nFREE,5,0\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "ZeroCostStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; warnings: unknown[] };
    expect(body.ok).toBe(true);
    expect(body.warnings).toEqual([]);
  });
});

// --- POST /api/upload — dead_stock_snapshots (Phase 19, SCORE-03/04) ---

// Each withOrgContext mock call is invoked as withOrgContext(dbUrl, orgId, fn),
// where fn is the synchronous `(tx) => tx`...`` callback. To inspect the SQL a call
// would run, we re-invoke fn with a fake tagged-template `tx` that captures the
// static strings (the SQL skeleton) and the interpolated values. This lets us assert
// on which statement each withOrgContext call carries and on the snapshot totals.
interface CapturedSql {
  sql: string;
  values: unknown[];
}
function captureSql(fn: unknown): CapturedSql {
  const values: unknown[] = [];
  const fakeTx = (strings: TemplateStringsArray, ...vals: unknown[]) => {
    values.push(...vals);
    return undefined as unknown;
  };
  (fn as (tx: unknown) => unknown)(fakeTx);
  // The static strings are recovered via a second pass over the same callback,
  // but template strings are stable, so we capture them in the same invocation.
  let sql = "";
  const fakeTx2 = (strings: TemplateStringsArray, ..._vals: unknown[]) => {
    sql = strings.join("?");
    return undefined as unknown;
  };
  (fn as (tx: unknown) => unknown)(fakeTx2);
  return { sql, values };
}

// Returns the captured SQL + values for the withOrgContext call at the given index.
function callSql(index: number): CapturedSql {
  const fn = vi.mocked(withOrgContext).mock.calls[index][2];
  return captureSql(fn);
}

// CR-02: the dead-stock/ROU delete-and-replace now runs as a single withOrgContextBatch
// call whose callback returns an ARRAY of statements. captureBatch re-invokes that callback
// with a fake tagged-template tx and returns one CapturedSql per statement in the batch.
function captureBatch(fn: unknown): CapturedSql[] {
  const out: CapturedSql[] = [];
  const fakeTx = (strings: TemplateStringsArray, ...vals: unknown[]): CapturedSql => ({
    sql: strings.join("?"),
    values: vals,
  });
  const stmts = (fn as (tx: unknown) => CapturedSql[])(fakeTx);
  for (const s of stmts) out.push(s);
  return out;
}

// Returns the captured statements for the withOrgContextBatch call at the given index.
function batchSql(index: number): CapturedSql[] {
  const fn = vi.mocked(withOrgContextBatch).mock.calls[index][2];
  return captureBatch(fn);
}

describe("POST /api/upload — dead_stock_snapshots (Phase 19)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("writes a snapshot with total_value=56, total_units=8 from the incoming rows", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // CR-02: dead-stock writes are one atomic batch.
    //   withOrgContext: 0 org upsert, 1 SELECT store
    //   withOrgContextBatch: 0 → [DELETE, INSERT dead_stock, INSERT snapshot]
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert
      .mockResolvedValueOnce([{ id: "store-uuid-snap" }]); // SELECT stores → found
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined);

    // Rows: {costEx:10, soh:5} and {costEx:2, soh:3}
    //   total_value = 10*5 + 2*3 = 56 ; total_units = 5 + 3 = 8
    const csvContent = "Item Code,SOH,Cost Ex\nABC,5,10\nDEF,3,2\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "SnapStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);
    expect(res.status).toBe(200);

    // The snapshot INSERT is the 3rd statement in the atomic batch.
    const stmts = batchSql(0);
    const snapshot = stmts.find((s) => s.sql.includes("INSERT INTO dead_stock_snapshots"));
    expect(snapshot).toBeDefined();
    // VALUES (orgId, storeId::uuid, NOW(), total_value, total_units)
    // values captured in order: orgId, storeId, total_value, total_units
    expect(snapshot?.values).toEqual(["org_test", "store-uuid-snap", 56, 8]);
  });

  it("excludes NaN/negative cost from total_value but keeps valid soh in total_units", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert
      .mockResolvedValueOnce([{ id: "store-uuid-mix" }]);  // SELECT stores → found
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    // GOOD: costEx=10, soh=4 → value 40, units 4
    // NOCOST: no Cost Ex cell → NaN cost → value excluded, soh 2 counted
    // NEG: costEx=-1, soh=3 → value excluded, soh 3 counted
    //   total_value = 40 ; total_units = 4 + 2 + 3 = 9
    const csvContent = "Item Code,SOH,Cost Ex\nGOOD,4,10\nNOCOST,2,\nNEG,3,-1\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "MixStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);
    expect(res.status).toBe(200);

    const snapshot = batchSql(0).find((s) => s.sql.includes("INSERT INTO dead_stock_snapshots"));
    expect(snapshot).toBeDefined();
    expect(snapshot?.values).toEqual(["org_test", "store-uuid-mix", 40, 9]);
  });

  it("issues the snapshot INSERT AFTER the dead_stock INSERT and the DELETE", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert
      .mockResolvedValueOnce([{ id: "store-uuid-ord" }]);  // SELECT stores → found
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT + snapshot

    const csvContent = "Item Code,SOH,Cost Ex\nABC,5,10\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "OrderStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);
    expect(res.status).toBe(200);

    // CR-02: the three statements run in ONE atomic batch, in array order.
    const stmts = batchSql(0).map((s) => s.sql);
    const deleteIdx = stmts.findIndex((s) => s.includes("DELETE FROM dead_stock"));
    const insertIdx = stmts.findIndex((s) => s.includes("INSERT INTO dead_stock ("));
    const snapshotIdx = stmts.findIndex((s) => s.includes("INSERT INTO dead_stock_snapshots"));

    expect(deleteIdx).toBeGreaterThanOrEqual(0);
    expect(insertIdx).toBeGreaterThanOrEqual(0);
    expect(snapshotIdx).toBeGreaterThanOrEqual(0);
    // Snapshot is last; dead_stock INSERT after DELETE — all within the same transaction.
    expect(snapshotIdx).toBeGreaterThan(insertIdx);
    expect(insertIdx).toBeGreaterThan(deleteIdx);
  });

  it("rolls back the whole batch (DELETE + INSERT + snapshot) when the dead_stock write rejects (failed upload → 500)", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert
      .mockResolvedValueOnce([{ id: "store-uuid-fail" }]); // SELECT stores → found
    // CR-02: DELETE + INSERT + snapshot are one atomic batch. The batch rejecting
    // simulates the INSERT failing — the DELETE is rolled back with it (no data loss),
    // and the snapshot is never committed.
    vi.mocked(withOrgContextBatch).mockRejectedValueOnce(new Error("insert failed"));

    const csvContent = "Item Code,SOH,Cost Ex\nABC,5,10\n";
    const dsFile = new File([csvContent], "dead-stock.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "FailStore");
    form.append("dsFile", dsFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);
    expect(res.status).toBe(500);

    // No withOrgContext call carries an INSERT INTO dead_stock_snapshots template —
    // the snapshot only ever lives inside the (rolled-back) batch.
    const calls = vi.mocked(withOrgContext).mock.calls;
    const sawSnapshot = calls.some((_call, i) => callSql(i).sql.includes("INSERT INTO dead_stock_snapshots"));
    expect(sawSnapshot).toBe(false);
  });

  it("writes NO snapshot for a ROU-only upload", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // ROU-only branch: org upsert, SELECT, INSERT store (withOrgContext)
    // then DELETE + INSERT rou_data as one atomic batch (CR-02).
    mockedWithOrgContext
      .mockResolvedValueOnce(undefined)                    // org upsert
      .mockResolvedValueOnce([])                           // SELECT stores → not found
      .mockResolvedValueOnce([{ id: "store-uuid-rou" }]);  // INSERT stores RETURNING id
    vi.mocked(withOrgContextBatch).mockResolvedValueOnce(undefined); // DELETE + INSERT rou_data

    const csvContent = "Item Code,ROU Value,SOH\nABC123,2.5,10\n";
    const rouFile = new File([csvContent], "rou.csv", { type: "text/csv" });

    const form = new FormData();
    form.append("storeName", "RouOnlyStore");
    form.append("rouFile", rouFile);

    const res = await app.request("/api/upload", { method: "POST", body: form }, TEST_ENV);
    expect(res.status).toBe(200);

    // Neither the plain withOrgContext calls nor the ROU batch carry a snapshot INSERT.
    const calls = vi.mocked(withOrgContext).mock.calls;
    const sawSnapshotPlain = calls.some((_call, i) => callSql(i).sql.includes("INSERT INTO dead_stock_snapshots"));
    expect(sawSnapshotPlain).toBe(false);
    const sawSnapshotBatch = batchSql(0).some((s) => s.sql.includes("INSERT INTO dead_stock_snapshots"));
    expect(sawSnapshotBatch).toBe(false);
  });
});

// --- GET /api/stores ---

describe("GET /api/stores", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns stores array with camelCase keys", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // GET /stores makes exactly 1 withOrgContext call — the LEFT JOIN query
    mockedWithOrgContext.mockResolvedValueOnce([
      {
        id: "store-uuid-001",
        name: "Balwyn",
        store_number: "S01",
        created_at: "2026-03-01T10:00:00.000Z",
        rou_uploaded_at: "2026-03-29T14:32:00.000Z",
        ds_uploaded_at: "2026-03-28T09:15:00.000Z",
      },
    ]);

    const res = await app.request("/api/stores", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stores: Array<{
        id: string;
        name: string;
        storeNumber: string | null;
        createdAt: string;
        rouUploadedAt: string | null;
        dsUploadedAt: string | null;
      }>;
    };
    expect(Array.isArray(body.stores)).toBe(true);
    expect(body.stores).toHaveLength(1);

    const store = body.stores[0];
    expect(store.id).toBe("store-uuid-001");
    expect(store.name).toBe("Balwyn");
    expect(store.storeNumber).toBe("S01");
    expect(store.createdAt).toBeDefined();
    expect(store.rouUploadedAt).toBe("2026-03-29T14:32:00.000Z");
    expect(store.dsUploadedAt).toBe("2026-03-28T09:15:00.000Z");
  });

  it("returns empty stores array when no stores exist", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // GET /stores makes exactly 1 withOrgContext call — returns empty result
    mockedWithOrgContext.mockResolvedValueOnce([]);

    const res = await app.request("/api/stores", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as { stores: unknown[] };
    expect(body.stores).toEqual([]);
  });

  it("returns null rouUploadedAt and dsUploadedAt for stores with no uploads", async () => {
    const app = buildApp();

    const mockedWithOrgContext = vi.mocked(withOrgContext);
    // GET /stores makes exactly 1 withOrgContext call — store with null timestamps
    mockedWithOrgContext.mockResolvedValueOnce([
      {
        id: "store-uuid-002",
        name: "Carnegie",
        store_number: null,
        created_at: "2026-03-01T10:00:00.000Z",
        rou_uploaded_at: null,
        ds_uploaded_at: null,
      },
    ]);

    const res = await app.request("/api/stores", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      stores: Array<{ rouUploadedAt: string | null; dsUploadedAt: string | null }>;
    };
    expect(body.stores[0].rouUploadedAt).toBeNull();
    expect(body.stores[0].dsUploadedAt).toBeNull();
  });
});
