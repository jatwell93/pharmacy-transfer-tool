import { Upload, GitCompare, ArrowRight } from 'lucide-react';
import AppShell from '../components/AppShell';
import { useStores } from '../hooks/useStores';
import { DeadStockScorecard } from '../components/DeadStockScorecard';

export default function Dashboard() {
  const { stores, loading } = useStores();

  const hasStores = stores.length > 0;
  const readyStores = stores.filter(s => s.rouUploadedAt && s.dsUploadedAt).length;

  return (
    <AppShell>
      <div>
        {loading ? (
          <div className="max-w-xl flex items-center gap-2 text-[var(--ink-meta)] text-sm">
            <span>Loading...</span>
          </div>
        ) : !hasStores ? (
          /* Empty state */
          <div className="max-w-xl">
            <h1
              className="text-[28px] font-bold text-[var(--ink)] mb-3"
            >
              Welcome to PharmIQ
            </h1>
            <p className="text-base text-[var(--ink-muted)] mb-2">
              Turn dead stock into cash flow. Start by uploading ROU and dead-stock reports for each store in your pharmacy group.
            </p>
            <p className="text-sm text-[var(--ink-meta)] mb-8">
              Once uploaded, PharmIQ will identify which stores can profitably transfer stock to each other — keeping receiving stores from becoming overstocked.
            </p>
            <a
              href="/upload"
              className="inline-flex items-center gap-2 bg-[var(--color-teal)] text-white font-semibold rounded-md px-5 py-3 text-sm hover:bg-[var(--color-teal-hover)] transition-colors"
            >
              <Upload size={16} aria-hidden="true" />
              Upload Store Reports
              <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
        ) : (
          /* Populated state */
          <>
            <div className="max-w-xl mb-8">
            <h1
              className="text-[28px] font-bold text-[var(--ink)] mb-3"
            >
              Ready to run a match
            </h1>
            <p className="text-base text-[var(--ink-muted)] mb-1">
              {stores.length} store{stores.length !== 1 ? 's' : ''} uploaded
              {readyStores > 0 && readyStores < stores.length && ` · ${readyStores} fully ready`}
              {readyStores === stores.length && ` · all fully ready`}
            </p>
            <p className="text-sm text-[var(--ink-meta)] mb-8">
              Select your months-cover target and run the matching algorithm to find transfer opportunities across your network.
            </p>
            <div className="flex items-center gap-3">
              <a
                href="/match"
                className="inline-flex items-center gap-2 bg-[var(--color-teal)] text-white font-semibold rounded-md px-5 py-3 text-sm hover:bg-[var(--color-teal-hover)] transition-colors"
              >
                <GitCompare size={16} aria-hidden="true" />
                Run Match
                <ArrowRight size={16} aria-hidden="true" />
              </a>
              <a
                href="/upload"
                className="inline-flex items-center gap-2 text-[var(--ink-muted)] text-sm hover:text-[var(--ink)] transition-colors"
              >
                <Upload size={14} aria-hidden="true" />
                Manage stores
              </a>
            </div>
            </div>
            <div className="max-w-4xl">
              <DeadStockScorecard />
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
