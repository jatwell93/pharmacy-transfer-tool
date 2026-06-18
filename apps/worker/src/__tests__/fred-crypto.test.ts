import { describe, it, expect } from 'vitest';
import { encryptApiKey, decryptApiKey } from '../lib/fred-crypto';

describe('fred-crypto', () => {
  const TEST_HEX_KEY = '0'.repeat(64);

  it('round-trips: decrypt(encrypt(plaintext)) === plaintext', async () => {
    const { ciphertext, iv } = await encryptApiKey('test-api-key-12345', TEST_HEX_KEY);
    const result = await decryptApiKey(ciphertext, iv, TEST_HEX_KEY);
    expect(result).toBe('test-api-key-12345');
  });

  it('produces base64 output (no binary escape sequences)', async () => {
    const { ciphertext, iv } = await encryptApiKey('test-key', TEST_HEX_KEY);
    expect(ciphertext).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(iv).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('different ivs each call (non-deterministic)', async () => {
    const first = await encryptApiKey('same-key', TEST_HEX_KEY);
    const second = await encryptApiKey('same-key', TEST_HEX_KEY);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('rejects a malformed KEK (not exactly 64 hex chars) — fail closed', async () => {
    await expect(encryptApiKey('x', '00')).rejects.toThrow(/64 hex/);
    await expect(encryptApiKey('x', 'zz'.repeat(32))).rejects.toThrow(/64 hex/);
  });
});
