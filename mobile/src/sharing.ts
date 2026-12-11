/** Share links, shared notebooks and comments on the phone: the same engine calls and rules as the web, minus the web page. */
import type { Repo } from '../../src/data/repo';
import type { Note, Notebook } from '../../src/domain/types';
import type { SyncDeps, SpaceRow } from '../../src/sync/engine';
import { shareCreate, shareUpdate, shareDelete, spaceCreate, publishOriginGet, spaceJoin } from '../../src/sync/engine';
import { sealShare, resealShare, snapshotOf, shareLink, type PwParams } from '../../src/sync/share';
import { subtreeIds } from '../../src/domain/notebooks';

export interface ShareLocal { id: string; key: string | null; pw?: PwParams; created: number; updated: number }
const key = (noteId: string) => `share/${noteId}`;
export const shareOf = async (repo: Repo, noteId: string): Promise<ShareLocal | null> => (await repo.sync.get<ShareLocal>(key(noteId))) ?? null;
export async function originOf(deps: SyncDeps): Promise<string> { return (await publishOriginGet(deps)) ?? (deps.base ?? ''); }
export const linkOf = (origin: string, s: ShareLocal) => shareLink(origin, s.id, s.key);

export async function createShare(deps: SyncDeps, n: Note, password?: string): Promise<ShareLocal> {
  if (n.lock) throw new Error('Locked notes cannot be shared. Remove the lock first.');
  if (password !== undefined && password.length < 8) throw new Error('Use a password of at least 8 characters.');
  const sealed = await sealShare(snapshotOf(n), password || undefined); const id = await shareCreate(deps, sealed.ct, sealed.pw, sealed.verifier); const now = Date.now();
  const rec: ShareLocal = { id, key: sealed.key, pw: sealed.pw, created: now, updated: now }; await deps.repo.sync.set(key(n.id), rec); return rec;
}
export async function updateShare(deps: SyncDeps, n: Note, password?: string): Promise<ShareLocal> {
  const rec = await shareOf(deps.repo, n.id); if (!rec) throw new Error('This note has no link.'); if (n.lock) throw new Error('Locked notes cannot be shared. Remove the lock first.');
  const r = await resealShare(snapshotOf(n), rec.key ? { key: rec.key } : { password: password ?? '', pw: rec.pw! }); await shareUpdate(deps, rec.id, r.ct, r.verifier);
  const next = { ...rec, updated: Date.now() }; await deps.repo.sync.set(key(n.id), next); return next;
}
export async function stopShare(deps: SyncDeps, noteId: string) {
  const rec = await shareOf(deps.repo, noteId); if (!rec) return;
  try { await shareDelete(deps, rec.id); } catch (e) { if (!(e instanceof Error) || !/No such link/.test(e.message)) throw e; }
  await deps.repo.sync.del(key(noteId));
}

/** The token inside an invitation link (or the token itself). */
export const tokenFrom = (text: string): string => { const m = /#\/join\/([A-Za-z0-9_-]+)/.exec(text.trim()); return m ? m[1] : text.trim(); };
export const inviteLink = (origin: string, token: string) => `${origin}/#/join/${token}`;
export async function joinSpace(deps: SyncDeps, text: string) { return spaceJoin(deps, tokenFrom(text)); }

/** Makes a notebook, its sub-notebooks and their notes part of a new shared space, so they sync to the people invited. */
export async function shareNotebook(deps: SyncDeps, nb: Notebook, all: Notebook[], notes: Note[]): Promise<string> {
  const repo = deps.repo; const spaceId = await spaceCreate(deps, nb.name); const ids = subtreeIds(nb.id, all);
  for (const b of all) { if (!ids.has(b.id)) continue; await repo.putNotebook({ ...b, spaceId, updatedAt: Date.now() }); await repo.sync.dirtyForce('notebooks', b.id); }
  for (const n of notes) if (n.notebookId && ids.has(n.notebookId)) { await repo.sync.dirtyForce('notes', n.id); for (const f of await repo.fileIdsOfNote(n.id)) await repo.sync.dirtyForce('files', f); }
  return spaceId;
}
export function roleForNote(n: Pick<Note, 'notebookId'>, notebooks: Notebook[], spaces: SpaceRow[]): 'owner' | 'edit' | 'view' | null {
  const nb = n.notebookId ? notebooks.find((b) => b.id === n.notebookId) : null; return nb?.spaceId ? spaces.find((s) => s.id === nb.spaceId)?.role ?? null : null;
}
/** Students: one name per line (blank lines ignored, repeats removed, at most 200). */
export const classList = (text: string): string[] => [...new Set(text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean))].slice(0, 200);
