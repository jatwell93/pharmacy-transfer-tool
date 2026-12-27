import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type { MatchResult } from '../hooks/useMatchRun';
import type { StoreSummary } from '../hooks/useDeadStockSummary';

interface PostMatchChartProps {
  results: MatchResult[];
  summary: StoreSummary[];
}

export function PostMatchChart({ results, summary }: PostMatchChartProps) {
  // Compute outgoing transfers per source store
  const outgoingByStore = new Map<string, number>();
  for (const r of results) {
    const prev = outgoingByStore.get(r.sourceStore) ?? 0;
    outgoingByStore.set(r.sourceStore, prev + r.bestMatch.qtyToTransfer);
  }

  // Compute incoming transfers per destination store
  const incomingByStore = new Map<string, number>();
  for (const r of results) {
    const prev = incomingByStore.get(r.bestMatch.store) ?? 0;
    incomingByStore.set(r.bestMatch.store, prev + r.bestMatch.qtyToTransfer);
  }

  // Bar chart: Units Out / Units In per store — from transfer data directly.
  // Before/After dead-stock framing is wrong for destination stores (they have 0 dead stock,
  // so both bars would be 0). Units Out/In shows meaningful data for every store.
  const chartData = summary.map(s => ({
    store: s.name,
    'Units Out': Math.round(outgoingByStore.get(s.name) ?? 0),
    'Units In': Math.round(incomingByStore.get(s.name) ?? 0),
  }));

  // Per-store net: incoming − outgoing for ALL stores in summary
  const storeNets = summary.map(s => ({
    name: s.name,
    net: (incomingByStore.get(s.name) ?? 0) - (outgoingByStore.get(s.name) ?? 0),
  }));

  const hasChartData = results.length > 0;

  return (
    <div>
      {/* Per-store Net Units Received KPI cards — all stores */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 mb-6">
        {storeNets.map(({ name, net }) => (
          <div
            key={name}
            className="rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface-2)] p-4"
          >
            <p className="text-xs text-[var(--ink-meta)] mb-1 leading-snug">
              {name}<br />Net Units Received
            </p>
            <p
              className={`text-[28px] font-bold ${net >= 0 ? 'text-[var(--color-teal-text)]' : 'text-[var(--color-critical-text)]'}`}
            >
              {net > 0 ? '+' : ''}{Math.round(net).toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      {/* Bar chart — units in/out per store */}
      {hasChartData && (
        <div>
          <p className="text-xs text-[var(--ink-meta)] mb-2">
            Units transferred per store
          </p>
          <div className="min-h-[300px]">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={chartData} barCategoryGap="20%" barGap={4}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--hairline-strong)"
                />
                <XAxis
                  dataKey="store"
                  tick={{ fontSize: 12, fill: 'var(--ink-muted)' }}
                />
                <YAxis
                  tick={{ fontSize: 12, fill: 'var(--ink-muted)' }}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface-1)',
                    border: '1px solid var(--hairline-strong)',
                    borderRadius: '8px',
                    fontSize: '14px',
                    color: 'var(--ink)',
                  }}
                />
                <Legend />
                <Bar
                  dataKey="Units Out"
                  fill="var(--chart-2)"
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="Units In"
                  fill="var(--chart-1)"
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
