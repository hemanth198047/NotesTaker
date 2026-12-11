// End-to-end encryption for synced data (K01, K04). Everything here runs in the browser; the server only ever sees
// ciphertext and an opaque, wrapped key bundle.
//
//  - A random 256-bit data key (DK) encrypts every synced record and attachment with AES-256-GCM.
//  - DK is stored wrapped twice in a "bundle" kept on the server: once under a key made from the passphrase with
//    Argon2id, once under a random recovery key shown to the person at setup. Lose both and the data is gone.
//  - Each ciphertext is bound (as GCM associated data) to its format version, key id, collection and record id, so
//    the server cannot move one record's ciphertext onto another record.
//  - This device keeps DK as two non-extractable keys (encrypt, and a MAC key used to derive attachment IVs).

export interface Envelope { v: 1; kid: string; iv: string; ct: string }
export interface Bundle {
  v: 1;
  kdf: { name: 'argon2id'; salt: string; m: number; t: number; p: number };
  pass: { iv: string; ct: string };
  recovery: { iv: string; ct: string };
}
export interface DeviceKey { aes: CryptoKey; mac: CryptoKey; kid: string }

const enc = new TextEncoder(); const dec = new TextDecoder();
export const KDF_DEFAULT = { m: 65536, t: 3, p: 1 }; // 64 MiB, 3 passes

export const b64 = (u: Uint8Array): string => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (u: Uint8Array) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('');
export const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const buf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

export async function argon(pass: string, salt: Uint8Array, p: { m: number; t: number; p: number }): Promise<Uint8Array> {
  const { argon2id } = await import('hash-wasm'); // loaded only when needed, so the main bundle stays small
  return argon2id({ password: pass.normalize('NFKC'), salt, parallelism: p.p, iterations: p.t, memorySize: p.m, hashLength: 32, outputType: 'binary' });
}
export const aesKey = (raw: Uint8Array, usages: KeyUsage[], extractable = false) => crypto.subtle.importKey('raw', buf(raw), 'AES-GCM', extractable, usages);
export async function seal(key: CryptoKey, data: Uint8Array, aad: string): Promise<{ iv: string; ct: string }> {
  const iv = rnd(12);
  return { iv: b64(iv), ct: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv), additionalData: enc.encode(aad) }, key, buf(data)))) };
}
export async function open(key: CryptoKey, e: { iv: string; ct: string }, aad: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(unb64(e.iv)), additionalData: enc.encode(aad) }, key, buf(unb64(e.ct))));
}

/** Keys held on a device, made from the raw data key. */
export async function deviceKeyFrom(raw: Uint8Array): Promise<DeviceKey> {
  const aes = await aesKey(raw, ['encrypt', 'decrypt']);
  const hk = await crypto.subtle.importKey('raw', buf(raw), 'HKDF', false, ['deriveKey']);
  const mac = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: buf(enc.encode('marginalia-e2ee-v1')), info: buf(enc.encode('attachment-iv')) }, hk, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  const kid = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', buf(new Uint8Array([...enc.encode('kid:'), ...raw])))).subarray(0, 8));
  return { aes, mac, kid };
}

