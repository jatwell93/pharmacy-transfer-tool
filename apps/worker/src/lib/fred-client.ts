// FILE: apps/worker/src/lib/fred-client.ts
// FRED Office API client — getStore() for synchronous Test Connection against /fred-office/store.
// Hardening (quick 261216-jil): the base URL is validated against an https fred.com.au allowlist
// before any request carries the FredApiKey; redirects are never followed; every non-OK response
// becomes a FredApiError with a FIXED message and a machine-readable code (the upstream body is
// never read or embedded); requests abort after 10 seconds.

export type FredErrorCode =
  | 'unauthorized'
  | 'rate_limited'
  | 'upstream'
  | 'timeout'
  | 'network'
  | 'invalid_base_url'
  | 'bad_response'
  | 'unexpected_response'
  | 'no_stores';

function codeForStatus(status: number): FredErrorCode {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'upstream';
  return 'unexpected_response';
}

function messageForStatus(status: number): string {
  if (status === 401) return 'Invalid FRED API key';
  if (status === 403) return 'FRED API key is not authorised to read store data';
  if (status === 429) return 'FRED Office is rate limiting requests. Try again shortly.';
  if (status >= 500) return 'FRED Office is temporarily unavailable.';
  return `FRED Office returned an unexpected response (HTTP ${status}).`;
}

export class FredApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: FredErrorCode = codeForStatus(status),
  ) {
    super(message);
    this.name = 'FredApiError';
  }
}

export const FRED_REQUEST_TIMEOUT_MS = 10_000;

// Suffix allowlist over the FRED-owned domain because the production host is not issued until GA.
// Callers must pass c.env.FRED_API_BASE_URL only, never the per-org fred_connections.base_url
// column (that column is audit-only). Returns the normalised base (no trailing slash).
export function assertFredBaseUrl(baseUrl: string): string {
  const reject = (): never => {
    throw new FredApiError(500, 'FRED API base URL is not an allowed FRED Office host.', 'invalid_base_url');
  };
  let u: URL;
  try {
    u = new URL(baseUrl);
  } catch {
    return reject();
  }
  const hostOk = u.hostname === 'fred.com.au' || u.hostname.endsWith('.fred.com.au');
  if (
    u.protocol !== 'https:' ||
    u.username !== '' ||
    u.password !== '' ||
    u.port !== '' ||
    u.search !== '' ||
    u.hash !== '' ||
    !hostOk
  ) {
    return reject();
  }
  return (u.origin + u.pathname).replace(/\/+$/, '');
}

export async function getStore(apiKey: string, baseUrl: string): Promise<unknown> {
  // Validate FIRST so the key can never reach a non-allowlisted host.
  const base = assertFredBaseUrl(baseUrl);
  // NOTE(A1): Exact /store response shape unconfirmed — confirm against a live QAT key at
  // execution time and, if it differs from the fixture in fred-client.test.ts, update the
  // fixture + normalizeStores together. Confirmed: synchronous, returns store-level data, no polling.
  let res: Response;
  try {
    res = await fetch(`${base}/fred-office/store`, {
      headers: { FredApiKey: apiKey, Accept: 'application/json' },
      // A followed redirect would forward the FredApiKey header to the redirect target.
      redirect: 'manual',
      signal: AbortSignal.timeout(FRED_REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new FredApiError(504, 'FRED Office did not respond in time.', 'timeout');
    }
    throw new FredApiError(502, 'Could not reach FRED Office.', 'network');
  }
  if (!res.ok) throw new FredApiError(res.status, messageForStatus(res.status));
  try {
    return await res.json();
  } catch {
    throw new FredApiError(502, 'FRED Office returned an unreadable response.', 'bad_response');
  }
}

export type FredStore = { storeNumber: string; storeName?: string };

function hasOwnStoreNumber(obj: Record<string, unknown>): boolean {
  const num = obj.storeNumber ?? obj.store_number ?? obj.StoreNumber;
  return num != null && String(num).trim() !== '';
}

// Bounded envelope unwrap (max depth 2). Arrays pass through; an object that carries its own
// store number is a record (not an envelope); otherwise look for stores/Stores/data/Data.
function unwrapStores(raw: unknown, depth = 0): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw == null) return [];
  if (typeof raw !== 'object') return [raw];
  const obj = raw as Record<string, unknown>;
  if (hasOwnStoreNumber(obj)) return [obj];
  if (depth < 2) {
    for (const key of ['stores', 'Stores', 'data', 'Data']) {
      if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
      const inner = obj[key];
      if (Array.isArray(inner) || (inner != null && typeof inner === 'object')) {
        return unwrapStores(inner, depth + 1);
      }
    }
  }
  return [obj];
}

// Defensive shape parser — the FRED /store payload may be a single store object, an array of
// stores, or wrapped in a stores/data envelope, and individual fields may be absent. Always
// returns a clean array; rows missing a usable store number are dropped. storeNumber is
// coerced to string.
export function normalizeStores(raw: unknown): FredStore[] {
  const arr = unwrapStores(raw);
  const out: FredStore[] = [];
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

// Strict Test Connection variant: a 200 with zero parseable stores is an error, never
// "connected with no stores".
export function parseStoreResponse(raw: unknown): FredStore[] {
  const stores = normalizeStores(raw);
  if (stores.length === 0) {
    throw new FredApiError(502, 'FRED returned no stores for this API key.', 'no_stores');
  }
  return stores;
}
