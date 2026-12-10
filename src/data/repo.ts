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
export type SyncColl = 'notes' | 'notebooks';
export interface SyncBase { rev: number; deleted: boolean; data: unknown }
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
  return {
    setSyncOn(on: boolean) { syncOn = on; },
    async getNote(id: string): Promise<Note | undefined> { const n = await db.get('notes', id); return n ? migrateNote(n) : undefined; },
    async getNotebook(id: string): Promise<Notebook | undefined> { return db.get('notebooks', id); },
    /** Marks every record dirty (first sign-in: the account gets everything this device has). */
    async markAllDirty() {
      const tx = db.transaction(['notes', 'notebooks', 'sync'], 'readwrite');
      for (const id of await tx.objectStore('notes').getAllKeys()) await mark(tx, 'notes', String(id));
      for (const id of await tx.objectStore('notebooks').getAllKeys()) await mark(tx, 'notebooks', String(id));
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
      /** Writes a record received from the server. Does not mark it dirty. Refuses (returns false) if the
       *  record was written locally since `expectedN` was read, so a keystroke is never overwritten. */
      async applyNote(n: Note | null, id: string, expectedN: number | null): Promise<boolean> {
        const tx = db.transaction(['notes', 'sync'], 'readwrite');
        const cur = ((await tx.objectStore('sync').get(dirtyKey('notes', id)))?.value as { n: number } | undefined)?.n ?? null;
        if (cur !== expectedN) { await tx.done; return false; }
        if (n) await tx.objectStore('notes').put(validateNote(n)); else await tx.objectStore('notes').delete(id);
        await tx.done; return true;
      },
      async applyNotebook(b: Notebook | null, id: string, expectedN: number | null): Promise<boolean> {
        const tx = db.transaction(['notebooks', 'sync'], 'readwrite');
        const cur = ((await tx.objectStore('sync').get(dirtyKey('notebooks', id)))?.value as { n: number } | undefined)?.n ?? null;
        if (cur !== expectedN) { await tx.done; return false; }
        if (b) await tx.objectStore('notebooks').put(b); else await tx.objectStore('notebooks').delete(id);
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
      await db.put('settings', { key, value });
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
      await db.put('cards', s);
    },
    async putCardStates(list: CardState[]) {
      const tx = db.transaction('cards', 'readwrite');
      await Promise.all([...list.map((s) => tx.store.put(s)), tx.done]);
    },
    async deleteCardStatesForNotes(noteIds: string[]) {
      const tx = db.transaction('cards', 'readwrite');
      for (const id of noteIds) await tx.store.delete(IDBKeyRange.bound(`${id}:`, `${id}:\uffff`));
      await tx.done;
    },
    async allReviews(): Promise<ReviewLog[]> {
      return db.getAll('revlog');
    },
    async addReview(r: ReviewLog) {
      await db.put('revlog', r);
    },
    async addReviews(list: ReviewLog[]) {
      const tx = db.transaction('revlog', 'readwrite');
      await Promise.all([...list.map((r) => tx.store.put(r)), tx.done]);
    },
    async deleteReviewsForNotes(noteIds: string[]) {
      const tx = db.transaction('revlog', 'readwrite');
      for (const id of noteIds) for (const k of await tx.store.index('cardId').getAllKeys(IDBKeyRange.bound(`${id}:`, `${id}:\uffff`))) await tx.store.delete(k);
      await tx.done;
    },
    async putFile(rec: FileMeta & { blob: Blob }) {
      await db.put('files', rec);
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
    async allFiles(): Promise<(FileMeta & { blob: Blob })[]> {
      return db.getAll('files');
    },
    async deleteFiles(ids: string[]) {
      const tx = db.transaction('files', 'readwrite');
      await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
    },
    async deleteFilesForNotes(noteIds: string[]) {
      const tx = db.transaction('files', 'readwrite');
      for (const nid of noteIds) for (const k of await tx.store.index('noteId').getAllKeys(nid)) await tx.store.delete(k);
      await tx.done;
    },
    close: () => db.close(),
  };
}

export type Repo = ReturnType<typeof createRepo>;

export async function openRepo(name?: string): Promise<Repo> {
  return createRepo(await openMarginalia(name));
}
