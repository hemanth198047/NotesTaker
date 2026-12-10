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
export function createRepo(db: IDBPDatabase<MarginaliaDB>) {
  return {
    async allNotes(): Promise<Note[]> {
      return (await db.getAll('notes')).map(migrateNote);
    },
    async putNote(n: Note) {
      await db.put('notes', validateNote(n));
    },
    async putNotes(ns: Note[]) {
      const valid = ns.map(validateNote); // validate everything before writing anything
      const tx = db.transaction('notes', 'readwrite');
      await Promise.all([...valid.map((n) => tx.store.put(n)), tx.done]);
    },
    async deleteNote(id: string) {
      await db.delete('notes', id);
    },
    async deleteNotes(ids: string[]) {
      const tx = db.transaction('notes', 'readwrite');
      await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
    },
    async allNotebooks(): Promise<Notebook[]> {
      return (await db.getAll('notebooks')).sort((a, b) => a.sort - b.sort);
    },
    async putNotebook(b: Notebook) {
      await db.put('notebooks', b);
    },
    async putNotebooks(bs: Notebook[]) {
      const tx = db.transaction('notebooks', 'readwrite');
      await Promise.all([...bs.map((b) => tx.store.put(b)), tx.done]);
    },
    async deleteNotebook(id: string) {
      await db.delete('notebooks', id);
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
