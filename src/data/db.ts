import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Note, Notebook } from '../domain/types';

export interface MarginaliaDB extends DBSchema {
  notes: { key: string; value: Note; indexes: { state: string; notebookId: string; updatedAt: number } };
  notebooks: { key: string; value: Notebook };
  settings: { key: string; value: { key: string; value: unknown } };
  meta: { key: string; value: { key: string; value: unknown } };
}

export const DB_VERSION = 1;

export function openMarginalia(name = 'marginalia'): Promise<IDBPDatabase<MarginaliaDB>> {
  return openDB<MarginaliaDB>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const notes = db.createObjectStore('notes', { keyPath: 'id' });
        notes.createIndex('state', 'state');
        notes.createIndex('notebookId', 'notebookId');
        notes.createIndex('updatedAt', 'updatedAt');
        db.createObjectStore('notebooks', { keyPath: 'id' });
        db.createObjectStore('settings', { keyPath: 'key' });
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      // Future versions: add stores in `if (oldVersion < 2) { ... }` blocks, never edit the blocks above.
    },
  });
}
