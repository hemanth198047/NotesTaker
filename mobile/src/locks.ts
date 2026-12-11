/** Locked notes on the phone: the same passcode envelope as the web (Argon2id + AES-GCM), so a note locked on one opens on the other. */
import type { Note, PMNode } from '../../src/domain/types';
import { deriveLockKey, newSalt, sealContent, openContent, LOCK_KDF, LOCKED_TITLE, MIN_PASSCODE, type LockContent } from '../../src/domain/lock';
import { docToText } from '../../src/domain/notes';
import { touch } from './library';

const keys = new Map<string, CryptoKey>(); const open = new Map<string, LockContent>();
export const isOpen = (id: string) => open.has(id);
export const contentOf = (id: string) => open.get(id) ?? null;
export const forgetAll = () => { keys.clear(); open.clear(); };
export const forget = (id: string) => { open.delete(id); if (!open.size) keys.clear(); };
const emptyDoc = (): PMNode => ({ type: 'doc', content: [{ type: 'paragraph' }] });
async function keyFor(pass: string, env: { salt: string; m: number; t: number; p: number }) { const k = await deriveLockKey(pass, env.salt, { m: env.m, t: env.t, p: env.p }); keys.set(env.salt, k); return k; }

export async function unlock(n: Note, pass: string): Promise<string | null> {
  if (!n.lock) return 'This note is not locked.';
  try { const k = await keyFor(pass, n.lock); const c = await openContent(k, n.lock, n.id); if (!c) { keys.delete(n.lock.salt); return 'That passcode is not right.'; } open.set(n.id, c); return null; } catch { return 'Could not unlock the note.'; }
}
/** Locks a note. The first locked note chooses the passcode; later ones must use the same one. Returns the sealed note, or a reason. */
export async function lock(n: Note, all: Note[], pass: string, confirm: string, device: string): Promise<{ note: Note } | { error: string }> {
  if (n.lock) return { error: 'This note is already locked.' }; if (pass.length < MIN_PASSCODE) return { error: `Use at least ${MIN_PASSCODE} characters.` };
  const existing = all.find((x) => x.lock); if (!existing && pass !== confirm) return { error: 'The two passcodes do not match.' };
  try {
    let base = { salt: newSalt(), ...LOCK_KDF };
    if (existing?.lock) { const k = await keyFor(pass, existing.lock); if (!(await openContent(k, existing.lock, existing.id))) return { error: 'That is not the passcode you used for your other locked notes.' }; base = { salt: existing.lock.salt, m: existing.lock.m, t: existing.lock.t, p: existing.lock.p }; }
    const key = keys.get(base.salt) ?? (await keyFor(pass, base)); const content: LockContent = { title: n.title, doc: n.doc };
    const env = await sealContent(key, base, n.id, content); open.set(n.id, content);
    return { note: touch(n, { title: LOCKED_TITLE, doc: emptyDoc(), text: '', lock: env }, device) };
  } catch { return { error: 'Could not lock the note.' }; }
}
/** Saves edits to an open locked note (re-sealed with the same key). */
export async function reseal(n: Note, c: LockContent, device: string): Promise<Note | null> {
  const key = n.lock ? keys.get(n.lock.salt) : undefined; if (!key || !n.lock) return null; const env = await sealContent(key, n.lock, n.id, c); open.set(n.id, c); return touch(n, { lock: env }, device);
}
export function unlocked(n: Note, device: string): Note | null {
  const c = open.get(n.id); if (!c || !n.lock) return null; const plain = touch(n, { title: c.title, doc: c.doc, text: docToText(c.doc) }, device); delete plain.lock; open.delete(n.id); return plain;
}
