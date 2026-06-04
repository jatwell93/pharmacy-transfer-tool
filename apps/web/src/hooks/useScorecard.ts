import { useState, useEffect, useCallback } from 'react';
import { useFetch } from './useFetch';

// Response shape from GET /api/scorecard (Worker route)
// See apps/worker/src/routes/scorecard.ts for the source of truth.
export interface ScoreData {
  topSkus: Array<{ storeName: string; sku: string; description: string; value: number }>;
  topDepartments: Array<{ dept: string; value: number }>;
  monthlyTrend: Array<{ month: string; totalValue: number }>; // month = ISO date string
  mom: { currentTotal: number; priorTotal: number; hasPriorData: boolean };
  hasCostData: boolean;
}

/**
 * Fetches the Dead Stock Scorecard datasets from the Worker:
 * top-5 SKU holdings, top-5 departments, all-time monthly trend, and the
 * rolling-30 MoM headline, plus a hasCostData flag (D-13).
 * Per the UI contract this hook is consumed directly by DeadStockScorecard.
 */
export function useScorecard() {
  const fetchApi = useFetch();
  const [scorecard, setScorecard] = useState<ScoreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchApi('/api/scorecard');
      if (!res.ok) throw new Error('Failed to load scorecard');
      const data = (await res.json()) as ScoreData;
      setScorecard(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [fetchApi]);

  useEffect(() => { refetch(); }, [refetch]);

  return { scorecard, loading, error, refetch };
}
