import { useState, useEffect } from 'react';
import { useFetch } from './useFetch';

let knownVersion: string | null = null;

// Reads the worker's version from /api/health, once per page load: every page renders its own
// AppShell, so the version is kept in memory. Informational only: any failure leaves it null
// and the next page asks again.
export function useApiVersion(): string | null {
  const fetchApi = useFetch();
  const [version, setVersion] = useState<string | null>(knownVersion);

  useEffect(() => {
    if (knownVersion) return;
    let active = true;
    async function load() {
      try {
        const res = await fetchApi('/api/health');
        if (!res.ok) return;
        const data = (await res.json()) as { version?: unknown };
        if (typeof data.version !== 'string') return;
        knownVersion = data.version;
        if (active) setVersion(data.version);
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