// ---- recovery key: 32 random bytes written as groups of base32 letters, easy to copy by hand
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function recoveryToText(raw: Uint8Array): string {
  let bits = 0; let val = 0; let out = '';
  for (const b of raw) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return (out.match(/.{1,4}/g) ?? []).join('-');
}
export function recoveryFromText(text: string): Uint8Array | null {
  const s = text.toUpperCase().replace(/[\s-]/g, ''); if (!/^[A-Z2-7]+$/.test(s)) return null;
  const out: number[] = []; let bits = 0; let val = 0;
  for (const ch of s) { val = (val << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return out.length === 32 ? new Uint8Array(out) : null;
}

/** Makes a new data key and the bundle that wraps it. Returns the recovery key text to show once. */
export async function createBundle(passphrase: string, params = KDF_DEFAULT): Promise<{ bundle: Bundle; key: DeviceKey; recovery: string }> {
  const raw = rnd(32); const salt = rnd(16); const rec = rnd(32);
  const wrapPass = await aesKey(await argon(passphrase, salt, params), ['encrypt']); const wrapRec = await aesKey(rec, ['encrypt']);
  const bundle: Bundle = { v: 1, kdf: { name: 'argon2id', salt: b64(salt), ...params }, pass: await seal(wrapPass, raw, 'dk-wrap-pass'), recovery: await seal(wrapRec, raw, 'dk-wrap-recovery') };
  return { bundle, key: await deviceKeyFrom(raw), recovery: recoveryToText(rec) };
}

/** Opens the bundle with the passphrase (or the recovery key). Returns null when it is wrong. */
export async function unlockBundle(b: Bundle, secret: string, kind: 'passphrase' | 'recovery'): Promise<DeviceKey | null> {
  try {
    if (b?.v !== 1 || b.kdf?.name !== 'argon2id' || b.kdf.m > 1_048_576 || b.kdf.t > 20) return null;
    let raw: Uint8Array;
    if (kind === 'passphrase') raw = await open(await aesKey(await argon(secret, unb64(b.kdf.salt), b.kdf), ['decrypt']), b.pass, 'dk-wrap-pass');
    else { const r = recoveryFromText(secret); if (!r) return null; raw = await open(await aesKey(r, ['decrypt']), b.recovery, 'dk-wrap-recovery'); }
    return raw.length === 32 ? await deviceKeyFrom(raw) : null;
  } catch { return null; }
}

/** K01: the raw data key out of a bundle, or null when the secret is wrong. Only used to wrap it again. */
async function rawKey(b: Bundle, secret: string, kind: 'passphrase' | 'recovery'): Promise<Uint8Array | null> {
  try {
    if (b?.v !== 1 || b.kdf?.name !== 'argon2id' || b.kdf.m > 1_048_576 || b.kdf.t > 20) return null;
    let raw: Uint8Array;
    if (kind === 'passphrase') raw = await open(await aesKey(await argon(secret, unb64(b.kdf.salt), b.kdf), ['decrypt']), b.pass, 'dk-wrap-pass');
    else { const r = recoveryFromText(secret); if (!r) return null; raw = await open(await aesKey(r, ['decrypt']), b.recovery, 'dk-wrap-recovery'); }
    return raw.length === 32 ? raw : null;
  } catch { return null; }
}
/** New passphrase for the same data key: nothing already stored has to be re-encrypted. The recovery key keeps working. */
export async function rewrapPassphrase(b: Bundle, secret: string, kind: 'passphrase' | 'recovery', newPass: string, params = KDF_DEFAULT): Promise<Bundle | null> {
  const raw = await rawKey(b, secret, kind); if (!raw) return null;
  const salt = rnd(16); const wrap = await aesKey(await argon(newPass, salt, params), ['encrypt']);
  return { ...b, kdf: { name: 'argon2id', salt: b64(salt), ...params }, pass: await seal(wrap, raw, 'dk-wrap-pass') };
}
/** A fresh recovery key for the same data key; the old recovery key stops working. Returns the text to show once. */
export async function rewrapRecovery(b: Bundle, passphrase: string): Promise<{ bundle: Bundle; recovery: string } | null> {
  const raw = await rawKey(b, passphrase, 'passphrase'); if (!raw) return null;
  const rec = rnd(32); const wrap = await aesKey(rec, ['encrypt']);
  return { bundle: { ...b, recovery: await seal(wrap, raw, 'dk-wrap-recovery') }, recovery: recoveryToText(rec) };
}

// ---- records
const aadRec = (kid: string, coll: string, id: string) => `rec|1|${kid}|${coll}|${id}`;
/** What goes to the server for a record: its id in the clear (the server needs it) and everything else sealed. */
export async function encryptRecord(key: DeviceKey, coll: string, id: string, rec: unknown): Promise<{ id: string; enc: Envelope }> {
  const s = await seal(key.aes, enc.encode(JSON.stringify(rec)), aadRec(key.kid, coll, id));
  return { id, enc: { v: 1, kid: key.kid, ...s } };
}
export class WrongKey extends Error {}
/** Returns the record, or throws WrongKey when this device's key is not the one that sealed it, or null when it fails to authenticate (tampered). */
export async function decryptRecord(key: DeviceKey, coll: string, id: string, data: unknown): Promise<unknown | null> {
  const e = (data as { enc?: Envelope } | null)?.enc;
  if (!e || e.v !== 1 || typeof e.iv !== 'string' || typeof e.ct !== 'string') return null;
  if (e.kid !== key.kid) throw new WrongKey();
  try { const rec = JSON.parse(dec.decode(await open(key.aes, e, aadRec(key.kid, coll, id)))) as Record<string, unknown>; return rec && typeof rec === 'object' && rec.id === id ? rec : null; }
  catch { return null; }
}
export const isEnvelope = (data: unknown) => !!(data as { enc?: unknown } | null)?.enc;

// ---- attachments: sealed whole. The IV is derived from the content (keyed), so the same file always gives the same
// ciphertext and the same address, which lets the server keep one copy and lets us skip uploads it already has.
export async function sha256Hex(b: Blob | Uint8Array): Promise<string> {
  const ab = b instanceof Blob ? await b.arrayBuffer() : buf(b);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', ab)));
}
// Format 2 (K04): the file is cut into 1 MiB chunks, each sealed on its own, so no step needs the whole file as one buffer.
// Layout: "MGB2", chunk size (u32), then for every chunk: iv (12), ciphertext length (u32), ciphertext. Each chunk's IV is a keyed hash of
// everything before it plus the chunk (same file, same bytes out, so the server still keeps one copy), and each chunk's associated data
// carries its position and whether it is the last, so chunks cannot be reordered, dropped from the end or swapped between files.
const MAGIC = enc.encode('MGB2'); export const BLOB_CHUNK = 1 << 20;
const aadChunk = (kid: string, i: number, last: boolean) => enc.encode(`blob|2|${kid}|${i}|${last ? 1 : 0}`);
const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const rd32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
export async function encryptBlob(key: DeviceKey, plain: Blob): Promise<{ bytes: Uint8Array; hash: string }> {
  const n = Math.max(1, Math.ceil(plain.size / BLOB_CHUNK)); const parts: Uint8Array[] = [MAGIC, u32(BLOB_CHUNK)]; let total = 8;
  let chain: Uint8Array = new Uint8Array(32);
  for (let i = 0; i < n; i++) {
    const data = new Uint8Array(await plain.slice(i * BLOB_CHUNK, (i + 1) * BLOB_CHUNK).arrayBuffer());
    const joined = new Uint8Array(32 + data.length); joined.set(chain); joined.set(data, 32);
    chain = new Uint8Array(await crypto.subtle.sign('HMAC', key.mac, buf(joined)));
    const iv = chain.subarray(0, 12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv), additionalData: buf(aadChunk(key.kid, i, i === n - 1)) }, key.aes, buf(data)));
    parts.push(iv.slice(), u32(ct.length), ct); total += 16 + ct.length;
  }
  const bytes = new Uint8Array(total); let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  return { bytes, hash: await sha256Hex(bytes) };
}
async function decryptBlobV1(key: DeviceKey, bytes: Uint8Array, mime: string): Promise<Blob | null> {
  if (bytes.length < 29) return null;
  try { return new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(bytes.subarray(0, 12)), additionalData: enc.encode(`blob|1|${key.kid}`) }, key.aes, buf(bytes.subarray(12)))], { type: mime }); }
  catch { return null; }
}
export async function decryptBlob(key: DeviceKey, bytes: Uint8Array, mime: string): Promise<Blob | null> {
  const v2 = bytes.length >= 8 && MAGIC.every((m, i) => bytes[i] === m);
  if (!v2) return decryptBlobV1(key, bytes, mime); // files sealed before chunking
  try {
    const size = rd32(bytes, 4); if (size !== BLOB_CHUNK) return null;
    const out: Uint8Array[] = []; let o = 8; let i = 0; let done = false;
    while (o < bytes.length) {
      if (bytes.length - o < 12 + 4 + 16) return null;
      const iv = bytes.subarray(o, o + 12); const len = rd32(bytes, o + 12); o += 16;
      if (len < 16 || len > BLOB_CHUNK + 16 || o + len > bytes.length) return null;
      const last = o + len === bytes.length;
      out.push(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf(iv), additionalData: buf(aadChunk(key.kid, i, last)) }, key.aes, buf(bytes.subarray(o, o + len)))));
      o += len; i++; done = last;
    }
    return done ? new Blob(out.map((u) => buf(u)), { type: mime }) : null;
  } catch { return null; }
}
