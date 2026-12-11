// Locked notes (K02). A locked note keeps only a generic title and an empty body in the normal fields, so search, links,
// flashcards, exports and the version history never see its content. The real title and body are sealed with AES-GCM
// under a key made from the person's passcode with Argon2id. Tags, notebook, colour and dates stay readable.
import { argon, aesKey, b64, unb64, rnd, seal, open } from '../sync/crypto';
import type { PMNode } from './types';

export interface LockEnv { v: 1; salt: string; m: number; t: number; p: number; iv: string; ct: string }
export interface LockContent { title: string; doc: PMNode }
export const LOCK_KDF = { m: 19456, t: 2, p: 1 }; // 19 MiB: strong enough for a local passcode and quick on a phone
export const LOCKED_TITLE = 'Locked note';
export const MIN_PASSCODE = 6;

export const newSalt = () => b64(rnd(16));
export async function deriveLockKey(pass: string, salt: string, p = LOCK_KDF): Promise<CryptoKey> {
  return aesKey(await argon(pass, unb64(salt), p), ['encrypt', 'decrypt']);
}
const aad = (id: string) => `lock|1|${id}`;
export async function sealContent(key: CryptoKey, base: { salt: string; m: number; t: number; p: number }, noteId: string, c: LockContent): Promise<LockEnv> {
  const s = await seal(key, new TextEncoder().encode(JSON.stringify(c)), aad(noteId));
  return { v: 1, salt: base.salt, m: base.m, t: base.t, p: base.p, ...s };
}
export async function openContent(key: CryptoKey, env: LockEnv, noteId: string): Promise<LockContent | null> {
  try {
    const c = JSON.parse(new TextDecoder().decode(await open(key, env, aad(noteId)))) as LockContent;
    return c && typeof c.title === 'string' && c.doc?.type === 'doc' ? c : null;
  } catch { return null; }
}
/** Validates an envelope that came from storage, a backup or the server. */
export function cleanLock(v: unknown): LockEnv | undefined {
  const e = v as Partial<LockEnv> | null;
  if (!e || e.v !== 1 || typeof e.salt !== 'string' || typeof e.iv !== 'string' || typeof e.ct !== 'string') return undefined;
  if (e.salt.length > 64 || e.iv.length > 32 || e.ct.length > 6_000_000) return undefined;
  const n = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : null);
  const m = n(e.m, 8, 262144), t = n(e.t, 1, 10), p = n(e.p, 1, 4); if (m === null || t === null || p === null) return undefined;
  return { v: 1, salt: e.salt, m, t, p, iv: e.iv, ct: e.ct };
}
