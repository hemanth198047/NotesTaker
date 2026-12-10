import type { IDBPDatabase } from 'idb';
import type { MarginaliaDB } from './db';
import { openMarginalia } from './db';
import type { Note, Notebook } from '../domain/types';
import { migrateNote } from '../domain/migrate';
import { validateNote } from '../domain/notes';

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
    close: () => db.close(),
  };
}

export type Repo = ReturnType<typeof createRepo>;

export async function openRepo(name?: string): Promise<Repo> {
  return createRepo(await openMarginalia(name));
}
