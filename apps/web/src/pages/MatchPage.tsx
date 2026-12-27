import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { Loader2, ChevronDown, ChevronRight, AlertTriangle, CheckCircle2, Lock } from 'lucide-react';
import { useOrganization } from '@clerk/react';
import AppShell from '../components/AppShell';
import { useMatchRun, MatchResult, DestinationMatch } from '../hooks/useMatchRun';
import { useDeadStockSummary } from '../hooks/useDeadStockSummary';
import { useStores } from '../hooks/useStores';
import { useUsage } from '../hooks/useUsage';
import { useFetch } from '../hooks/useFetch';
import { PostMatchChart } from '../components/PostMatchChart';
import { CostReport } from '../components/CostReport';

// --- Constants ---

const PRESET_VALUES = [1, 2, 3, 6, 12];
const ROW_HEIGHT = 44;
const SUB_ROW_HEIGHT = 36;
const BUFFER_ROWS = 5;

// --- Virtualized table item types ---

type FlatItem =
  | { type: 'result'; data: MatchResult }
  | { type: 'subMatch'; data: DestinationMatch; parentSku: string; parentSourceStore: string; parentDescription: string };

// --- MatchPage component ---

export default function MatchPage() {
  const { results, warnings, unmatched, loading, error, hasRun, runMatch, upgradeTo } = useMatchRun();
  const { stores, loading: storesLoading } = useStores();
  const { usage, loading: usageLoading, refresh: refreshUsage } = useUsage();
  const { summary, loading: summaryLoading } = useDeadStockSummary();
  const fetchApi = useFetch();
  const { organization } = useOrganization();
  const orgName = organization?.name ?? 'PharmIQ';

  // --- State ---
  const [monthsCoverTarget, setMonthsCoverTarget] = useState(3);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [selectedStores, setSelectedStores] = useState<Set<string>>(new Set());
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [warningsExpanded, setWarningsExpanded] = useState(false);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  // --- Filter state (Phase 17) ---
  const [rangedFilter, setRangedFilter] = useState<'all' | 'ranged' | 'non-ranged'>('all');
  const [selectedDepts, setSelectedDepts] = useState<Set<string>>(new Set());
  const [deptDropdownOpen, setDeptDropdownOpen] = useState(false);
  const [storeFilter, setStoreFilter] = useState('');
  const [minUnits, setMinUnits] = useState(0);

  // --- EE state (D-09, D-10, D-11) ---
  const [eeSelectedKeys, setEeSelectedKeys] = useState<Set<string>>(new Set());
  const [eePdfLoading, setEePdfLoading] = useState(false);
  const [eeDiscount, setEeDiscount] = useState<number>(20); // suggested-price % off cost (EE-08)

  // Derived: true when org is at their monthly run limit (works for Free and Pro; enterprise limit=-1 never at limit)
  const isAtLimit = usage != null && usage.limit !== -1 && usage.count >= usage.limit;

  // Initialise store selection to all stores once loaded
  useEffect(() => {
    if (stores.length > 0) {
      setSelectedStores(prev => {
        if (prev.size === 0) return new Set(stores.map(s => s.name));
        return prev;
      });
    }
  }, [stores]);

  // Show upgrade modal when upgradeTo is set (covers both 429 run-limit and 403 store-limit errors)
  useEffect(() => {
    if (upgradeTo) {
      setShowUpgradeModal(true);
    }
  }, [upgradeTo]);

  // Upgrade dialog: Escape closes, focus moves in and returns afterwards
  const upgradeDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showUpgradeModal) return;
    const previous = document.activeElement as HTMLElement | null;
    upgradeDialogRef.current?.querySelector('button')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowUpgradeModal(false); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [showUpgradeModal]);

  // Close department dropdown on outside click
  const deptDropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!deptDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (deptDropdownRef.current && !deptDropdownRef.current.contains(e.target as Node)) {
        setDeptDropdownOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDeptDropdownOpen(false); };
    document.addEventListener('mousedown', handler);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('keydown', onKey);
    };
  }, [deptDropdownOpen]);

  // Auto-select all EE candidates when unmatched list changes (D-10)
  useEffect(() => {
    setEeSelectedKeys(new Set(unmatched.map(item => `${item.sku}::${item.sourceStore}`)));
  }, [unmatched]);

  // Derived: EE items currently selected for export (must be before handleEeExportPdf)
  const eeSelectedUnmatched = useMemo(
    () => unmatched.filter(item => eeSelectedKeys.has(`${item.sku}::${item.sourceStore}`)),
    [unmatched, eeSelectedKeys]
  );

  // Scroll container ref for virtualization
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(400);

  // Suppress unused variable warning for usageLoading
  void usageLoading;

  // --- Handlers ---

  const handleRunMatch = useCallback(async () => {
    if (isAtLimit) {
      setShowUpgradeModal(true);
      return;
    }
    await runMatch(monthsCoverTarget, Array.from(selectedStores));
    // Re-fetch usage after match run — harmless on error, needed on success (D-09)
    refreshUsage();
  }, [runMatch, monthsCoverTarget, selectedStores, isAtLimit, refreshUsage]);

  const handleUpgrade = useCallback(async () => {
    try {
      const tier = upgradeTo === 'enterprise' ? 'enterprise' : 'pro';
      const res = await fetchApi('/api/billing/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tier }),
      });
      if (res.ok) {
        const { url } = (await res.json()) as { url: string };
        window.location.href = url;
      }
    } catch {
      // Silently fail — user can retry
    }
  }, [fetchApi, upgradeTo]);

  const handleExportPdf = useCallback(async () => {
    if (results.length === 0 || pdfLoading) return;
    setPdfLoading(true);
    try {
      const [{ pdf }, { TransferReportPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('../components/TransferReportPDF'),
      ]);
      const blob = await pdf(<TransferReportPDF results={results} orgName={orgName} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pharmiq-transfer-report-${new Date().toISOString().split('T')[0]}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setPdfLoading(false);
    }
  }, [results, orgName, pdfLoading]);

  const handleToggleStore = useCallback((name: string) => {
    setSelectedStores(prev => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  }, []);

  const handlePreset = useCallback((value: number) => {
    setMonthsCoverTarget(value);
  }, []);

  const handleMonthsInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseInt(e.target.value, 10);
    if (!isNaN(v) && v >= 1 && v <= 24) {
      setMonthsCoverTarget(v);
    }
  }, []);

  const handleToggleRow = useCallback((key: string) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const handleScroll = useCallback(() => {
    if (scrollContainerRef.current) {
      setScrollTop(scrollContainerRef.current.scrollTop);
      setContainerHeight(scrollContainerRef.current.clientHeight);
    }
  }, []);

  // Initialize container height on mount
  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
    (scrollContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    if (node) {
      setContainerHeight(node.clientHeight);
    }
  }, []);

  const handleClearFilters = useCallback(() => {
    setRangedFilter('all');
    setSelectedDepts(new Set());
    setDeptDropdownOpen(false);
    setStoreFilter('');
    setMinUnits(0);
  }, []);

  const handleMinUnitsChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = parseInt(e.target.value, 10);
    if (!isNaN(v) && v >= 0) setMinUnits(v);
    else if (e.target.value === '') setMinUnits(0);
  }, []);

  const handleDeptToggle = useCallback((dept: string) => {
    setSelectedDepts(prev => {
      const next = new Set(prev);
      next.has(dept) ? next.delete(dept) : next.add(dept);
      return next;
    });
  }, []);

  const handleEeExportPdf = useCallback(async () => {
    if (eeSelectedUnmatched.length === 0 || eePdfLoading) return;
    setEePdfLoading(true);
    try {
      const [{ pdf }, { EthicalExchangePDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('../components/EthicalExchangePDF'),
      ]);
      const blob = await pdf(<EthicalExchangePDF items={eeSelectedUnmatched} orgName={orgName} discount={eeDiscount} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pharmiq-ee-listing-${new Date().toISOString().split('T')[0]}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setEePdfLoading(false);
    }
  }, [eeSelectedUnmatched, orgName, eePdfLoading, eeDiscount]);

  // --- Filter-derived data ---

  const filteredResults = useMemo(() => {
    return results.filter(result => {
      if (rangedFilter === 'ranged' && !result.isRanged) return false;
      if (rangedFilter === 'non-ranged' && result.isRanged) return false;
      if (selectedDepts.size > 0 && !selectedDepts.has(result.department)) return false;
      if (storeFilter !== '' && result.sourceStore !== storeFilter && result.bestMatch.store !== storeFilter) return false;
      if (minUnits > 0 && result.bestMatch.qtyToTransfer < minUnits) return false;
      return true;
    });
  }, [results, rangedFilter, selectedDepts, storeFilter, minUnits]);

  const uniqueDepartments = useMemo(() => {
    return Array.from(new Set(results.map(r => r.department).filter(Boolean))).sort();
  }, [results]);

  const uniqueStores = useMemo(() => {
    const all = [
      ...results.map(r => r.sourceStore),
      ...results.map(r => r.bestMatch.store),
    ];
    return Array.from(new Set(all)).sort();
  }, [results]);

  const anyFilterActive = rangedFilter !== 'all' || selectedDepts.size > 0 || storeFilter !== '' || minUnits > 0;

  // --- Flat list for virtualization ---

  const flatItems = useMemo<Array<FlatItem & { top: number; height: number }>>(() => {
    const items: Array<FlatItem & { top: number; height: number }> = [];
    let offset = 0;

    for (const result of filteredResults) {
      const rowKey = `${result.sku}::${result.sourceStore}`;
      items.push({ type: 'result', data: result, top: offset, height: ROW_HEIGHT });
      offset += ROW_HEIGHT;

      if (expandedRows.has(rowKey)) {
        // Show all matches (index 0 is best match — skip since already shown in parent row)
        const extraMatches = result.allMatches.slice(1);
        for (const subMatch of extraMatches) {
          items.push({
            type: 'subMatch',
            data: subMatch,
            parentSku: result.sku,
            parentSourceStore: result.sourceStore,
            parentDescription: result.description,
            top: offset,
            height: SUB_ROW_HEIGHT,
          });
          offset += SUB_ROW_HEIGHT;
        }
      }
    }

    return items;
  }, [filteredResults, expandedRows]);

  const totalHeight = flatItems.length > 0
    ? flatItems[flatItems.length - 1].top + flatItems[flatItems.length - 1].height
    : 0;

  // Visible range calculation
  const { startIndex, endIndex } = useMemo(() => {
    if (flatItems.length === 0) return { startIndex: 0, endIndex: 0 };

    let start = 0;
    let end = flatItems.length - 1;

    // Binary-search-style: find first item whose bottom >= scrollTop
    for (let i = 0; i < flatItems.length; i++) {
      if (flatItems[i].top + flatItems[i].height > scrollTop) {
        start = i;
        break;
      }
    }

    // Find last item whose top <= scrollTop + containerHeight
    for (let i = flatItems.length - 1; i >= 0; i--) {
      if (flatItems[i].top < scrollTop + containerHeight) {
        end = i;
        break;
      }
    }

    return {
      startIndex: Math.max(0, start - BUFFER_ROWS),
      endIndex: Math.min(flatItems.length - 1, end + BUFFER_ROWS),
    };
  }, [flatItems, scrollTop, containerHeight]);

  const visibleItems = flatItems.slice(startIndex, endIndex + 1);

  // --- Column headers ---
  const columnHeaders = [
    'SKU',
    'Description',
    'Department',
    'Ranged',
    'Source Store',
    'Destination Store',
    'Qty to Transfer',
    'Dest ROU',
    'Months Cover',
    'Sell-Through Time',
  ];

  // --- Render ---

  return (
    <AppShell>
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <h1
          className="text-[28px] font-bold text-[var(--ink)]"
        >
          Match Results
        </h1>
        <button
          type="button"
          onClick={handleExportPdf}
          disabled={pdfLoading || results.length === 0}
          className={`text-sm font-semibold rounded-md px-4 min-h-[44px] flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-teal)] ${
            results.length === 0
              ? 'bg-[var(--surface-4)] text-[var(--ink-meta)] cursor-not-allowed'
              : 'bg-[var(--color-teal)] text-white hover:bg-[var(--color-teal-hover)]'
          }`}
          aria-label="Export match results as PDF"
        >
          {pdfLoading ? 'Preparing...' : 'Export PDF'}
        </button>
      </div>

      {/* Control bar */}
      <div
        className="flex flex-wrap items-center justify-between gap-4 mb-4 p-4 bg-[var(--surface-2)] rounded-lg border border-[var(--hairline-strong)]"
      >
        {/* Left: months cover controls */}
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-[var(--ink-muted)]">Months Cover</span>

          {/* Number input */}
          <input
            type="number"
            min={1}
            max={24}
            step={1}
            value={monthsCoverTarget}
            onChange={handleMonthsInput}
            className="w-16 rounded-md border border-[var(--border-control)] px-2 py-1 text-sm text-center text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--color-teal)]"
            aria-label="Months cover target"
          />

          {/* Preset buttons */}
          <div className="flex items-center gap-1">
            {PRESET_VALUES.map(value => (
              <button
                key={value}
                type="button"
                onClick={() => handlePreset(value)}
                className={`rounded-md px-3 min-h-[36px] text-sm font-medium transition-colors ${
                  monthsCoverTarget === value
                    ? 'bg-[var(--color-teal)] text-white'
                    : 'bg-[var(--surface-2)] text-[var(--ink-muted)] hover:bg-[var(--hairline-strong)]'
                }`}
                aria-pressed={monthsCoverTarget === value}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Usage counter + Run Match button */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Usage counter — for free and pro users (not enterprise which has unlimited) */}
          {usage && usage.plan_tier !== 'enterprise' && (
            <span className="text-sm text-[var(--ink-muted)]">
              {usage.count} of {usage.limit} run{usage.limit !== 1 ? 's' : ''} used this month
            </span>
          )}

          {/* Run Match button — disabled state when at limit (D-06) */}
          <button
            type="button"
            onClick={isAtLimit ? () => setShowUpgradeModal(true) : handleRunMatch}
            disabled={loading}
            className={`text-sm font-semibold rounded-md px-4 min-h-[44px] flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
              isAtLimit
                ? 'bg-[var(--color-teal)] text-white hover:bg-[var(--color-teal-hover)] focus-visible:outline-[var(--color-teal)]'
                : 'bg-[var(--color-teal)] text-white hover:bg-[var(--color-teal-hover)] focus-visible:outline-[var(--color-teal)]'
            }`}
          >
            {isAtLimit ? (
              <>
                <Lock size={16} aria-hidden="true" />
                <span>Upgrade to run again</span>
              </>
            ) : loading ? (
              <>
                <Loader2 className="animate-spin" size={16} aria-hidden="true" />
                <span>Running...</span>
              </>
            ) : (
              <span>Run Match</span>
            )}
          </button>
        </div>
      </div>

      {/* Store selector — always visible so users can pick stores before first run */}
      <div
        className="flex items-center gap-3 mb-4 p-3 bg-[var(--surface-2)] rounded-lg border border-[var(--hairline-strong)]"
      >
        <span className="text-sm font-medium text-[var(--ink-muted)] flex-shrink-0">Stores</span>
        {storesLoading ? (
          <span className="text-sm text-[var(--ink-meta)]">Loading stores...</span>
        ) : stores.length === 0 ? (
          <span className="text-sm text-[var(--ink-meta)]">No stores uploaded yet — go to Upload to add stores.</span>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {stores.map(store => {
                const active = selectedStores.has(store.name);
                return (
                  <button
                    key={store.id}
                    type="button"
                    onClick={() => handleToggleStore(store.name)}
                    className={`rounded-md px-3 py-1 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[var(--color-teal)] text-white'
                        : 'bg-[var(--surface-2)] text-[var(--ink-muted)] hover:bg-[var(--hairline-strong)]'
                    }`}
                    aria-pressed={active}
                  >
                    {store.name}
                  </button>
                );
              })}
            </div>
            {selectedStores.size !== stores.length && (
              <button
                type="button"
                onClick={() => setSelectedStores(new Set(stores.map(s => s.name)))}
                className="ml-auto text-xs text-[var(--color-teal-text)] hover:underline flex-shrink-0"
              >
                Select all
              </button>
            )}
          </>
        )}
      </div>

      {/* Filter strip — only rendered when hasRun && results.length > 0 (D-05, D-06) */}
      {hasRun && results.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-4 mb-4 p-3 bg-[var(--surface-2)] rounded-lg border border-[var(--hairline-strong)]"
        >
          {/* Ranged filter (D-10, TABLE-04) */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-ranged"
              className="text-sm font-semibold text-[var(--ink-muted)]"
            >
              Ranged
            </label>
            <select
              id="filter-ranged"
              value={rangedFilter}
              onChange={e => setRangedFilter(e.target.value as 'all' | 'ranged' | 'non-ranged')}
              className="rounded-md border border-[var(--border-control)] px-2 py-1 min-h-[36px] text-sm text-[var(--ink)] bg-[var(--surface-1)] focus:outline-none focus:ring-1 focus:ring-[var(--color-teal)]"
            >
              <option value="all">All</option>
              <option value="ranged">Ranged only</option>
              <option value="non-ranged">Non-ranged only</option>
            </select>
          </div>

          {/* Department filter (D-11, TABLE-05) */}
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[var(--ink-muted)]">Department</span>
            <div className="relative" ref={deptDropdownRef}>
              <button
                type="button"
                onClick={() => setDeptDropdownOpen(prev => !prev)}
                aria-expanded={deptDropdownOpen}
                className="flex items-center gap-1 rounded-md border border-[var(--border-control)] px-2 py-1 min-h-[36px] text-sm text-[var(--ink-muted)] bg-[var(--surface-1)] hover:bg-[var(--surface-2)] focus:outline-none focus:ring-1 focus:ring-[var(--color-teal)] transition-colors"
              >
                {selectedDepts.size === 0 ? 'Department' : `Dept (${selectedDepts.size})`}
                <ChevronDown size={12} aria-hidden="true" />
              </button>
              {deptDropdownOpen && (
                <div className="absolute top-full left-0 mt-1 z-10 bg-[var(--surface-1)] border border-[var(--hairline-strong)] rounded-md shadow-sm min-w-[160px] max-h-[200px] overflow-y-auto py-1">
                  {uniqueDepartments.map(dept => (
                    <label
                      key={dept}
                      className="flex items-center gap-2 px-3 py-1.5 text-sm text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedDepts.has(dept)}
                        onChange={() => handleDeptToggle(dept)}
                        className="accent-[var(--color-teal)]"
                      />
                      {dept}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Store filter (D-12, TABLE-06) */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-store"
              className="text-sm font-semibold text-[var(--ink-muted)]"
            >
              Store
            </label>
            <select
              id="filter-store"
              value={storeFilter}
              onChange={e => setStoreFilter(e.target.value)}
              className="rounded-md border border-[var(--border-control)] px-2 py-1 min-h-[36px] text-sm text-[var(--ink)] bg-[var(--surface-1)] focus:outline-none focus:ring-1 focus:ring-[var(--color-teal)]"
            >
              <option value="">All stores</option>
              {uniqueStores.map(store => (
                <option key={store} value={store}>{store}</option>
              ))}
            </select>
          </div>

          {/* Min units filter (D-14, D-15, D-16, TABLE-07) — "Min units" not "Min $" */}
          <div className="flex items-center gap-2">
            <label
              htmlFor="filter-min-units"
              className="text-sm font-semibold text-[var(--ink-muted)]"
            >
              Min units
            </label>
            <input
              id="filter-min-units"
              type="number"
              min={0}
              step={1}
              value={minUnits}
              onChange={handleMinUnitsChange}
              className="w-16 rounded-md border border-[var(--border-control)] px-2 py-1 text-sm text-center text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--color-teal)]"
              aria-label="Minimum units to transfer"
            />
          </div>

          {/* Result counter + Clear all (D-07, D-08) — pushed to right */}
          <div className="ml-auto flex items-center gap-3">
            {anyFilterActive && filteredResults.length !== results.length && (
              <span className="text-sm text-[var(--ink-meta)]">
                Showing {filteredResults.length} of {results.length} results
              </span>
            )}
            {anyFilterActive && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="text-sm text-[var(--color-teal-text)] hover:underline"
              >
                Clear all
              </button>
            )}
          </div>
        </div>
      )}

      {/* Data quality banners — only shown after first run (D-13) */}
      {hasRun && (
        <>
          {warnings.length > 0 ? (
            // Amber warning banner (collapsible)
            <div
              className="mb-4 rounded-md overflow-hidden"
              style={{ border: '1px solid rgba(217,119,6,0.35)', borderRadius: 6, background: 'var(--color-warning-bg)' }}
            >
              <button
                type="button"
                onClick={() => setWarningsExpanded(prev => !prev)}
                className="w-full flex items-center gap-2 px-4 py-3 text-left"
                aria-expanded={warningsExpanded}
              >
                <AlertTriangle size={16} color="var(--color-warning-text)" aria-hidden="true" />
                <span className="text-sm font-medium text-[var(--color-warning-text)]">
                  {warnings.length} item{warnings.length !== 1 ? 's' : ''} had data quality issues
                </span>
                <span className="ml-auto text-xs text-[var(--color-warning-text)]">
                  {warningsExpanded ? 'Hide details' : 'Show details'}
                </span>
              </button>

              {warningsExpanded && (
                <div className="px-4 pb-3 flex flex-col gap-1">
                  {warnings.map((w, i) => (
                    <p key={i} className="text-sm text-[var(--color-warning-text)]">
                      SKU: {w.sku} — {w.field}: {w.reason}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ) : (
            // Green/teal confirmation banner
            <div
              className="mb-4 rounded-md flex items-center gap-2 px-4 py-3"
              style={{ border: '1px solid rgba(15,118,110,0.35)', borderRadius: 6, background: 'var(--color-success-bg)' }}
            >
              <CheckCircle2 size={16} color="var(--color-teal-text)" aria-hidden="true" />
              <span className="text-sm text-[var(--color-success-text)]">All data passed quality checks.</span>
            </div>
          )}
        </>
      )}

      {/* Error banner */}
      {error && (
        <div
          className="mb-4 rounded-md flex items-center justify-between gap-3 px-4 py-3"
          style={{ border: '1px solid rgba(220,38,38,0.35)', borderRadius: 6, background: 'var(--color-critical-bg)' }}
        >
          <p className="text-sm text-[var(--color-critical-text)]">{error}</p>
          <button
            type="button"
            onClick={handleRunMatch}
            className="text-sm font-semibold text-[var(--color-critical-text)] hover:text-[var(--color-critical-text)] transition-colors flex-shrink-0"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Results table or empty state */}
      {!hasRun && !error && (
        <div className="flex justify-center items-center py-16">
          <p className="text-[var(--ink-meta)] text-sm text-center max-w-sm">
            Upload store data, select stores, then click Run Match to find transfer opportunities.
          </p>
        </div>
      )}

      {hasRun && results.length === 0 && !error && (
        <div className="flex justify-center items-center py-16">
          <p className="text-[var(--ink-meta)] text-sm text-center max-w-sm">
            No transfer matches found. Try adjusting the months cover target or uploading more store data.
          </p>
        </div>
      )}

      {hasRun && results.length > 0 && filteredResults.length === 0 && (
        <div className="flex justify-center items-center py-16">
          <p className="text-[var(--ink-meta)] text-sm text-center max-w-sm">
            No results match the current filters. Try adjusting or clearing the filters.
          </p>
        </div>
      )}

      {filteredResults.length > 0 && (
        <div
          role="table"
          aria-label="Match results"
          aria-rowcount={flatItems.length + 1}
          className="border border-[var(--hairline-strong)] rounded-lg overflow-hidden"
          style={{ overflowX: 'auto' }}
        >
          {/* Sticky header row */}
          <div
            className="bg-[var(--surface-2)] border-b border-[var(--hairline-strong)]"
            style={{ position: 'sticky', top: 0, zIndex: 10 }}
          >
            <div role="row" className="grid grid-cols-[36px_minmax(120px,1fr)_minmax(140px,1.2fr)_minmax(90px,1fr)_76px_minmax(90px,1fr)_minmax(90px,1fr)_80px_60px_76px_90px] items-center min-w-[948px]">
              {/* Expand chevron column */}
              <div className="h-10" />
              {columnHeaders.map((header, index) => (
                <div
                  key={header}
                  role="columnheader"
                  className={`px-3 py-2.5 text-sm font-semibold text-[var(--ink-muted)] ${index === 1 ? 'md:sticky md:left-[156px] md:z-[1] md:bg-[var(--surface-2)]' : ''}`}
                  style={
                    index === 0
                      ? { position: 'sticky', left: 36, zIndex: 1, background: 'var(--surface-2)' }
                      
                      : undefined
                  }
                >
                  {header}
                </div>
              ))}
            </div>
          </div>

          {/* Virtualized scrollable body */}
          <div
            ref={setContainerRef}
            onScroll={handleScroll}
            style={{ overflowY: 'auto', overflowX: 'auto', maxHeight: 'calc(100vh - 300px)', position: 'relative' }}
          >
            {/* Spacer div to define total scroll height */}
            <div style={{ height: totalHeight, position: 'relative' }}>
              {visibleItems.map(item => {
                if (item.type === 'result') {
                  const result = item.data;
                  const rowKey = `${result.sku}::${result.sourceStore}`;
                  const isExpanded = expandedRows.has(rowKey);
                  const hasMultiple = result.allMatches.length > 1;

                  return (
                    <div
                      key={rowKey}
                      role="row"
                      onClick={() => hasMultiple && handleToggleRow(rowKey)}
                      style={{ position: 'absolute', top: item.top, height: item.height, width: '100%' }}
                      className={`grid grid-cols-[36px_minmax(120px,1fr)_minmax(140px,1.2fr)_minmax(90px,1fr)_76px_minmax(90px,1fr)_minmax(90px,1fr)_80px_60px_76px_90px] items-center min-w-[948px] border-b border-[var(--hairline-strong)] hover:bg-[var(--surface-2)] transition-colors ${hasMultiple ? 'cursor-pointer' : ''}`}
                    >
                      {/* Expand/collapse chevron */}
                      <div role="cell" className="flex items-center justify-center">
                        {hasMultiple ? (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-label={`Show other destinations for ${result.sku}`}
                            className="inline-flex items-center justify-center h-9 w-9 rounded-md"
                          >
                            {isExpanded
                              ? <ChevronDown size={14} className="text-[var(--ink-meta)]" aria-hidden="true" />
                              : <ChevronRight size={14} className="text-[var(--ink-meta)]" aria-hidden="true" />}
                          </button>
                          ) : null}
                      </div>

                      {/* SKU */}
                      <div role="cell"
                        className="px-3 text-sm font-medium text-[var(--ink)] truncate"
                        style={{ position: 'sticky', left: 36, zIndex: 1, background: 'var(--surface-1)' }}
                      >
                        {result.sku}
                      </div>
                      {/* Description */}
                      <div role="cell"
                        className="px-3 text-sm text-[var(--ink-muted)] truncate md:sticky md:left-[156px] md:z-[1] md:bg-[var(--surface-1)]"
                      >
                        {result.description}
                      </div>
                      {/* Department */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)] truncate">
                        {result.department}
                      </div>
                      {/* Ranged */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">
                        {result.isRanged ? '\u2713' : '\u2014'}
                      </div>
                      {/* Source Store */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)] truncate">{result.sourceStore}</div>
                      {/* Destination Store */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)] truncate">{result.bestMatch.store}</div>
                      {/* Qty to Transfer */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink)] font-medium">{result.bestMatch.qtyToTransfer.toFixed(1)}</div>
                      {/* Dest ROU */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{result.bestMatch.rou.toFixed(1)}</div>
                      {/* Months Cover */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{result.bestMatch.monthsCover}</div>
                      {/* Sell-Through Time */}
                      <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{result.bestMatch.sellThrough.toFixed(1)} mo</div>
                    </div>
                  );
                }

                // Sub-match row
                const sub = item.data as DestinationMatch;
                const subKey = `sub::${item.parentSku}::${item.parentSourceStore}::${sub.store}`;

                return (
                  <div
                    key={subKey}
                    role="row"
                    style={{ position: 'absolute', top: item.top, height: item.height, width: '100%' }}
                    className="grid grid-cols-[36px_minmax(120px,1fr)_minmax(140px,1.2fr)_minmax(90px,1fr)_76px_minmax(90px,1fr)_minmax(90px,1fr)_80px_60px_76px_90px] items-center min-w-[948px] border-b border-[var(--hairline-strong)] bg-[var(--surface-1)] hover:bg-[var(--surface-2)] transition-colors"
                  >
                    {/* Indent chevron placeholder */}
                    <div role="cell" className="flex items-center justify-center pl-4">
                      <div className="w-px h-4 bg-[var(--hairline-strong)]" />
                    </div>

                    {/* SKU — greyed out (same as parent) */}
                    <div role="cell"
                      className="px-3 text-sm text-[var(--ink-meta)] truncate"
                      style={{ position: 'sticky', left: 36, zIndex: 1, background: 'var(--surface-1)' }}
                    >
                      {item.parentSku}
                    </div>
                    {/* Description — greyed out */}
                    <div role="cell"
                      className="px-3 text-sm text-[var(--ink-meta)] truncate md:sticky md:left-[156px] md:z-[1] md:bg-[var(--surface-1)]"
                    >
                      {item.parentDescription}
                    </div>
                    {/* Department — empty on sub-rows per D-07 */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-meta)] truncate" />
                    {/* Ranged — empty on sub-rows per D-07 */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]" />
                    {/* Source Store — greyed out */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-meta)] truncate">{item.parentSourceStore}</div>
                    {/* Destination Store */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-muted)] truncate">{sub.store}</div>
                    {/* Qty to Transfer */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{sub.qtyToTransfer.toFixed(1)}</div>
                    {/* Dest ROU */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{sub.rou.toFixed(1)}</div>
                    {/* Months Cover */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{sub.monthsCover}</div>
                    {/* Sell-Through Time */}
                    <div role="cell" className="px-3 text-sm text-[var(--ink-muted)]">{sub.sellThrough.toFixed(1)} mo</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Post-match chart and KPI card (VIZ-02, VIZ-03) -- only after first match run with results */}
      {hasRun && results.length > 0 && (
        <section className="mt-8">
          <h2
            className="text-base font-semibold text-[var(--ink)] mb-4"
          >
            Transfer Impact
          </h2>
          {summaryLoading ? (
            <div className="min-h-[300px] flex items-center justify-center">
              <Loader2 className="animate-spin text-[var(--color-teal-text)]" size={24} aria-label="Loading chart data" />
            </div>
          ) : (
            <PostMatchChart
              results={results}
              summary={summary?.stores ?? []}
            />
          )}
        </section>
      )}

      {/* Dead Stock Value panel (COST-03, COST-05) — always visible (D-01) */}
      <section className="mt-8">
        <h2
          className="text-base font-semibold text-[var(--ink)] mb-4"
        >
          Dead Stock Value
        </h2>
        {summaryLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="animate-spin text-[var(--color-teal-text)]" size={24} aria-label="Loading cost data" />
          </div>
        ) : (
          <CostReport
            stores={summary?.stores ?? []}
            results={results}
            hasRun={hasRun}
          />
        )}
      </section>

      {/* Ethical Exchange section (D-08) — only after a match run */}
      {hasRun && (
        <section className="mt-8">
          <h2
            className="text-base font-semibold text-[var(--ink)] mb-4"
          >
            Ethical Exchange
          </h2>

          {usage?.plan_tier === 'pro' || usage?.plan_tier === 'enterprise' ? (
            /* --- Pro/Enterprise: full candidate table (EE-01, EE-02, EE-03) --- */
            unmatched.length === 0 ? (
              <div className="flex items-center justify-center py-8 rounded-lg border border-[var(--hairline-strong)]">
                <p className="text-sm text-[var(--ink-meta)]">
                  No unmatched dead stock items — all items found internal transfer destinations.
                </p>
              </div>
            ) : (
              <div>
                {/* Section sub-heading with counts and export button (D-11) */}
                <div
                  className="flex items-center justify-between mb-3"
                >
                  <span className="text-sm text-[var(--ink-muted)]">
                    Ethical Exchange Candidates — {unmatched.length} item{unmatched.length !== 1 ? 's' : ''},{' '}
                    {eeSelectedUnmatched.length} selected
                  </span>
                  <div className="flex items-center gap-3">
                    {/* Select all / Deselect all toggle (D-10) */}
                    {eeSelectedKeys.size === unmatched.length ? (
                      <button
                        type="button"
                        onClick={() => setEeSelectedKeys(new Set())}
                        className="text-sm text-[var(--color-teal-text)] hover:underline"
                      >
                        Deselect all
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setEeSelectedKeys(new Set(unmatched.map(item => `${item.sku}::${item.sourceStore}`)))
                        }
                        className="text-sm text-[var(--color-teal-text)] hover:underline"
                      >
                        Select all
                      </button>
                    )}
                    {/* Export PDF button (D-11) — disabled when zero selected */}
                    <button
                      type="button"
                      onClick={handleEeExportPdf}
                      disabled={eeSelectedUnmatched.length === 0 || eePdfLoading}
                      className={`text-sm font-semibold rounded-md px-4 min-h-[36px] flex items-center gap-2 transition-colors ${
                        eeSelectedUnmatched.length === 0
                          ? 'bg-[var(--color-teal)]/40 text-white cursor-not-allowed'
                          : 'bg-[var(--color-teal)] text-white hover:bg-[var(--color-teal-hover)]'
                      }`}
                      aria-label="Export Ethical Exchange listing as PDF"
                    >
                      {eePdfLoading ? 'Preparing...' : 'Export PDF'}
                    </button>
                  </div>
                </div>

                {/* Suggested listing price discount selector (EE-08) */}
                <div
                  className="flex items-center gap-2 mb-3"
                >
                  <span className="text-sm text-[var(--ink-muted)]">
                    Suggested listing price:
                  </span>
                  <div className="inline-flex rounded-md border border-[var(--hairline-strong)] overflow-hidden">
                    {[5, 10, 15, 20, 25].map(pct => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setEeDiscount(pct)}
                        aria-pressed={eeDiscount === pct}
                        className={`text-sm font-medium px-3 min-h-[32px] border-r border-[var(--hairline-strong)] last:border-r-0 transition-colors ${
                          eeDiscount === pct
                            ? 'bg-[var(--color-teal)] text-white'
                            : 'bg-[var(--surface-1)] text-[var(--ink-muted)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                  <span className="text-sm text-[var(--ink-meta)]">off cost</span>
                </div>

                {/* Candidate table (D-10) — columns: SKU | Description | Source Store | SOH | Cost */}
                <div className="border border-[var(--hairline-strong)] rounded-lg overflow-hidden">
                  {/* Header row */}
                  <div className="grid grid-cols-[36px_1fr_1.5fr_1fr_80px_90px] bg-[var(--surface-2)] border-b border-[var(--hairline-strong)]">
                    <div className="h-10" />
                    {['SKU', 'Description', 'Source Store', 'SOH', 'Cost'].map(h => (
                      <div
                        key={h}
                        className="px-3 py-2.5 text-sm font-semibold text-[var(--ink-muted)]"
                      >
                        {h}
                      </div>
                    ))}
                  </div>

                  {/* Data rows */}
                  {unmatched.map((item, index) => {
                    const key = `${item.sku}::${item.sourceStore}`;
                    const checked = eeSelectedKeys.has(key);
                    return (
                      <div
                        key={key}
                        className={`grid grid-cols-[36px_1fr_1.5fr_1fr_80px_90px] items-center border-b border-[var(--hairline-strong)] hover:bg-[var(--surface-2)] transition-colors cursor-pointer ${
                          index % 2 === 0 ? 'bg-[var(--surface-1)]' : 'bg-[var(--surface-2)]'
                        }`}
                        onClick={() => {
                          setEeSelectedKeys(prev => {
                            const next = new Set(prev);
                            next.has(key) ? next.delete(key) : next.add(key);
                            return next;
                          });
                        }}
                      >
                        {/* Checkbox */}
                        <div className="flex items-center justify-center py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setEeSelectedKeys(prev => {
                                const next = new Set(prev);
                                next.has(key) ? next.delete(key) : next.add(key);
                                return next;
                              });
                            }}
                            className="accent-[var(--color-teal)] w-4 h-4"
                            aria-label={`Select ${item.sku}`}
                            onClick={e => e.stopPropagation()}  // prevent row onClick double-toggle
                          />
                        </div>
                        <div className="px-3 py-2.5 text-sm font-medium text-[var(--ink)] truncate">
                          {item.sku}
                        </div>
                        <div className="px-3 py-2.5 text-sm text-[var(--ink-muted)] truncate">
                          {item.description}
                        </div>
                        <div className="px-3 py-2.5 text-sm text-[var(--ink-muted)] truncate">
                          {item.sourceStore}
                        </div>
                        <div className="px-3 py-2.5 text-sm text-[var(--ink)] font-medium">
                          {item.soh.toFixed(0)}
                        </div>
                        <div className="px-3 py-2.5 text-sm text-[var(--ink-muted)]">
                          ${item.cost.toFixed(2)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            /* --- Free-tier teaser panel (EE-04) --- */
            <div
              className="rounded-lg border border-[var(--hairline-strong)] p-6 flex flex-col items-center gap-4"
              style={{ background: 'var(--surface-2)' }}
            >
              <div className="flex items-center gap-2">
                <Lock size={20} color="var(--color-teal-text)" aria-hidden="true" />
                <h3
                  className="text-base font-semibold text-[var(--ink)]"
                >
                  Ethical Exchange Export
                </h3>
              </div>
              <p
                className="text-sm text-[var(--ink-muted)] text-center max-w-md"
              >
                Pro users can identify dead stock with no internal match and download a pre-filled
                PDF listing for{' '}
                <a
                  href="https://ethicalexchange.com.au"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--color-teal-text)] hover:underline"
                >
                  ethicalexchange.com.au
                </a>
                . Upgrade to Pro to unlock this feature.
              </p>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetchApi('/api/billing/create-checkout', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ tier: 'pro' }),
                    });
                    if (res.ok) {
                      const { url } = (await res.json()) as { url: string };
                      window.location.href = url;
                    }
                  } catch {
                    // Silently fail — user can retry
                  }
                }}
                className="bg-[var(--color-teal)] text-white font-semibold text-sm rounded-md px-5 py-2.5 hover:bg-[var(--color-teal-hover)] transition-colors"
              >
                Upgrade to Pro
              </button>
            </div>
          )}
        </section>
      )}

      {/* Upgrade modal overlay (D-04, D-07, D-08) — tier-specific copy based on upgradeTo */}
      {showUpgradeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setShowUpgradeModal(false)}
        >
          <div
            className="bg-[var(--surface-1)] rounded-xl p-8 max-w-sm w-full mx-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
            ref={upgradeDialogRef}
            role="dialog"
            aria-labelledby="upgrade-modal-title"
            aria-modal="true"
          >
            <h2
              id="upgrade-modal-title"
              className="text-lg font-semibold text-[var(--ink)] mb-2"
            >
              {upgradeTo === 'enterprise'
                ? 'Upgrade to Enterprise'
                : upgradeTo === 'pro'
                ? 'Upgrade to Pro'
                : "You've used your free run for this month"}
            </h2>
            <p className="text-sm text-[var(--ink-muted)] mb-6">
              {upgradeTo === 'enterprise'
                ? 'Unlimited match runs and stores for $100/mo AUD.'
                : upgradeTo === 'pro'
                ? 'Get 10 match runs/month and up to 10 stores for $10/mo AUD.'
                : 'Upgrade to PharmIQ Pro for unlimited match runs.'}
            </p>
            <button
              onClick={handleUpgrade}
              className="w-full bg-[var(--color-teal)] text-white font-semibold rounded-md px-4 py-3 hover:bg-[var(--color-teal-hover)] transition-colors"
            >
              {upgradeTo === 'enterprise'
                ? 'Upgrade to Enterprise'
                : 'Upgrade to Pro'}
            </button>
            <button
              onClick={() => setShowUpgradeModal(false)}
              className="w-full mt-2 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)] py-2 transition-colors"
            >
              Maybe later
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
