// FILE: apps/worker/src/lib/fred-crypto.ts
// Pure utility — no Hono, no NEON. crypto.subtle is global in the Cloudflare Workers runtime.
// encryptApiKey returns the FULL AES-256-GCM output (ciphertext + GCM auth tag concatenated),
// base64-encoded — never store ciphertext without the tag.

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error('FRED_ENCRYPTION_KEY must be exactly 64 hex characters');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

async function importKek(hexKek: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    hexToBytes(hexKek),
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptApiKey(
  plaintext: string,
  hexKek: string,
): Promise<{ ciphertext: string; iv: string }> {
  const kek = await importKek(hexKek);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    kek,
    new TextEncoder().encode(plaintext),
  );
  return {
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(ciphertextBuf))),
    iv: btoa(String.fromCharCode(...iv)),
  };
}

export async function decryptApiKey(
  ciphertext: string,
  iv: string,
  hexKek: string,
): Promise<string> {
  const kek = await importKek(hexKek);
  const ivBytes = Uint8Array.from(atob(iv), (c) => c.charCodeAt(0));
  const ctBytes = Uint8Array.from(atob(ciphertext), (c) => c.charCodeAt(0));
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, kek, ctBytes);
  return new TextDecoder().decode(plainBuf);
}
