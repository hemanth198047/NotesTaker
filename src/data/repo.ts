import type { IDBPDatabase } from 'idb';
import type { MarginaliaDB } from './db';
import { openMarginalia } from './db';
import type { Note, Notebook } from '../domain/types';
import { migrateNote } from '../domain/migrate';
import { validateNote } from '../domain/notes';
import type { Version } from '../domain/versions';
import type { CardState } from '../domain/srs';
import type { ReviewLog } from '../domain/stats';
import type { FileMeta } from '../domain/files';

/** The only module that talks to IndexedDB. Everything else goes through this. */
export type SyncColl = 'notes' | 'notebooks' | 'canvases' | 'propdefs' | 'queries' | 'cards' | 'revlog' | 'files';
export const SYNC_COLLS: SyncColl[] = ['notes', 'notebooks', 'canvases', 'propdefs', 'queries', 'cards', 'revlog', 'files'];
/** `scope` is the shared notebook the record lives in on the server; absent means the person's own space. */
export interface SyncBase { rev: number; deleted: boolean; data: unknown; scope?: string }
export interface SyncAccount { email: string; token: string; since: number }

export function createRepo(db: IDBPDatabase<MarginaliaDB>) {
  // While signed in to sync, every local write marks its record dirty in the same transaction, so a
  // crash can never leave a change unmarked. Writes made by the sync engine itself use `apply*`.
  let syncOn = false;
  const dirtyKey = (c: SyncColl, id: string) => `dirty/${c}/${id}`;
  async function mark(tx: { objectStore: (n: 'sync') => { get(k: string): Promise<{ value: unknown } | undefined>; put(v: { key: string; value: unknown }): Promise<unknown> } }, c: SyncColl, id: string) {
    const st = tx.objectStore('sync'); const prev = (await st.get(dirtyKey(c, id)))?.value as { n: number } | undefined;
    await st.put({ key: dirtyKey(c, id), value: { n: (prev?.n ?? 0) + 1 } });
  }
  type TxLike = Parameters<typeof mark>[0];
  const markMany = async (tx: TxLike, c: SyncColl, ids: Iterable<string>) => { for (const id of ids) await mark(tx, c, id); };
  /** Ids that have a base snapshot for a collection, i.e. were known to the server (so a deletion can be noticed). */
  const baseIds = async (tx: { objectStore: (n: 'sync') => { getAllKeys(r: IDBKeyRange): Promise<IDBValidKey[]> } }, c: SyncColl) =>
    (await tx.objectStore('sync').getAllKeys(IDBKeyRange.bound(`base/${c}/`, `base/${c}/\uffff`))).map((k) => String(k).slice(`base/${c}/`.length));
  return {
    setSyncOn(on: boolean) { syncOn = on; },
    async getNote(id: string): Promise<Note | undefined> { const n = await db.get('notes', id); return n ? migrateNote(n) : undefined; },
    async getNotebook(id: string): Promise<Notebook | undefined> { return db.get('notebooks', id); },
    /** Marks every record dirty (first sign-in: the account gets everything this device has). */
    async markAllDirty() {
      const tx = db.transaction(['notes', 'notebooks', 'cards', 'revlog', 'files', 'settings', 'sync'], 'readwrite');
      await markMany(tx, 'notes', (await tx.objectStore('notes').getAllKeys()).map(String));
      await markMany(tx, 'notebooks', (await tx.objectStore('notebooks').getAllKeys()).map(String));
      await markMany(tx, 'cards', (await tx.objectStore('cards').getAllKeys()).map(String));
      await markMany(tx, 'revlog', (await tx.objectStore('revlog').getAllKeys()).map(String));
      await markMany(tx, 'files', (await tx.objectStore('files').getAllKeys()).map(String));
      const ids = (await tx.objectStore('settings').get('canvasIds'))?.value as string[] | undefined;
      await markMany(tx, 'canvases', Array.isArray(ids) ? ids : []);
      const defs = (await tx.objectStore('settings').get('propdefs'))?.value as { defs?: { id: string }[] } | undefined;
      await markMany(tx, 'propdefs', (defs?.defs ?? []).map((d) => d.id));
      const qs = (await tx.objectStore('settings').get('savedQueries'))?.value as { id: string }[] | undefined;
      await markMany(tx, 'queries', (qs ?? []).map((q) => q.id));
      await tx.done;
    },
    sync: {
      async get<T>(key: string): Promise<T | undefined> { return (await db.get('sync', key))?.value as T | undefined; },
      async set(key: string, value: unknown) { await db.put('sync', { key, value }); },
      async del(key: string) { await db.delete('sync', key); },
      async dirty(): Promise<{ coll: SyncColl; id: string; n: number }[]> {
        const rows = await db.getAll('sync', IDBKeyRange.bound('dirty/', 'dirty/\uffff'));
        return rows.map((r) => { const [, coll, ...rest] = r.key.split('/'); return { coll: coll as SyncColl, id: rest.join('/'), n: (r.value as { n: number }).n }; });
      },
      async dirtyN(c: SyncColl, id: string): Promise<number | null> { return ((await db.get('sync', dirtyKey(c, id)))?.value as { n: number } | undefined)?.n ?? null; },
      /** Clears the mark only if nothing was written since `n` (a write during the request keeps it). */
      async clearDirty(c: SyncColl, id: string, n: number) {
        const tx = db.transaction('sync', 'readwrite'); const cur = (await tx.store.get(dirtyKey(c, id)))?.value as { n: number } | undefined;
        if (cur && cur.n === n) await tx.store.delete(dirtyKey(c, id)); await tx.done;
      },
      async dirtyForce(c: SyncColl, id: string) { const tx = db.transaction('sync', 'readwrite'); await mark(tx, c, id); await tx.done; },
      async base(c: SyncColl, id: string): Promise<SyncBase | undefined> { return (await db.get('sync', `base/${c}/${id}`))?.value as SyncBase | undefined; },
      async setBase(c: SyncColl, id: string, b: SyncBase) { await db.put('sync', { key: `base/${c}/${id}`, value: b }); },
      async clearAll() { await db.clear('sync'); },
      /** The current local copy of a synced record (files without their bytes), or undefined. */
      async getRec(c: SyncColl, id: string): Promise<unknown | undefined> {
        switch (c) {
          case 'notes': return db.get('notes', id).then((n) => (n ? migrateNote(n) : undefined));
          case 'notebooks': return db.get('notebooks', id);
          case 'canvases': return ((await db.get('settings', `canvas:${id}`))?.value as unknown) ?? undefined;
          case 'propdefs': return ((await db.get('settings', 'propdefs'))?.value as { defs?: { id: string }[] } | undefined)?.defs?.find((d) => d.id === id);
          case 'queries': return ((await db.get('settings', 'savedQueries'))?.value as { id: string }[] | undefined)?.find((q) => q.id === id);
          case 'cards': return db.get('cards', id);
          case 'revlog': return db.get('revlog', id);
          case 'files': { const f = await db.get('files', id); if (!f) return undefined; const { blob: _b, ...meta } = f; return meta; }
        }
      },
      async blobOf(id: string): Promise<Blob | undefined> { return (await db.get('files', id))?.blob; },
      /** Writes a record received from the server. Does not mark it dirty. Refuses (returns false) if the
       *  record was written locally since `expectedN` was read, so a keystroke is never overwritten. */
      async applyRec(c: SyncColl, id: string, rec: unknown | null, expectedN: number | null, blob?: Blob): Promise<boolean> {
        const stores = ['notes', 'notebooks', 'settings', 'cards', 'revlog', 'files', 'sync'] as const;
        const tx = db.transaction([...stores], 'readwrite');
        const cur = ((await tx.objectStore('sync').get(dirtyKey(c, id)))?.value as { n: number } | undefined)?.n ?? null;
        if (cur !== expectedN) { await tx.done; return false; }
        const st = tx.objectStore.bind(tx) as <N extends (typeof stores)[number]>(n: N) => ReturnType<typeof tx.objectStore<N>>;
        const putOrDel = async (store: 'notes' | 'notebooks' | 'cards' | 'revlog' | 'files', v: unknown) => { if (v) await (st(store) as unknown as { put(x: unknown): Promise<unknown> }).put(v); else await (st(store) as unknown as { delete(k: string): Promise<unknown> }).delete(id); };
        switch (c) {
          case 'notes': if (rec) await st('notes').put(validateNote(rec as Note)); else await st('notes').delete(id); break;
          case 'notebooks': case 'cards': case 'revlog': await putOrDel(c, rec); break;
          case 'files': {
            if (!rec) await st('files').delete(id);
            else { const blobNow = blob ?? (await st('files').get(id))?.blob; if (!blobNow) { await tx.done; return false; } await st('files').put({ ...(rec as FileMeta), blob: blobNow }); }
            break;
          }
          case 'canvases': {
            await st('settings').put({ key: `canvas:${id}`, value: rec });
            const ids = new Set<string>(((await st('settings').get('canvasIds'))?.value as string[] | undefined) ?? []);
            if (rec) ids.add(id); else ids.delete(id);
            await st('settings').put({ key: 'canvasIds', value: [...ids] });
            break;
          }
          case 'propdefs': {
            const cur2 = ((await st('settings').get('propdefs'))?.value as { defs?: { id: string }[]; updatedAt?: number } | undefined) ?? {};
            const defs = (cur2.defs ?? []).filter((d) => d.id !== id); if (rec) defs.push(rec as { id: string });
            await st('settings').put({ key: 'propdefs', value: { defs, updatedAt: Date.now() } });
            break;
          }
          case 'queries': {
            const list = (((await st('settings').get('savedQueries'))?.value as { id: string }[] | undefined) ?? []).filter((q) => q.id !== id); if (rec) list.push(rec as { id: string });
            await st('settings').put({ key: 'savedQueries', value: list });
            break;
          }
        }
        await tx.done; return true;
      },
    },
    async allNotes(): Promise<Note[]> {
      return (await db.getAll('notes')).map(migrateNote);
    },
    async putNote(n: Note) {
      const valid = validateNote(n);
      if (!syncOn) { await db.put('notes', valid); return; }
      const tx = db.transaction(['notes', 'sync'], 'readwrite'); await tx.objectStore('notes').put(valid); await mark(tx, 'notes', valid.id); await tx.done;
    },
    async putNotes(ns: Note[]) {
      const valid = ns.map(validateNote); // validate everything before writing anything
      const tx = db.transaction(['notes', 'sync'], 'readwrite');
      for (const n of valid) { await tx.objectStore('notes').put(n); if (syncOn) await mark(tx, 'notes', n.id); }
      await tx.done;
    },
    async deleteNote(id: string) {
      const tx = db.transaction(['notes', 'sync'], 'readwrite'); await tx.objectStore('notes').delete(id); if (syncOn) await mark(tx, 'notes', id); await tx.done;
    },
    async deleteNotes(ids: string[]) {
      const tx = db.transaction(['notes', 'sync'], 'readwrite');
      for (const id of ids) { await tx.objectStore('notes').delete(id); if (syncOn) await mark(tx, 'notes', id); }
      await tx.done;
    },
    async allNotebooks(): Promise<Notebook[]> {
      return (await db.getAll('notebooks')).sort((a, b) => a.sort - b.sort);
    },
    async putNotebook(b: Notebook) {
      const tx = db.transaction(['notebooks', 'sync'], 'readwrite'); await tx.objectStore('notebooks').put(b); if (syncOn) await mark(tx, 'notebooks', b.id); await tx.done;
    },
    async putNotebooks(bs: Notebook[]) {
      const tx = db.transaction(['notebooks', 'sync'], 'readwrite');
      for (const b of bs) { await tx.objectStore('notebooks').put(b); if (syncOn) await mark(tx, 'notebooks', b.id); }
      await tx.done;
    },
    async deleteNotebook(id: string) {
      const tx = db.transaction(['notebooks', 'sync'], 'readwrite'); await tx.objectStore('notebooks').delete(id); if (syncOn) await mark(tx, 'notebooks', id); await tx.done;
    },
    async getSetting<T>(key: string, fallback: T): Promise<T> {
      const r = await db.get('settings', key);
      return r ? (r.value as T) : fallback;
    },
    async setSetting(key: string, value: unknown) {
      if (!syncOn || !(key.startsWith('canvas:') || key === 'propdefs' || key === 'savedQueries')) { await db.put('settings', { key, value }); return; }
      const tx = db.transaction(['settings', 'sync'], 'readwrite');
      await tx.objectStore('settings').put({ key, value });
      if (key.startsWith('canvas:')) await mark(tx, 'canvases', key.slice(7));
      else {
        const c: SyncColl = key === 'propdefs' ? 'propdefs' : 'queries';
        const list = key === 'propdefs' ? (value as { defs?: { id: string }[] } | null)?.defs : (value as { id: string }[] | null);
        // every current item, and every item the server knows that is now gone (a deletion)
        await markMany(tx, c, new Set([...(Array.isArray(list) ? list.map((x) => x.id) : []), ...(await baseIds(tx, c))]));
      }
      await tx.done;
    },
    async getMeta<T>(key: string): Promise<T | undefined> {
      return (await db.get('meta', key))?.value as T | undefined;
    },
    async setMeta(key: string, value: unknown) {
      await db.put('meta', { key, value });
    },
    async putVersion(v: Version) {
      await db.put('versions', v);
    },
    /** Newest first. */
    async versionsFor(noteId: string): Promise<Version[]> {
      return (await db.getAllFromIndex('versions', 'noteId', noteId)).sort((a, b) => b.savedAt - a.savedAt);
    },
    async latestVersionAt(noteId: string): Promise<number | null> {
      const all = await db.getAllFromIndex('versions', 'noteId', noteId);
      return all.length ? Math.max(...all.map((v) => v.savedAt)) : null;
    },
    /** Light summary of every version, used for pruning and the storage figure. */
    async versionSummary(): Promise<{ id: string; noteId: string; savedAt: number; bytes: number }[]> {
      return (await db.getAll('versions')).map((v) => ({ id: v.id, noteId: v.noteId, savedAt: v.savedAt, bytes: JSON.stringify(v.doc).length + v.text.length + v.title.length }));
    },
    async deleteVersions(ids: string[]) {
      const tx = db.transaction('versions', 'readwrite');
      await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
    },
    async deleteVersionsForNotes(noteIds: string[]) {
      const tx = db.transaction('versions', 'readwrite');
      for (const nid of noteIds) {
        for (const k of await tx.store.index('noteId').getAllKeys(nid)) await tx.store.delete(k);
      }
      await tx.done;
    },
    async allCardStates(): Promise<CardState[]> {
      return db.getAll('cards');
    },
    async putCardState(s: CardState) {
      const tx = db.transaction(['cards', 'sync'], 'readwrite'); await tx.objectStore('cards').put(s); if (syncOn) await mark(tx, 'cards', s.id); await tx.done;
    },
    async putCardStates(list: CardState[]) {
      const tx = db.transaction(['cards', 'sync'], 'readwrite');
      for (const s of list) { await tx.objectStore('cards').put(s); if (syncOn) await mark(tx, 'cards', s.id); }
      await tx.done;
    },
    async deleteCardStatesForNotes(noteIds: string[]) {
      const tx = db.transaction(['cards', 'sync'], 'readwrite');
      for (const id of noteIds) {
        const range = IDBKeyRange.bound(`${id}:`, `${id}:\uffff`);
        if (syncOn) await markMany(tx, 'cards', (await tx.objectStore('cards').getAllKeys(range)).map(String));
        await tx.objectStore('cards').delete(range);
      }
      await tx.done;
    },
    async allReviews(): Promise<ReviewLog[]> {
      return db.getAll('revlog');
    },
    async addReview(r: ReviewLog) {
      const tx = db.transaction(['revlog', 'sync'], 'readwrite'); await tx.objectStore('revlog').put(r); if (syncOn) await mark(tx, 'revlog', r.id); await tx.done;
    },
    async addReviews(list: ReviewLog[]) {
      const tx = db.transaction(['revlog', 'sync'], 'readwrite');
      for (const r of list) { await tx.objectStore('revlog').put(r); if (syncOn) await mark(tx, 'revlog', r.id); }
      await tx.done;
    },
    async deleteReviewsForNotes(noteIds: string[]) {
      const tx = db.transaction(['revlog', 'sync'], 'readwrite');
      for (const id of noteIds) for (const k of await tx.objectStore('revlog').index('cardId').getAllKeys(IDBKeyRange.bound(`${id}:`, `${id}:\uffff`))) {
        await tx.objectStore('revlog').delete(k); if (syncOn) await mark(tx, 'revlog', String(k));
      }
      await tx.done;
    },
    async putFile(rec: FileMeta & { blob: Blob }) {
      const tx = db.transaction(['files', 'sync'], 'readwrite'); await tx.objectStore('files').put(rec); if (syncOn) await mark(tx, 'files', rec.id); await tx.done;
    },
    async getFile(id: string): Promise<(FileMeta & { blob: Blob }) | undefined> {
      return db.get('files', id);
    },
    /** Descriptions of every stored file, without keeping the bytes. */
    async allFileMetas(): Promise<FileMeta[]> {
      const out: FileMeta[] = [];
      const tx = db.transaction('files', 'readonly');
      for (let c = await tx.store.openCursor(); c; c = await c.continue()) { const { blob: _blob, ...meta } = c.value; out.push(meta); }
      return out;
    },
    async fileIdsOfNote(noteId: string): Promise<string[]> { return db.getAllKeysFromIndex('files', 'noteId', noteId) as unknown as Promise<string[]>; },
    async allFiles(): Promise<(FileMeta & { blob: Blob })[]> {
      return db.getAll('files');
    },
    async deleteFiles(ids: string[]) {
      const tx = db.transaction(['files', 'sync'], 'readwrite');
      for (const id of ids) { await tx.objectStore('files').delete(id); if (syncOn) await mark(tx, 'files', id); }
      await tx.done;
    },
    async deleteFilesForNotes(noteIds: string[]) {
      const tx = db.transaction(['files', 'sync'], 'readwrite');
      for (const nid of noteIds) for (const k of await tx.objectStore('files').index('noteId').getAllKeys(nid)) { await tx.objectStore('files').delete(k); if (syncOn) await mark(tx, 'files', String(k)); }
      await tx.done;
    },
    close: () => db.close(),
  };
}

export type Repo = ReturnType<typeof createRepo>;

export async function openRepo(name?: string): Promise<Repo> {
  return createRepo(await openMarginalia(name));
}
