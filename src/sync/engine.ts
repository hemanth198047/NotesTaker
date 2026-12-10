// The sync engine: pushes this device's dirty records, pulls everything newer, and merges.
// Transport is plain `fetch` to the same origin (`/api/sync`); all decisions are in merge.ts.
import type { Repo, SyncColl } from '../data/repo';
import type { Note, Notebook } from '../domain/types';
import { cleanNote, cleanNotebook } from './clean';
import { canon, mergeNote, mergeNotebook, type ActivityItem } from './merge';

export interface Applied { notes: string[]; notebooks: string[] }
export interface SyncDeps {
  repo: Repo;
  fetch: typeof fetch;
  base?: string;                 // '' for same origin
  newId: () => string;
  now?: () => number;
  onApplied?: (a: Applied) => void;
}
export interface SyncReport { pushed: number; pulled: number; conflicts: number; rounds: number }
export class SyncError extends Error {
  constructor(message: string, public kind: 'auth' | 'network' | 'server' | 'rate') { super(message); }
}

interface RemoteChange { coll: SyncColl; id: string; rev: number; deleted: boolean; data: unknown }
const ACTIVITY_CAP = 200;

export async function readActivity(repo: Repo): Promise<ActivityItem[]> { return (await repo.sync.get<ActivityItem[]>('activity')) ?? []; }
async function addActivity(deps: SyncDeps, items: Omit<ActivityItem, 'id' | 'at'>[]) {
  if (!items.length) return;
  const now = (deps.now ?? Date.now)();
  const cur = await readActivity(deps.repo);
  await deps.repo.sync.set('activity', [...items.map((i) => ({ ...i, id: deps.newId(), at: now })), ...cur].slice(0, ACTIVITY_CAP));
}

