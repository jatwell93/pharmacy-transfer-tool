import { describe, it, expect } from 'vitest';
import { encryptApiKey, decryptApiKey, FredKeyDecryptError } from '../lib/fred-crypto';

describe('fred-crypto', () => {
  const TEST_HEX_KEY = '0'.repeat(64);
  const ORG = 'org_test';

  it('round-trips: decrypt(encrypt(plaintext)) === plaintext', async () => {
    const { ciphertext, iv } = await encryptApiKey('test-api-key-12345', TEST_HEX_KEY, ORG);
    const result = await decryptApiKey(ciphertext, iv, TEST_HEX_KEY, ORG);
    expect(result).toBe('test-api-key-12345');
  });

  it('produces base64 output (no binary escape sequences)', async () => {
    const { ciphertext, iv } = await encryptApiKey('test-key', TEST_HEX_KEY, ORG);
    expect(ciphertext).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(iv).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('different ivs each call (non-deterministic)', async () => {
    const first = await encryptApiKey('same-key', TEST_HEX_KEY, ORG);
    const second = await encryptApiKey('same-key', TEST_HEX_KEY, ORG);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it('rejects a malformed KEK (not exactly 64 hex chars) — fail closed', async () => {
    await expect(encryptApiKey('x', '00', ORG)).rejects.toThrow(/64 hex/);
    await expect(encryptApiKey('x', 'zz'.repeat(32), ORG)).rejects.toThrow(/64 hex/);
  });

  it('binds ciphertext to org_id: decrypt under a different org fails with FredKeyDecryptError', async () => {
    const { ciphertext, iv } = await encryptApiKey('secret', TEST_HEX_KEY, 'org_a');
    const p = decryptApiKey(ciphertext, iv, TEST_HEX_KEY, 'org_b');
    await expect(p).rejects.toBeInstanceOf(FredKeyDecryptError);
    await expect(p).rejects.toThrow(/cannot be decrypted/);
  });

  it('rejects tampered ciphertext (still valid base64)', async () => {
    const { ciphertext, iv } = await encryptApiKey('secret', TEST_HEX_KEY, ORG);
    const swap = ciphertext[0] === 'A' ? 'B' : 'A';
    const tampered = swap + ciphertext.slice(1);
    await expect(decryptApiKey(tampered, iv, TEST_HEX_KEY, ORG)).rejects.toThrow(/cannot be decrypted/);
  });

  it('rejects garbled base64 iv', async () => {
    const { ciphertext } = await encryptApiKey('secret', TEST_HEX_KEY, ORG);
    await expect(decryptApiKey(ciphertext, '!!!not-base64', TEST_HEX_KEY, ORG)).rejects.toThrow(
      /cannot be decrypted/,
    );
  });

  it('rejects a wrong but well-formed KEK as a decrypt error', async () => {
    const { ciphertext, iv } = await encryptApiKey('secret', TEST_HEX_KEY, ORG);
    await expect(decryptApiKey(ciphertext, iv, 'f'.repeat(64), ORG)).rejects.toThrow(
      /cannot be decrypted/,
    );
  });

  it('does not mask a malformed KEK on decrypt as a decrypt error', async () => {
    const { ciphertext, iv } = await encryptApiKey('secret', TEST_HEX_KEY, ORG);
    await expect(decryptApiKey(ciphertext, iv, '00', ORG)).rejects.toThrow(/64 hex/);
  });

  it('requires a non-empty orgId on encrypt', async () => {
    await expect(encryptApiKey('x', TEST_HEX_KEY, '')).rejects.toThrow(/orgId/);
  });

  it('round-trips a 300,000-character plaintext (no spread-argument stack overflow)', async () => {
    const big = 'k'.repeat(300_000);
    const { ciphertext, iv } = await encryptApiKey(big, TEST_HEX_KEY, ORG);
    expect(await decryptApiKey(ciphertext, iv, TEST_HEX_KEY, ORG)).toBe(big);
  });
});
