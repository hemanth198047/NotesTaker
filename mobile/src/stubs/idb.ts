/** The web app's IndexedDB helper. The phone stores data in SQLite (data/idbShim.ts), so this is never called. */
export const openDB = (): never => { throw new Error('IndexedDB is not used on the phone.'); };
export type DBSchema = Record<string, unknown>;
export type IDBPDatabase<_T = unknown> = unknown;
