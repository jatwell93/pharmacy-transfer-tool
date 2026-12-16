// FILE: apps/worker/src/lib/fred-crypto.ts
// Pure utility — no Hono, no NEON. crypto.subtle is global in the Cloudflare Workers runtime.
// encryptApiKey returns the FULL AES-256-GCM output (ciphertext + GCM auth tag concatenated),
// base64-encoded — never store ciphertext without the tag.
// The ciphertext is bound to org_id via AES-GCM additional authenticated data, so a ciphertext
// copied to another org's row fails authentication. Decrypt failures surface as
// FredKeyDecryptError (user action: reconnect FRED Office).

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

// Loop-based conversions: spreading a large Uint8Array into String.fromCharCode overflows the
// call stack (argument count limit).
function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function orgAad(orgId: string): Uint8Array {
  if (typeof orgId !== 'string' || orgId.trim() === '') {
    throw new Error('orgId is required to bind the FRED key ciphertext to its org');
  }
  return new TextEncoder().encode(orgId);
}

export class FredKeyDecryptError extends Error {
  constructor() {
    super('Stored FRED key cannot be decrypted. Reconnect FRED Office to re-enter the API key.');
    this.name = 'FredKeyDecryptError';
  }
}

export async function encryptApiKey(
  plaintext: string,
  hexKek: string,
  orgId: string,
): Promise<{ ciphertext: string; iv: string }> {
  const aad = orgAad(orgId);
  const kek = await importKek(hexKek);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kek,
    new TextEncoder().encode(plaintext),
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertextBuf)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptApiKey(
  ciphertext: string,
  iv: string,
  hexKek: string,
  orgId: string,
): Promise<string> {
  // Config errors (bad orgId, malformed KEK) stay OUTSIDE the try so they are not masked.
  const aad = orgAad(orgId);
  const kek = await importKek(hexKek);
  try {
    const ivBytes = base64ToBytes(iv);
    if (ivBytes.length !== 12) throw new Error('bad iv length');
    const ctBytes = base64ToBytes(ciphertext);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes, additionalData: aad },
      kek,
      ctBytes,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new FredKeyDecryptError();
  }
}
