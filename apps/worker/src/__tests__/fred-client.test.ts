import { describe, it, expect } from 'vitest';
import { normalizeStores } from '../lib/fred-client';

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
});
