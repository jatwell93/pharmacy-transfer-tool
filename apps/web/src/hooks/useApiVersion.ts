import { useState, useEffect } from 'react';
import { useFetch } from './useFetch';

// Reads the worker's version from /api/health. Informational only: any failure leaves it null.
export function useApiVersion(): string | null {
  const fetchApi = useFetch();
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await fetchApi('/api/health');
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown };
        if (active && typeof data.version === 'string') setVersion(data.version);
      } catch {
        // leave the version null
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [fetchApi]);

  return version;
}
