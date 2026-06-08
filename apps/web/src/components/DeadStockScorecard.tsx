import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { useScorecard } from '../hooks/useScorecard';

// Copied inline from CostReport.tsx (per UI-SPEC: inline copy is acceptable to avoid a refactor).
function formatAUD(value: number): string {
  return value.toLocaleString('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

const HEADING_FONT = "'Space Grotesk', system-ui, sans-serif";
const BODY_FONT = "'Inter', system-ui, sans-serif";

// MoM inverted-colour semantics (D-12): dead stock DOWN = good (teal), UP = bad (red).
const COLOUR_GOOD = '#0F766E';
const COLOUR_BAD = '#DC2626';

export function DeadStockScorecard() {
  const { scorecard, loading, error, refetch } = useScorecard();

  return (
    <section aria-busy={loading} style={{ fontFamily: BODY_FONT }}>
      <h2
        className="text-xl font-semibold text-[var(--color-text-primary)] mb-4"
        style={{ fontFamily: HEADING_FONT }}
      >
        Dead Stock Scorecard
      </h2>

      {loading ? (
        <p className="text-[13px] text-[var(--color-text-muted)]">Loading scorecard…</p>
      ) : error || !scorecard ? (
        <div className="text-[13px] text-[var(--color-text-muted)]">
          {/* WR-05: wire the hook's refetch into a retry affordance instead of
              telling the user to refresh the whole page. */}
          <p className="mb-2">Scorecard unavailable — please try again.</p>
          <button
            type="button"
            onClick={() => { void refetch(); }}
            className="rounded-md border border-[var(--color-border-light)] px-3 py-1 text-[13px] font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-gray)]"
          >
            Retry
          </button>
        </div>
      ) : (
        <ScorecardBody scorecard={scorecard} />
      )}
    </section>
  );
}

function ScorecardBody({ scorecard }: { scorecard: NonNullable<ReturnType<typeof useScorecard>['scorecard']> }) {
  const { topSkus, topDepartments, monthlyTrend, mom, hasCostData } = scorecard;

  return (
    <div>
      {/* Missing-cost amber notice (D-13) */}
      {!hasCostData && (
        <p className="text-[13px] text-[var(--color-amber)] mb-4">
          Some items have no cost data — upload a FRED Stock Valuation report to value them.
        </p>
      )}

      {/* MoM headline card (D-09 item 1, D-12 inverted colours) */}
      <div className="rounded-lg border border-[var(--color-border-light)] bg-[var(--color-surface-gray)] p-6 mb-6">
        <p className="text-[13px] font-semibold text-[var(--color-text-secondary)] mb-3 uppercase tracking-[0.04em]">
          Dead Stock Value (Rolling 30 Days)
        </p>
        <p
          className="text-2xl font-semibold text-[var(--color-text-primary)] mb-2"
          style={{ fontFamily: HEADING_FONT }}
        >
          {formatAUD(mom.currentTotal)}
        </p>
        <MoMDelta mom={mom} />
      </div>

      {/* Two ranked lists side by side (D-09 item 2) */}
      <div className="grid grid-cols-2 gap-6 mb-6">
        <div>
          <h3 className="text-[13px] font-semibold text-[var(--color-text-secondary)] mb-3 uppercase tracking-[0.04em]">
            Top 5 Dead Stock Holdings
          </h3>
          <ol className="space-y-2">
            {topSkus.map((item, i) => (
              <li
                key={`${item.storeName}-${item.sku}-${i}`}
                className="flex items-start justify-between gap-2 py-2 border-b border-[var(--color-border-light)] last:border-0"
              >
                <span className="text-[13px] font-semibold text-[var(--color-text-muted)] w-5 flex-shrink-0">
                  {i + 1}
                </span>
                <span className="text-[13px] text-[var(--color-text-primary)] leading-snug flex-1">
                  {item.sku}
                  {item.description ? ` — ${item.description}` : ''}
                  <span className="block text-[13px] text-[var(--color-text-muted)]">{item.storeName}</span>
                </span>
                <span className="text-[13px] font-semibold text-[var(--color-text-primary)] flex-shrink-0">
                  {formatAUD(item.value)}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div>
          <h3 className="text-[13px] font-semibold text-[var(--color-text-secondary)] mb-3 uppercase tracking-[0.04em]">
            Top 5 Departments by Value
          </h3>
          <ol className="space-y-2">
            {topDepartments.map((item, i) => (
              <li
                key={`${item.dept}-${i}`}
                className="flex items-start justify-between gap-2 py-2 border-b border-[var(--color-border-light)] last:border-0"
              >
                <span className="text-[13px] font-semibold text-[var(--color-text-muted)] w-5 flex-shrink-0">
                  {i + 1}
                </span>
                <span className="text-[13px] text-[var(--color-text-primary)] leading-snug flex-1">
                  {item.dept}
                </span>
                <span className="text-[13px] font-semibold text-[var(--color-text-primary)] flex-shrink-0">
                  {formatAUD(item.value)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {/* All-time monthly trend AreaChart (D-09 item 3) */}
      <div>
        <h3 className="text-[13px] font-semibold text-[var(--color-text-secondary)] mb-3 uppercase tracking-[0.04em]">
          All-Time Value Trend
        </h3>
        {monthlyTrend.length < 2 ? (
          <p className="text-[13px] text-[var(--color-text-muted)]">
            Trend builds as you upload over time.
          </p>
        ) : (
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={monthlyTrend}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border-light)" />
              <XAxis
                dataKey="month"
                interval="preserveStartEnd"
                tick={{ fontSize: 13, fill: 'var(--color-text-secondary)' }}
                tickFormatter={(val) =>
                  new Date(val).toLocaleDateString('en-AU', { month: 'short', year: '2-digit' })
                }
              />
              <YAxis
                tick={{ fontSize: 13, fill: 'var(--color-text-secondary)' }}
                tickFormatter={(val) =>
                  val >= 1000 ? `$${(val / 1000).toFixed(0)}k` : `$${val.toFixed(0)}`
                }
              />
              <Tooltip
                contentStyle={{
                  background: 'var(--color-surface)',
                  border: '1px solid var(--color-border-light)',
                  borderRadius: '8px',
                  fontSize: '13px',
                }}
                formatter={(val: number) => [formatAUD(val), 'Dead Stock Value']}
                labelFormatter={(label) =>
                  new Date(label).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })
                }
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
        )}
      </div>
    </div>
  );
}

function MoMDelta({ mom }: { mom: { currentTotal: number; priorTotal: number; hasPriorData: boolean } }) {
  if (!mom.hasPriorData) {
    return (
      <p className="text-[13px] text-[var(--color-text-muted)]">
        No prior period to compare yet — check back as you upload
      </p>
    );
  }

  const delta = mom.currentTotal - mom.priorTotal;
  const pct = mom.priorTotal !== 0 ? (delta / mom.priorTotal) * 100 : 0;

  if (delta === 0) {
    return (
      <p className="text-[13px] text-[var(--color-text-muted)]">No change vs prior 30 days</p>
    );
  }

  // delta < 0 → dead stock DOWN = good (teal); delta > 0 → UP = bad (red).
  const isDown = delta < 0;
  const colour = isDown ? COLOUR_GOOD : COLOUR_BAD;
  const arrow = isDown ? '▼' : '▲';
  const srPhrase = isDown ? 'decreased by' : 'increased by';

  return (
    <p className="text-[15px] font-semibold" style={{ color: colour }}>
      <span aria-hidden="true">{arrow} </span>
      <span className="sr-only">Dead stock value {srPhrase} </span>
      {formatAUD(Math.abs(delta))} ({Math.abs(pct).toFixed(1)}%)
      <span className="text-[13px] font-normal text-[var(--color-text-secondary)]"> vs prior 30 days</span>
    </p>
  );
}
