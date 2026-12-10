import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Note, Notebook } from '../domain/types';
import type { Version } from '../domain/versions';
import type { CardState } from '../domain/srs';
import type { ReviewLog } from '../domain/stats';
import type { FileMeta } from '../domain/files';

export interface MarginaliaDB extends DBSchema {
  notes: { key: string; value: Note; indexes: { state: string; notebookId: string; updatedAt: number } };
  notebooks: { key: string; value: Notebook };
  settings: { key: string; value: { key: string; value: unknown } };
  meta: { key: string; value: { key: string; value: unknown } };
  cards: { key: string; value: CardState };
  files: { key: string; value: FileMeta & { blob: Blob }; indexes: { noteId: string } };
  revlog: { key: string; value: ReviewLog; indexes: { cardId: string; at: number } };
  versions: { key: string; value: Version; indexes: { noteId: string; savedAt: number } };
  /** Sync bookkeeping: outbox marks (`dirty/<coll>/<id>`), base snapshots (`base/<coll>/<id>`), cursor, account, activity. */
  sync: { key: string; value: { key: string; value: unknown } };
}

export const DB_VERSION = 6;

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
      if (oldVersion < 2) {
        const versions = db.createObjectStore('versions', { keyPath: 'id' });
        versions.createIndex('noteId', 'noteId');
        versions.createIndex('savedAt', 'savedAt');
      }
      if (oldVersion < 3) {
        db.createObjectStore('cards', { keyPath: 'id' });
      }
      if (oldVersion < 4) {
        const log = db.createObjectStore('revlog', { keyPath: 'id' });
        log.createIndex('cardId', 'cardId');
        log.createIndex('at', 'at');
      }
      if (oldVersion < 5) {
        const files = db.createObjectStore('files', { keyPath: 'id' });
        files.createIndex('noteId', 'noteId');
      }
      if (oldVersion < 6) {
        db.createObjectStore('sync', { keyPath: 'key' });
      }
      // Future versions: add stores in `if (oldVersion < 2) { ... }` blocks, never edit the blocks above.
    },
  });
}
