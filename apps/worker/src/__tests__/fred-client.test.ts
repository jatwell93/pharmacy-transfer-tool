import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  normalizeStores,
  parseStoreResponse,
  assertFredBaseUrl,
  getStore,
  FredApiError,
} from '../lib/fred-client';

describe('normalizeStores', () => {
  it('handles a single store object', () => {
    const out = normalizeStores({ storeNumber: '4503', storeName: 'Balwyn' });
    expect(out).toEqual([{ storeNumber: '4503', storeName: 'Balwyn' }]);
  });
  it('handles an array of stores', () => {
    const out = normalizeStores([
      { storeNumber: '4503', storeName: 'Balwyn' },
      { storeNumber: 9999 },
    ]);
    expect(out).toEqual([
      { storeNumber: '4503', storeName: 'Balwyn' },
      { storeNumber: '9999', storeName: undefined },
    ]);
  });
  it('drops rows with no usable store number and tolerates null/garbage', () => {
    expect(normalizeStores(null)).toEqual([]);
    expect(normalizeStores([null, {}, { storeName: 'NoNumber' }])).toEqual([]);
  });

  it('unwraps a stores envelope', () => {
    expect(normalizeStores({ stores: [{ storeNumber: '1' }] })).toEqual([
      { storeNumber: '1', storeName: undefined },
    ]);
  });
  it('unwraps a data envelope and accepts store_number', () => {
    expect(normalizeStores({ data: [{ storeNumber: '1' }, { store_number: 2 }] })).toEqual([
      { storeNumber: '1', storeName: undefined },
      { storeNumber: '2', storeName: undefined },
    ]);
  });
  it('unwraps a nested Data.Stores envelope (depth 2)', () => {
    expect(normalizeStores({ Data: { Stores: [{ StoreNumber: '7', StoreName: 'X' }] } })).toEqual([
      { storeNumber: '7', storeName: 'X' },
    ]);
  });
  it('treats an object with its own store number as a record, not an envelope', () => {
    expect(normalizeStores({ storeNumber: '4503', data: [{ storeNumber: '9' }] })).toEqual([
      { storeNumber: '4503', storeName: undefined },
    ]);
  });
  it('returns [] for an empty data envelope', () => {
    expect(normalizeStores({ data: [] })).toEqual([]);
  });
});

describe('parseStoreResponse', () => {
  it('throws FredApiError 502 no_stores for a 200 with zero parseable stores', () => {
    try {
      parseStoreResponse({ data: [] });
      expect.unreachable('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(FredApiError);
      expect((e as FredApiError).status).toBe(502);
      expect((e as FredApiError).code).toBe('no_stores');
    }
  });
  it('returns parsed stores when present', () => {
    expect(parseStoreResponse([{ storeNumber: '1' }])).toHaveLength(1);
  });
});

describe('assertFredBaseUrl', () => {
  it('strips trailing slash from an allowed URL', () => {
    expect(assertFredBaseUrl('https://api-qat.fred.com.au/apis/v1.2/')).toBe(
      'https://api-qat.fred.com.au/apis/v1.2',
    );
  });
  it('accepts the bare fred.com.au host', () => {
    expect(assertFredBaseUrl('https://fred.com.au/apis')).toBe('https://fred.com.au/apis');
  });
  it.each([
    'http://api-qat.fred.com.au/apis/v1.2',
    'https://evil.example.com',
    'https://api-qat.fred.com.au.evil.com',
    'https://evilfred.com.au',
    'https://user:pw@api-qat.fred.com.au',
    'https://api-qat.fred.com.au:8443',
    'not a url',
  ])('rejects %s with invalid_base_url', (url) => {
    try {
      assertFredBaseUrl(url);
      expect.unreachable('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(FredApiError);
      expect((e as FredApiError).code).toBe('invalid_base_url');
    }
  });
});

describe('FredApiError', () => {
  it('derives code from status when constructed with two args', () => {
    expect(new FredApiError(401, 'Invalid').code).toBe('unauthorized');
    expect(new FredApiError(429, 'x').code).toBe('rate_limited');
    expect(new FredApiError(503, 'x').code).toBe('upstream');
    expect(new FredApiError(418, 'x').code).toBe('unexpected_response');
  });
});

describe('getStore', () => {
  const BASE = 'https://api-qat.fred.com.au/apis/v1.2';
  const SECRET_BODY = 'SECRET-UPSTREAM-BODY';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function caught(p: Promise<unknown>): Promise<FredApiError> {
    try {
      await p;
    } catch (e) {
      return e as FredApiError;
    }
    throw new Error('expected rejection');
  }

  it('rejects a disallowed base URL without ever calling fetch', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    const err = await caught(getStore('key', 'https://evil.example.com'));
    expect(err).toBeInstanceOf(FredApiError);
    expect(err.code).toBe('invalid_base_url');
    expect(spy).not.toHaveBeenCalled();
  });

  it('returns parsed JSON and sends hardened request options', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify([{ storeNumber: '1' }]), { status: 200 }));
    const result = await getStore('my-key', `${BASE}/`);
    expect(result).toEqual([{ storeNumber: '1' }]);
    const [url, init] = spy.mock.calls[0] as [string, RequestInit & { headers: Record<string, string> }];
    expect(url).toBe('https://api-qat.fred.com.au/apis/v1.2/fred-office/store');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers.FredApiKey).toBe('my-key');
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [429, 'rate_limited'],
    [503, 'upstream'],
  ])('maps HTTP %i to code %s without leaking the body', async (status, code) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(SECRET_BODY, { status }));
    const err = await caught(getStore('k', BASE));
    expect(err).toBeInstanceOf(FredApiError);
    expect(err.status).toBe(status);
    expect(err.code).toBe(code);
    expect(err.message).not.toContain(SECRET_BODY);
  });

  it('401 keeps the fixed message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(SECRET_BODY, { status: 401 }));
    const err = await caught(getStore('k', BASE));
    expect(err.message).toBe('Invalid FRED API key');
  });

  it('maps a 302 redirect to unexpected_response without following it', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(SECRET_BODY, { status: 302, headers: { Location: 'https://evil.example.com' } }),
    );
    const err = await caught(getStore('k', BASE));
    expect(err.code).toBe('unexpected_response');
    expect(err.message).not.toContain(SECRET_BODY);
    expect(err.message).not.toContain('evil.example.com');
  });

  it('maps a TimeoutError to 504 timeout', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    const err = await caught(getStore('k', BASE));
    expect(err.status).toBe(504);
    expect(err.code).toBe('timeout');
  });

  it('maps a network failure to 502 network without leaking the cause', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('boom'));
    const err = await caught(getStore('k', BASE));
    expect(err.status).toBe(502);
    expect(err.code).toBe('network');
    expect(err.message).not.toContain('boom');
  });

  it('maps an unparseable 200 body to 502 bad_response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not json', { status: 200 }));
    const err = await caught(getStore('k', BASE));
    expect(err.status).toBe(502);
    expect(err.code).toBe('bad_response');
  });
});
