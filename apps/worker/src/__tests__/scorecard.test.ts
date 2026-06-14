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

// Mock withOrgContext so tests do not require a live NEON connection
vi.mock("../db/client", () => ({
  withOrgContext: vi.fn(),
}));

import { withOrgContext } from "../db/client";
import { clerkAuth, requireOrg } from "../middleware/auth";
import scorecardRoute from "../routes/scorecard";

// Helper: build a minimal Hono test app with auth middleware + scorecardRoute mounted
function buildApp() {
  const app = new Hono<{
    Bindings: { DATABASE_URL: string; ALLOWED_ORIGIN: string };
    Variables: { orgId: string };
  }>();
  app.use("/api/*", clerkAuth, requireOrg);
  app.route("/api", scorecardRoute);
  return app;
}

// Standard env bindings for test requests
const TEST_ENV = { DATABASE_URL: "postgres://test", ALLOWED_ORIGIN: "http://localhost:5173" };

// Typed reference to the mocked withOrgContext for easy mock setup
const mockedWithOrgContext = withOrgContext as ReturnType<typeof vi.fn>;

// Response shape returned by GET /api/scorecard
type ScorecardBody = {
  topSkus: Array<{ storeName: string; sku: string; description: string; value: number }>;
  topDepartments: Array<{ dept: string; value: number }>;
  monthlyTrend: Array<{ month: string; totalValue: number }>;
  mom: { currentTotal: number; priorTotal: number; hasPriorData: boolean };
  hasCostData: boolean;
};

// Helper: queue the 5 sequential withOrgContext resolves in query order (q1..q5)
function mockQueries(q1: unknown, q2: unknown, q3: unknown, q4: unknown, q5: unknown) {
  mockedWithOrgContext
    .mockResolvedValueOnce(q1)
    .mockResolvedValueOnce(q2)
    .mockResolvedValueOnce(q3)
    .mockResolvedValueOnce(q4)
    .mockResolvedValueOnce(q5);
}

// Re-invoke a withOrgContext callback with a fake tagged-template tx to recover the SQL skeleton
// (static strings joined by "?") so tests can assert the EMITTED query, not just source text. Mirrors
// the helper in upload.test.ts. callSql(i) inspects the i-th withOrgContext call (q1=0 ... q5=4).
interface CapturedSql { sql: string; values: unknown[]; }
function captureSql(fn: unknown): CapturedSql {
  const values: unknown[] = [];
  let sql = "";
  (fn as (tx: unknown) => unknown)((strings: TemplateStringsArray, ...vals: unknown[]) => {
    sql = strings.join("?");
    values.push(...vals);
    return undefined as unknown;
  });
  return { sql, values };
}
function callSql(index: number): CapturedSql {
  const fn = vi.mocked(withOrgContext).mock.calls[index][2];
  return captureSql(fn);
}

