import React, { useState } from 'react';
import { Plus, Loader2 } from 'lucide-react';
import AppShell from '../components/AppShell';
import StoreCard from '../components/StoreCard';
import UploadModal from '../components/UploadModal';
import { useStores, Store } from '../hooks/useStores';
import { useDeadStockSummary } from '../hooks/useDeadStockSummary';
import { DeadStockChart } from '../components/DeadStockChart';

export default function UploadPage() {
  const { stores, loading, error, refresh } = useStores();
  const { summary, loading: summaryLoading, refetch: summaryRefetch } = useDeadStockSummary();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedStore, setSelectedStore] = useState<Store | null>(null);

  function handleAddStore() {
    setSelectedStore(null);
    setIsModalOpen(true);
  }

  function handleUploadClick(store: Store) {
    setSelectedStore(store);
    setIsModalOpen(true);
  }

  function handleCloseModal() {
    setIsModalOpen(false);
  }

  function handleUploadComplete() {
    refresh();          // refresh store card grid
    summaryRefetch();   // redraw DeadStockChart with updated data
  }

  return (
    <AppShell>
      {/* Header row */}
      <div className="flex items-center justify-between mb-6">
        <h1
          className="text-[28px] font-bold text-[var(--ink)]"
        >
          Upload Stores
        </h1>
        <button
          type="button"
          onClick={handleAddStore}
          className="bg-[var(--color-teal)] text-white text-sm font-semibold rounded-md px-4 min-h-[44px] flex items-center gap-2 hover:bg-[var(--color-teal-hover)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-teal)] focus-visible:outline-offset-2"
        >
          <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Add Store</span>
        </button>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-[var(--color-teal-text)]" size={24} aria-label="Loading stores" />
        </div>
      )}

      {/* Error state */}
      {!loading && error && (
        <div className="flex justify-center py-12">
          <p className="text-[var(--color-critical-text)] text-sm">{error}</p>  {/* semantic red — intentionally kept as-is */}
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && stores.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 gap-4">
          <h2 className="text-base font-semibold text-[var(--ink)]">No stores yet</h2>
          <p className="text-sm text-[var(--ink-meta)]">Add your first store to get started.</p>
          <button
            type="button"
            onClick={handleAddStore}
            className="mx-auto bg-[var(--color-teal)] text-white text-sm font-semibold rounded-md px-4 min-h-[44px] flex items-center gap-2 hover:bg-[var(--color-teal-hover)] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-teal)] focus-visible:outline-offset-2"
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>Add Store</span>
          </button>
        </div>
      )}

      {/* Store card grid */}
      {!loading && !error && stores.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
          {stores.map(store => (
            <StoreCard
              key={store.id}
              store={store}
              onUploadClick={handleUploadClick}
            />
          ))}
        </div>
      )}

      {/* Dead Stock Distribution Chart (D-09: always visible) */}
      <section className="mt-8">
        <h2
          className="text-base font-semibold text-[var(--ink)] mb-4"
        >
          Dead Stock by Store
        </h2>
        {/* Spinner only on the INITIAL load (summary === null). On post-upload
            refetches the chart stays mounted and updates in place — unmounting it
            here would tear down/rebuild the recharts ResponsiveContainer, which
            briefly remeasures at width 0 and paints a degenerate pie (the store-count
            flicker observed in Phase 19 UAT). */}
        {summary === null && summaryLoading ? (
          <div className="min-h-[300px] flex items-center justify-center">
            <Loader2 className="animate-spin text-[var(--color-teal-text)]" size={24} aria-label="Loading chart data" />
          </div>
        ) : (summary?.stores ?? []).some(s => s.totalUnits > 0) ? (
          <DeadStockChart stores={summary?.stores ?? []} />
        ) : (
          <div className="min-h-[300px] flex flex-col items-center justify-center gap-3 rounded-lg border border-[var(--hairline-strong)] bg-[var(--surface-2)] px-6 py-10">
            <p className="text-base font-semibold text-[var(--ink)]">
              No dead stock data yet
            </p>
            <p className="text-sm text-[var(--ink-meta)] text-center max-w-xs">
              Upload dead stock files for each store to see the distribution here.
            </p>
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="mt-1 text-sm font-semibold text-[var(--color-teal-text)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-teal)] focus-visible:outline-offset-2"
            >
              Upload files ↑
            </button>
          </div>
        )}
      </section>

      {/* Upload modal */}
      <UploadModal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        store={selectedStore}
        onUploadComplete={handleUploadComplete}
      />
    </AppShell>
  );
}