async function call(deps: SyncDeps, path: string, token: string | null, body: unknown) {
  let res: Response;
  try {
    res = await deps.fetch(`${deps.base ?? ''}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  } catch { throw new SyncError('Could not reach the sync server.', 'network'); }
  let json: Record<string, unknown> = {};
  try { json = await res.json(); } catch { /* not json */ }
  if (res.status === 401 && path === '/api/sync') throw new SyncError('Signed out: please sign in again.', 'auth');
  if (res.status === 429) throw new SyncError(String(json.error ?? 'Too many requests.'), 'rate');
  if (res.status === 404 && !json.error) throw new SyncError('There is no sync server at this address. Start it with “npm run server” and open the app from there.', 'server');
  if (!res.ok) throw new SyncError(String(json.error ?? `Server error (${res.status}).`), res.status >= 500 ? 'server' : 'auth');
  return json;
}

export async function signIn(deps: SyncDeps, mode: 'login' | 'register', email: string, password: string) {
  const j = await call(deps, mode === 'register' ? '/api/register' : '/api/login', null, { email, password });
  // Start from a clean slate for this account: everything on this device is offered to it (merged by id).
  await deps.repo.sync.clearAll();
  await deps.repo.sync.set('account', { email: String(j.email), token: String(j.token), since: (deps.now ?? Date.now)() });
  await deps.repo.sync.set('cursor', 0);
  deps.repo.setSyncOn(true);
  await deps.repo.markAllDirty();
}
export async function signOut(deps: SyncDeps) {
  const acc = await deps.repo.sync.get<{ token: string }>('account');
  if (acc) { try { await call(deps, '/api/logout', acc.token, {}); } catch { /* offline: the token simply expires from our side */ } }
  deps.repo.setSyncOn(false);
  await deps.repo.sync.clearAll();
}

/** The record without fields that change on every merge and carry no user content. */
const stable = (r: unknown) => { if (!r || typeof r !== 'object') return r; const { rev: _r, deviceId: _d, ...rest } = r as Record<string, unknown>; return rest; };
const getLocal = (repo: Repo, coll: SyncColl, id: string): Promise<Note | Notebook | undefined> => (coll === 'notes' ? repo.getNote(id) : repo.getNotebook(id));

export async function syncOnce(deps: SyncDeps): Promise<SyncReport> {
  const { repo } = deps;
  const acc = await repo.sync.get<{ token: string }>('account');
  if (!acc) throw new SyncError('Not signed in to sync.', 'auth');
  const report: SyncReport = { pushed: 0, pulled: 0, conflicts: 0, rounds: 0 };
  const applied: Applied = { notes: [], notebooks: [] };
  const touch = (coll: SyncColl, id: string) => { (coll === 'notes' ? applied.notes : applied.notebooks).push(id); };
  let cursor = (await repo.sync.get<number>('cursor')) ?? 0;

  for (let round = 0; round < 12; round++) {
    report.rounds++;
    // ---- gather what to send
    const sent: { coll: SyncColl; id: string; n: number; json: string; rec: Note | Notebook | null }[] = [];
    const changes: Record<string, unknown>[] = [];
    for (const d of (await repo.sync.dirty()).slice(0, 150)) {
      const base = await repo.sync.base(d.coll, d.id);
      const rec = await getLocal(repo, d.coll, d.id);
      if (!rec) {
        if (!base || base.deleted) { await repo.sync.clearDirty(d.coll, d.id, d.n); continue; } // never synced, or already deleted
        changes.push({ cid: deps.newId(), coll: d.coll, id: d.id, baseRev: base.rev, deleted: true });
        sent.push({ ...d, json: 'deleted', rec: null });
      } else {
        if (base && !base.deleted && canon(stable(base.data)) === canon(stable(rec))) { await repo.sync.clearDirty(d.coll, d.id, d.n); continue; } // nothing really changed
        changes.push({ cid: deps.newId(), coll: d.coll, id: d.id, baseRev: base?.rev ?? 0, deleted: false, data: rec });
        sent.push({ ...d, json: canon(rec), rec });
      }
    }
    const res = await call(deps, '/api/sync', acc.token, { cursor, changes });
    const results = (res.results as { cid: string; status: string; rev: number; current?: { rev: number; deleted: boolean; data: unknown } | null }[]) ?? [];
    const remote: RemoteChange[] = ((res.changes as RemoteChange[]) ?? []);

    // ---- results of our pushes
    let skipped = false;
    for (let i = 0; i < results.length; i++) {
      const r = results[i]; const s = sent[i];
      if (r.status === 'ok') {
        report.pushed++;
        await repo.sync.setBase(s.coll, s.id, { rev: r.rev, deleted: s.rec === null, data: s.rec }); // exactly what the server now holds
        await repo.sync.clearDirty(s.coll, s.id, s.n);
      } else if (r.current) {
        remote.push({ coll: s.coll, id: s.id, rev: r.current.rev, deleted: r.current.deleted, data: r.current.data });
      } else {
        await repo.sync.del(`base/${s.coll}/${s.id}`); // the server has no such record: push it as new next round
      }
    }

    // ---- merge what the server has
    remote.sort((a, b) => a.rev - b.rev);
    for (const c of remote) {
      const done = await processRemote(deps, c, touch, report);
      if (!done) skipped = true;
    }
    if (!skipped) { cursor = Math.max(cursor, Number(res.cursor ?? cursor)); await repo.sync.set('cursor', cursor); }
    if (skipped) continue;
    const more = res.more === true; const stillDirty = (await repo.sync.dirty()).length > 0;
    if (!more && !stillDirty) break;
  }
  if (applied.notes.length || applied.notebooks.length) deps.onApplied?.(applied);
  await repo.sync.set('lastSync', (deps.now ?? Date.now)());
  return report;
}

/** Returns false when the record changed locally while we were working on it; the caller retries. */
async function processRemote(deps: SyncDeps, c: RemoteChange, touch: (c: SyncColl, id: string) => void, report: SyncReport): Promise<boolean> {
  const { repo } = deps;
  const base = await repo.sync.base(c.coll, c.id);
  if (base && base.rev >= c.rev) return true; // already known (our own push, or seen before)
  const n = await repo.sync.dirtyN(c.coll, c.id);
  const local = await getLocal(repo, c.coll, c.id);
  const clean = c.deleted ? null : c.coll === 'notes' ? cleanNote(c.data) : cleanNotebook(c.data);
  const write = (rec: Note | Notebook | null) => (c.coll === 'notes' ? repo.sync.applyNote(rec as Note | null, c.id, n) : repo.sync.applyNotebook(rec as Notebook | null, c.id, n));
  const setBase = (deleted: boolean) => repo.sync.setBase(c.coll, c.id, { rev: c.rev, deleted, data: c.deleted ? null : (clean ?? null) });

  if (!c.deleted && !clean) { await repo.sync.setBase(c.coll, c.id, { rev: c.rev, deleted: false, data: null }); return true; } // unusable record: remember we saw it
  report.pulled++;

  // A note from another device gets a revision above ours, so every part of the app sees it as newer.
  const bumped = clean && c.coll === 'notes' ? ({ ...clean, rev: Math.max((local as Note | undefined)?.rev ?? 0, (clean as Note).rev) + 1 } as Note) : clean;
  if (n === null) { // nothing changed here: take the server's version as is
    if (!(await write(bumped))) return false;
    await setBase(c.deleted); touch(c.coll, c.id); return true;
  }
  // this device has unsynced changes to the same record
  if (c.deleted) {
    if (local) { // edit beats delete: keep ours and push it back
      await setBase(true); report.conflicts++;
      await addActivity(deps, [{ kind: 'delete-vs-edit', recId: c.id, title: titleOf(local), message: 'Deleted on another device but edited here. Kept your edited version.' }]);
      return true;
    }
    await setBase(true); await repo.sync.clearDirty(c.coll, c.id, n); return true; // both deleted
  }
  if (!local) { // deleted here, edited elsewhere: edit wins
    if (!(await write(bumped))) return false;
    await setBase(false); await repo.sync.clearDirty(c.coll, c.id, n); touch(c.coll, c.id); report.conflicts++;
    await addActivity(deps, [{ kind: 'delete-vs-edit', recId: c.id, title: titleOf(clean!), message: 'Deleted here but edited on another device. Kept the edited version.' }]);
    return true;
  }
  const baseData = base && !base.deleted ? base.data : null;
  if (c.coll === 'notes') {
    const m = mergeNote(baseData ? cleanNote(baseData) : null, local as Note, clean as Note, deps.newId);
    if (!(await write(m.merged))) return false;
    if (m.copy) { await repo.sync.applyNote(m.copy, m.copy.id, null); await repo.sync.dirtyForce('notes', m.copy.id); touch('notes', m.copy.id); }
    await setBase(false); touch('notes', c.id); report.conflicts += m.activity.length ? 1 : 0;
    await addActivity(deps, m.activity);
  } else {
    const m = mergeNotebook(baseData ? cleanNotebook(baseData) : null, local as Notebook, clean as Notebook);
    if (!(await write(m.merged))) return false;
    await setBase(false); touch('notebooks', c.id); report.conflicts += m.activity.length ? 1 : 0;
    await addActivity(deps, m.activity);
  }
  return true;
}
const titleOf = (r: Note | Notebook) => ('title' in r ? r.title : r.name) || 'Untitled';
