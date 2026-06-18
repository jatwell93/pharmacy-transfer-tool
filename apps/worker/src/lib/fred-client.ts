// FILE: apps/worker/src/lib/fred-client.ts
// FRED Office API client — getStore() for synchronous Test Connection against QAT /fred-office/store.

export class FredApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'FredApiError';
  }
}

export async function getStore(apiKey: string, baseUrl: string): Promise<unknown> {
  // NOTE(A1): Exact /store response shape unconfirmed — confirm against a live QAT key at
  // execution time and, if it differs from the fixture in fred-client.test.ts, update the
  // fixture + normalizeStores together. Confirmed: synchronous, returns store-level data, no polling.
  const res = await fetch(`${baseUrl}/fred-office/store`, {
    headers: { FredApiKey: apiKey, Accept: 'application/json' },
  });
  if (res.status === 401) throw new FredApiError(401, 'Invalid FRED API key');
  if (!res.ok) throw new FredApiError(res.status, await res.text());
  return res.json();
}

// Defensive shape parser — the FRED /store payload may be a single store object OR an array
// of stores, and individual fields may be absent. Always returns a clean array; rows missing a
// usable store number are dropped. storeNumber is coerced to string.
export function normalizeStores(raw: unknown): { storeNumber: string; storeName?: string }[] {
  const arr = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  const out: { storeNumber: string; storeName?: string }[] = [];
  for (const item of arr) {
    if (item == null || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const num = rec.storeNumber ?? rec.store_number ?? rec.StoreNumber;
    if (num == null || String(num).trim() === '') continue;
    const name = rec.storeName ?? rec.store_name ?? rec.StoreName;
    out.push({
      storeNumber: String(num).trim(),
      storeName: typeof name === 'string' && name.trim() !== '' ? name.trim() : undefined,
    });
  }
  return out;
}
