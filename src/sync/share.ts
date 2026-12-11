// Share links (H01, H06). The note is sealed in this browser; the server stores only ciphertext. The key travels in the link's
// fragment (the part after #), which browsers never send to any server. With a password, the key is made from it instead, and
// the server checks a separate value derived from the same password before it hands over the ciphertext.
import { aesKey, argon, b64, open, seal, unb64 } from './crypto';
import { sanitizeDoc } from '../domain/sanitize';
import type { PMNode } from '../domain/types';

export const SHARE_KDF = { m: 19456, t: 2, p: 1 as const };
export const MAX_SHARE_BYTES = 2 * 1024 * 1024;
const enc = new TextEncoder(); const dec = new TextDecoder();
const buf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
export const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s: string) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));

export interface Snapshot { v: 1; title: string; doc: PMNode; at: number }
export interface PwParams { salt: string; m: number; t: number; p: 1 }
export interface Sealed { ct: string; key: string | null; pw?: PwParams; verifier?: string }

export function snapshotOf(note: { title: string; doc: PMNode }, at = Date.now()): Snapshot { return { v: 1, title: note.title.slice(0, 300), doc: note.doc, at }; }

async function hkdf(raw: Uint8Array, info: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(raw), 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: buf(enc.encode('marginalia-share-v1')), info: buf(enc.encode(info)) }, k, 256));
}
/** Splits a password into the value the server may see (to let a visitor in) and the key it may not. */
export async function fromPassword(password: string, pw: PwParams): Promise<{ verifier: string; key: Uint8Array }> {
  const master = await argon(password, unb64(pw.salt), { m: pw.m, t: pw.t, p: pw.p });
  return { verifier: b64url(await hkdf(master, 'verify')), key: await hkdf(master, 'encrypt') };
}

const aad = (kind: string) => `share|1|${kind}`;

export async function sealShare(snap: Snapshot, password?: string): Promise<Sealed> {
  const bytes = enc.encode(JSON.stringify(snap));
  if (bytes.length > MAX_SHARE_BYTES) throw new Error('This note is too large to share as a link.');
  let raw: Uint8Array; let out: Pick<Sealed, 'pw' | 'verifier' | 'key'>;
  if (password) {
    const pw: PwParams = { salt: b64(crypto.getRandomValues(new Uint8Array(16))), ...SHARE_KDF };
    const d = await fromPassword(password, pw); raw = d.key; out = { key: null, pw, verifier: d.verifier };
  } else { raw = crypto.getRandomValues(new Uint8Array(32)); out = { key: b64url(raw) }; }
  const s = await seal(await aesKey(raw, ['encrypt']), bytes, aad(password ? 'pw' : 'key'));
  return { ct: JSON.stringify({ v: 1, iv: s.iv, ct: s.ct }), ...out };
}

/** Seals a newer snapshot for an existing link, with the same key (or the same password). */
export async function resealShare(snap: Snapshot, secret: { key: string } | { password: string; pw: PwParams }): Promise<{ ct: string; verifier?: string }> {
  const bytes = enc.encode(JSON.stringify(snap));
  if (bytes.length > MAX_SHARE_BYTES) throw new Error('This note is too large to share as a link.');
  let raw: Uint8Array; let verifier: string | undefined;
  if ('key' in secret) raw = unb64url(secret.key); else { const d = await fromPassword(secret.password, secret.pw); raw = d.key; verifier = d.verifier; }
  const s = await seal(await aesKey(raw, ['encrypt']), bytes, aad('key' in secret ? 'key' : 'pw'));
  return { ct: JSON.stringify({ v: 1, iv: s.iv, ct: s.ct }), verifier };
}

/** Opens a sealed snapshot and cleans it: the sharer controls this data, so nothing in it is trusted. */
export async function openSealed(ct: string, secret: { key: string } | { raw: Uint8Array }): Promise<Snapshot> {
  const e = JSON.parse(ct) as { v: number; iv: string; ct: string };
  if (e.v !== 1 || typeof e.iv !== 'string' || typeof e.ct !== 'string') throw new Error('bad envelope');
  const raw = 'key' in secret ? unb64url(secret.key) : secret.raw;
  if (raw.length !== 32) throw new Error('bad key');
  const plain = await open(await aesKey(raw, ['decrypt']), e, aad('key' in secret ? 'key' : 'pw'));
  const j = JSON.parse(dec.decode(plain)) as Partial<Snapshot>;
  if (j.v !== 1 || typeof j.title !== 'string' || !j.doc || typeof j.doc !== 'object') throw new Error('bad snapshot');
  return { v: 1, title: j.title.slice(0, 300), doc: sanitizeDoc(j.doc as PMNode), at: typeof j.at === 'number' ? j.at : 0 };
}

export const shareLink = (origin: string, id: string, key: string | null) => `${origin}/share.html#${id}${key ? '.' + key : ''}`;
export function parseShareHash(hash: string): { id: string; key: string | null } | null {
  const m = /^#?([0-9A-Za-z_-]{22})(?:\.([0-9A-Za-z_-]{43}))?$/.exec(hash);
  return m ? { id: m[1], key: m[2] ?? null } : null;
}
