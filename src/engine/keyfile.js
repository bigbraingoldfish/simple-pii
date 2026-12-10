// Encrypted restore key: PBKDF2-SHA-256 passphrase key + AES-256-GCM ciphertext.
// Pure engine module: no DOM, no storage, no network — WebCrypto only.

const FORMAT = 'simple-pii-restore-key';
const DEFAULT_ITERATIONS = 600000;

function randomBytes(n) {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

function base64ToBytes(b64) {
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function deriveKey(passphrase, salt, iterations) {
  const base = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function createdAtOf(now) {
  if (typeof now === 'string') return now;
  if (now instanceof Date) return now.toISOString();
  return new Date().toISOString();
}

export async function encryptKey(entries, passphrase, options = {}) {
  const iterations = options.iterations || DEFAULT_ITERATIONS;
  const createdAt = createdAtOf(options.now);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, iterations);
  const plaintext = new TextEncoder().encode(
    JSON.stringify({ entries: (entries || []).map(([p, o]) => [String(p), String(o)]) })
  );
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext
  );
  return JSON.stringify(
    {
      format: FORMAT,
      version: 1,
      createdAt,
      kdf: {
        name: 'PBKDF2',
        hash: 'SHA-256',
        iterations,
        salt: bytesToBase64(salt),
      },
      cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
      data: bytesToBase64(new Uint8Array(ciphertext)),
    },
    null,
    2
  );
}

function notAKey() {
  const err = new Error("This isn't a restore key we can read.");
  err.code = 'NOT_A_KEY';
  return err;
}

function badPassphrase() {
  const err = new Error("That passphrase doesn't unlock this key.");
  err.code = 'BAD_PASSPHRASE';
  return err;
}

function validBase64(s, byteLength, minBytes) {
  if (typeof s !== 'string' || s.length === 0) return false;
  if (s.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return false;
  const pad = s.indexOf('=');
  if (pad >= 0 && /[^=]/.test(s.slice(pad))) return false;
  let bytes;
  try {
    bytes = base64ToBytes(s);
  } catch {
    return false;
  }
  if (byteLength != null && bytes.length !== byteLength) return false;
  if (minBytes != null && bytes.length >= minBytes) return true;
  if (minBytes != null) return false;
  return true;
}

function looksLikeKey(doc) {
  if (!doc || typeof doc !== 'object') return false;
  if (doc.format !== FORMAT || doc.version !== 1) return false;
  const kdf = doc.kdf;
  if (!kdf || typeof kdf !== 'object') return false;
  if (kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') return false;
  if (kdf.iterations !== DEFAULT_ITERATIONS) return false;
  if (!validBase64(kdf.salt, 16)) return false;
  const cipher = doc.cipher;
  if (!cipher || typeof cipher !== 'object') return false;
  if (cipher.name !== 'AES-GCM') return false;
  if (!validBase64(cipher.iv, 12)) return false;
  return validBase64(doc.data, null, 16);
}

export async function decryptKey(text, passphrase) {
  let doc;
  try {
    doc = JSON.parse(String(text));
  } catch {
    throw notAKey();
  }
  if (!looksLikeKey(doc)) throw notAKey();

  let plaintext;
  try {
    const key = await deriveKey(passphrase, base64ToBytes(doc.kdf.salt), doc.kdf.iterations);
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(doc.cipher.iv) },
      key,
      base64ToBytes(doc.data)
    );
    plaintext = new TextDecoder('utf-8', { fatal: true }).decode(decrypted);
  } catch {
    throw badPassphrase();
  }

  let parsed;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw badPassphrase();
  }
  if (!parsed || !Array.isArray(parsed.entries)) throw badPassphrase();
  return parsed.entries.map(([p, o]) => [String(p), String(o)]);
}