describe("GET /api/scorecard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Test 1: happy path — all five datasets mapped (SCORE-01..04 + hasCostData)
  it("returns 200 with the full mapped response shape", async () => {
    const app = buildApp();
    mockQueries(
      [{ store_name: "Balwyn", sku: "ABC", description: "Item A", value: 500 }],
      [{ dept: "(No department)", value: 300 }, { dept: "Vitamins", value: 200 }],
      [
        { month: "2026-05-01T00:00:00.000Z", total_value: 1000 },
        { month: "2026-06-01T00:00:00.000Z", total_value: 800 },
      ],
      [{ current_total: 800, prior_total: 1000, has_prior_data: true }],
      [{ has_cost_data: true }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;

    // SCORE-01 topSkus
    expect(body.topSkus.length).toBe(1);
    expect(body.topSkus[0].storeName).toBe("Balwyn");
    expect(body.topSkus[0].sku).toBe("ABC");
    expect(body.topSkus[0].description).toBe("Item A");
    expect(body.topSkus[0].value).toBe(500);

    // SCORE-02 topDepartments (including the "(No department)" bucket)
    expect(body.topDepartments.length).toBe(2);
    expect(body.topDepartments[0].dept).toBe("(No department)");
    expect(body.topDepartments[0].value).toBe(300);
    expect(body.topDepartments[1].dept).toBe("Vitamins");

    // SCORE-03 monthlyTrend
    expect(body.monthlyTrend.length).toBe(2);
    expect(body.monthlyTrend[0].month).toBe("2026-05-01T00:00:00.000Z");
    expect(body.monthlyTrend[0].totalValue).toBe(1000);

    // SCORE-04 mom
    expect(body.mom.currentTotal).toBe(800);
    expect(body.mom.priorTotal).toBe(1000);
    expect(body.mom.hasPriorData).toBe(true);

    // hasCostData
    expect(body.hasCostData).toBe(true);
  });

  // Test 2: SCORE-02 null/blank dept bucket passes through unchanged (D-14)
  it("preserves the '(No department)' bucket label unchanged", async () => {
    const app = buildApp();
    mockQueries(
      [],
      [{ dept: "(No department)", value: 42 }],
      [],
      [{ current_total: 0, prior_total: 0, has_prior_data: false }],
      [{ has_cost_data: true }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(body.topDepartments[0].dept).toBe("(No department)");
    expect(body.topDepartments[0].value).toBe(42);
  });

  // Test 3: defensive numeric coercion — values returned as strings coerce to numbers
  it("coerces string numerics (value/totalValue/currentTotal) to JS numbers", async () => {
    const app = buildApp();
    mockQueries(
      [{ store_name: "Balwyn", sku: "ABC", description: "Item A", value: "1102.5" }],
      [{ dept: "Vitamins", value: "200" }],
      [{ month: "2026-06-01T00:00:00.000Z", total_value: "800" }],
      [{ current_total: "800", prior_total: "1000", has_prior_data: true }],
      [{ has_cost_data: true }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(typeof body.topSkus[0].value).toBe("number");
    expect(body.topSkus[0].value).toBe(1102.5);
    expect(typeof body.topDepartments[0].value).toBe("number");
    expect(body.topDepartments[0].value).toBe(200);
    expect(typeof body.monthlyTrend[0].totalValue).toBe("number");
    expect(body.monthlyTrend[0].totalValue).toBe(800);
    expect(typeof body.mom.currentTotal).toBe("number");
    expect(body.mom.currentTotal).toBe(800);
  });

  // Test 4: CRITICAL boolean coercion — string "false" must resolve to false, not true (the Boolean() trap)
  it("coerces the string 'false' to boolean false (the case Boolean('false') gets wrong)", async () => {
    const app = buildApp();
    mockQueries(
      [],
      [],
      [],
      [{ current_total: "800", prior_total: "1000", has_prior_data: "false" }],
      [{ has_cost_data: "false" }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    // The exact case Boolean("false") === true would corrupt: assert the string 'false' -> false
    expect(body.mom.hasPriorData).toBe(false);
    expect(body.hasCostData).toBe(false);
    expect(typeof body.mom.hasPriorData).toBe("boolean");
    expect(typeof body.hasCostData).toBe("boolean");
  });

  // Test 5: string "true" coerces to boolean true
  it("coerces the string 'true' to boolean true", async () => {
    const app = buildApp();
    mockQueries(
      [],
      [],
      [],
      [{ current_total: 800, prior_total: 1000, has_prior_data: "true" }],
      [{ has_cost_data: "true" }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(body.mom.hasPriorData).toBe(true);
    expect(body.hasCostData).toBe(true);
  });

  // Test 6: MoM no-prior — has_prior_data false (boolean) -> mom.hasPriorData === false
  it("returns mom.hasPriorData === false when there is no prior window", async () => {
    const app = buildApp();
    mockQueries(
      [],
      [],
      [],
      [{ current_total: 500, prior_total: 0, has_prior_data: false }],
      [{ has_cost_data: true }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(body.mom.hasPriorData).toBe(false);
    expect(body.mom.priorTotal).toBe(0);
  });

  // Test 7: null-cost ranking exclusion (D-13) — route relies on the SQL HAVING guard, so it
  // only ever receives the valued rows; assert no fabricated $0 unvalued entry is added.
  it("never fabricates a $0 unvalued ranking row (D-13 — HAVING guard excludes null-cost holdings)", async () => {
    const app = buildApp();
    // Only the single valued holding/department the HAVING guard would return
    mockQueries(
      [{ store_name: "Balwyn", sku: "ABC", description: "Item A", value: 500 }],
      [{ dept: "Vitamins", value: 200 }],
      [],
      [{ current_total: 0, prior_total: 0, has_prior_data: false }],
      [{ has_cost_data: true }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(body.topSkus.length).toBe(1);
    expect(body.topDepartments.length).toBe(1);
    expect(body.topSkus.every((r) => r.value !== 0)).toBe(true);
    expect(body.topDepartments.every((r) => r.value !== 0)).toBe(true);
  });

  // Test 8: trend collecting — route does not fabricate points when <2 rows returned
  it("maps monthlyTrend length to the rows returned (route does not fabricate points)", async () => {
    const app = buildApp();
    mockQueries(
      [],
      [],
      [{ month: "2026-06-01T00:00:00.000Z", total_value: 800 }],
      [{ current_total: 0, prior_total: 0, has_prior_data: false }],
      [{ has_cost_data: true }],
    );

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(body.monthlyTrend.length).toBe(1);
  });

  // Test 9: DB error — 500 with a static error string (no DB internals leaked)
  it("returns 500 with a static error string when the DB throws (no internals leaked)", async () => {
    const app = buildApp();
    mockedWithOrgContext.mockRejectedValueOnce(new Error("connection failed"));

    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);

    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: unknown };
    expect(typeof body.error).toBe("string");
    expect(body.error).not.toContain("connection failed");
  });

  // Phase 19 gap closure (F2) — prove Q4 window MEMBERSHIP is by reporting_period (not upload time).
  // Captured-SQL assertions: the emitted Q4 query must filter windows on reporting_period and must NOT
  // filter window membership on snapshot_date. This is the test that would have caught the original defect.
  it("Q4 windows membership by reporting_period, never by snapshot_date (F1/F2 boundary)", async () => {
    const app = buildApp();
    mockQueries([], [], [], [{ current_total: 0, prior_total: 0, has_prior_data: false }], [{ has_cost_data: false }]);
    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);
    expect(res.status).toBe(200);
    const q4 = callSql(3); // q1=0, q2=1, q3=2, q4=3, q5=4
    // Window membership is by reporting_period:
    expect(q4.sql).toContain("AND reporting_period = (SELECT reporting_period FROM cur_period)");
    expect(q4.sql).toContain("AND reporting_period = (SELECT reporting_period FROM prior_period)");
    // Latest-per-store ordering is reporting_period-first (bucket), snapshot_date only as tie-break:
    expect(q4.sql).toContain("ORDER BY store_id, reporting_period DESC, snapshot_date DESC");
    // snapshot_date is NOT used for window membership (the original defect):
    expect(q4.sql).not.toContain("snapshot_date >= NOW()");
    expect(q4.sql).not.toContain("INTERVAL '30 days'");
    expect(q4.sql).not.toContain("AVG(total_value)");
  });

  it("a May report (uploaded in June) lands in the PRIOR window while June lands in the CURRENT window (F2)", async () => {
    // The route picks CURRENT = latest reporting_period, PRIOR = the one before. With reporting_period
    // 2026-05-01 and 2026-06-01 present, June is current and May is prior REGARDLESS of upload time.
    // We assert the route maps the (mocked) period-windowed totals straight through with hasPriorData true,
    // and — crucially — that the emitted SQL derives the windows from reporting_period (captured above), so
    // upload time cannot reclassify May into the current window.
    const app = buildApp();
    mockQueries(
      [], [], [],
      [{ current_total: 300, prior_total: 200, has_prior_data: true }], // June=current(300), May=prior(200)
      [{ has_cost_data: true }],
    );
    const res = await app.request("/api/scorecard", { method: "GET" }, TEST_ENV);
    expect(res.status).toBe(200);
    const body = (await res.json()) as ScorecardBody;
    expect(body.mom.currentTotal).toBe(300);
    expect(body.mom.priorTotal).toBe(200);
    expect(body.mom.hasPriorData).toBe(true);
    // Window basis proof: the emitted Q4 SQL selects the current period as the MAX reporting_period
    // (rn=1 over ORDER BY reporting_period DESC) and the prior as rn=2 — so a late-uploaded older period
    // can never become the current window (F1 ordering).
    const q4 = callSql(3);
    expect(q4.sql).toContain("ROW_NUMBER() OVER (ORDER BY reporting_period DESC)");
    expect(q4.sql).toContain("WHERE rn = 1");
    expect(q4.sql).toContain("WHERE rn = 2");
  });
});
