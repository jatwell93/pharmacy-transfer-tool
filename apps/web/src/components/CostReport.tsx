import { useState, useEffect } from 'react';
import { useOrganization } from '@clerk/react';
import type { StoreSummary } from '../hooks/useDeadStockSummary';
import type { MatchResult } from '../hooks/useMatchRun';

interface CostReportProps {
  stores: StoreSummary[];       // from summary?.stores ?? [] in MatchPage
  results: MatchResult[];       // from useMatchRun
  hasRun: boolean;              // from useMatchRun — gates recoverable KPI display
}

const ALL = 'All';

function formatAUD(value: number): string {
  return value.toLocaleString('en-AU', {
    style: 'currency',
    currency: 'AUD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// SOH is entered manually per store. Each store persists under its own key so
// switching stores in the toggle restores the right value (D-13 extended per-store).
function sohKey(orgId: string, store: string): string {
  return `pharmiq_soh_${orgId}_${store}`;
}

export function CostReport({ stores, results, hasRun }: CostReportProps) {
  const { organization } = useOrganization();
  const orgId = organization?.id ?? null;

  // Per-store SOH inputs (store name → raw input string). 'All' is derived, not stored.
  const [sohInputs, setSohInputs] = useState<Record<string, string>>({});
  const [selectedStore, setSelectedStore] = useState<string>(ALL);

  const costStoreNames = stores.filter(s => s.hasCostData).map(s => s.name);
  const costKey = costStoreNames.join('|');

  // Restore persisted per-store SOH for this org whenever the org or store set changes.
  useEffect(() => {
    if (!orgId) return;
    const next: Record<string, string> = {};
    const names = costKey ? costKey.split('|') : [];
    for (const name of [ALL, ...names]) {
      const saved = localStorage.getItem(sohKey(orgId, name));
      if (saved) next[name] = saved;
    }
    setSohInputs(next);
  }, [orgId, costKey]);

  // --- D-14: no upload yet (all stores have zero units) ---
  if (stores.every(s => s.totalUnits === 0)) {
    return (
      <p className="text-[13px] text-[var(--color-text-muted)]">
        Upload a dead stock file to see values here.
      </p>
    );
  }

  // --- Derived values ---
  const hasCostData = stores.some(s => s.hasCostData);
  const costStores = stores.filter(s => s.hasCostData);
  const costStoreCount = costStores.length;
  const totalStoreCount = stores.length;
  const hasPartialCoverage = costStoreCount > 0 && costStoreCount < totalStoreCount;

  const totalDeadStockValue = costStores.reduce((sum, s) => sum + s.totalValue, 0);

  // Recoverable value — sum(qtyToTransfer * cost) for results where cost > 0 (D-09)
  const recoverableValue = results
    .filter(r => r.cost > 0)
    .reduce((sum, r) => sum + r.bestMatch.qtyToTransfer * r.cost, 0);

  // D-08: show KPI when hasRun AND at least one store has cost data AND recoverableValue > 0 (D-12)
  const showRecoverable = hasRun && hasCostData && recoverableValue > 0;

  // --- D-02: data uploaded but no Cost Ex column present ---
  if (!hasCostData) {
    return (
      <p className="text-[13px] text-[var(--color-text-muted)]">
        Re-upload dead stock using FRED Stock Valuation report format to see dollar values.
      </p>
    );
  }

  // Only offer the All-vs-store toggle when there's more than one store to compare.
  const showToggle = costStores.length >= 2;
  // With a single store there's no meaningful "All"; pin selection to that store.
  const effectiveStore = showToggle
    ? (selectedStore === ALL || costStoreNames.includes(selectedStore) ? selectedStore : ALL)
    : costStores[0].name;
  const isAll = effectiveStore === ALL;

  function parseSoh(raw: string | undefined): number | null {
    const v = parseFloat(raw ?? '');
    return isFinite(v) && v > 0 ? v : null;
  }

  function setSoh(store: string, raw: string) {
    setSohInputs(prev => ({ ...prev, [store]: raw }));
    if (orgId) localStorage.setItem(sohKey(orgId, store), raw);
  }

  // --- Selection-aware dead-stock value, SOH denominator, and percentage ---
  // D-07: guard against Infinity/NaN; cap at 100%.
  // 'All' uses the network-wide dead stock total against a single combined SOH
  // figure (entered under the ALL key); a store uses its own value and SOH.
  const deadStockForSelection = isAll
    ? totalDeadStockValue
    : (costStores.find(s => s.name === effectiveStore)?.totalValue ?? 0);
  const sohForSelection = parseSoh(sohInputs[effectiveStore]);

  const pct = sohForSelection ? Math.min(100, (deadStockForSelection / sohForSelection) * 100) : null;
  const barColor = pct === null ? '#0F766E' : pct > 25 ? '#DC2626' : pct >= 10 ? '#D97706' : '#0F766E';

  const pctLabel = isAll
    ? 'Dead stock as % of total SOH (all stores)'
    : `${effectiveStore} dead stock as % of its SOH`;

  return (
    <div>
      {/* Recoverable Value KPI — top of panel, post-match only (D-08, D-12) */}
      {showRecoverable && (
        <div className="mb-6">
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
        </div>
      )}

      {/* Partial coverage notice (Pitfall 2 guard) */}
      {hasPartialCoverage && (
        <p className="text-[12px] text-[var(--color-text-muted)] mb-3">
          {costStoreCount} of {totalStoreCount} stores have cost data
        </p>
      )}

      {/* Per-store dead stock dollar cards — horizontal row (D-03, D-04) */}
      {(() => {
        const n = costStores.length;
        const labelSize = n <= 2 ? '15px' : n <= 4 ? '13px' : '12px';
        const valueSize = n <= 1 ? '3rem' : n <= 2 ? '2.25rem' : n <= 4 ? '1.75rem' : '1.5rem';
        const minH = n <= 1 ? '160px' : n <= 2 ? '130px' : '100px';
        return (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 mb-6">
            {costStores.map(s => (
              <div
                key={s.name}
                className="rounded-lg border border-[var(--color-border-light)] bg-[var(--color-surface-gray)] flex flex-col items-center justify-center text-center p-6"
                style={{ minHeight: minH }}
              >
                <p className="text-[var(--color-text-muted)] mb-2 leading-snug" style={{ fontSize: labelSize }}>
                  {s.name}<br />Dead Stock Value
                </p>
                <p
                  className="font-semibold text-[#0F766E]"
                  style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif", fontSize: valueSize }}
                >
                  {formatAUD(s.totalValue)}
                </p>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Store selector toggle — choose which store's SOH ratio to view (dynamic) */}
      {showToggle && (
        <div className="mb-4 flex items-center gap-3 flex-wrap" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
          <span className="text-[13px] font-medium text-[var(--color-text-secondary)]">
            Show SOH % for:
          </span>
          <div className="inline-flex rounded-md border border-[var(--color-border-light)] overflow-hidden flex-wrap">
            {[ALL, ...costStoreNames].map(name => (
              <button
                key={name}
                type="button"
                onClick={() => setSelectedStore(name)}
                aria-pressed={effectiveStore === name}
                className={`text-[13px] font-medium px-3 min-h-[32px] border-r border-[var(--color-border-light)] last:border-r-0 transition-colors ${
                  effectiveStore === name
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-gray)]'
                }`}
              >
                {name === ALL ? 'All stores' : name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* SOH input — combined when 'All', otherwise the selected store's own SOH */}
      <div className="mb-4" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
        <label
          htmlFor="soh-input"
          className="block text-[13px] font-medium text-[var(--color-text-secondary)] mb-1"
        >
          {isAll
            ? `Combined total SOH value ($)${showToggle ? ' — all stores' : ''}`
            : `Total SOH value ($)${showToggle ? ` — ${effectiveStore}` : ''}`}
        </label>
        <input
          id="soh-input"
          type="number"
          min={0}
          step={0.01}
          value={sohInputs[effectiveStore] ?? ''}
          onChange={e => setSoh(effectiveStore, e.target.value)}
          placeholder="e.g. 500000"
          className="w-48 rounded-md border border-[var(--color-border-light)] px-3 py-1.5 text-[13px] text-[var(--color-text-primary)] bg-[var(--color-surface)] focus:outline-none focus:ring-1 focus:ring-[var(--color-teal)]"
          aria-label={
            isAll
              ? 'Enter combined total stock on hand dollar value for all stores'
              : `Enter total stock on hand dollar value for ${effectiveStore}`
          }
        />
      </div>

      {/* Percentage bar or placeholder (D-06, D-07) */}
      {pct === null ? (
        <p className="text-[13px] text-[var(--color-text-muted)]">
          {isAll
            ? 'Enter the combined total SOH value above to see the all-stores dead stock percentage.'
            : 'Enter total SOH value above to see dead stock percentage.'}
        </p>
      ) : (
        <div>
          <div className="flex items-baseline justify-between mb-1">
            <span className="text-[13px] font-medium text-[var(--color-text-secondary)]">
              {pctLabel}
            </span>
            <span
              className="text-base font-semibold"
              style={{ color: barColor, fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
            >
              {pct.toFixed(1)}%
            </span>
          </div>
          {/* Progress bar with threshold markers (D-06) */}
          <div
            style={{
              position: 'relative',
              height: 12,
              background: 'var(--color-surface-gray)',
              borderRadius: 6,
              overflow: 'visible',
              border: '1px solid var(--color-border-light)',
            }}
          >
            {/* Fill */}
            <div
              style={{
                width: `${pct}%`,
                height: '100%',
                background: barColor,
                borderRadius: 6,
                transition: 'width 0.2s, background 0.2s',
              }}
            />
            {/* Amber threshold marker at 10% */}
            <div
              style={{
                position: 'absolute',
                top: -4,
                left: '10%',
                width: 2,
                height: 20,
                background: '#D97706',
                borderRadius: 1,
              }}
              title="10% threshold (amber zone)"
            />
            {/* Red threshold marker at 25% */}
            <div
              style={{
                position: 'absolute',
                top: -4,
                left: '25%',
                width: 2,
                height: 20,
                background: '#DC2626',
                borderRadius: 1,
              }}
              title="25% threshold (red zone)"
            />
          </div>
          <div className="flex justify-between mt-1">
            <span className="text-[11px] text-[var(--color-text-muted)]">0%</span>
            <span className="text-[11px] text-[#D97706]">10%</span>
            <span className="text-[11px] text-[#DC2626]">25%</span>
            <span className="text-[11px] text-[var(--color-text-muted)]">100%</span>
          </div>
        </div>
      )}
    </div>
  );
}
