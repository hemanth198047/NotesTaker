import * as SQLite from 'expo-sqlite';
import { createRepo, type Repo } from '../../src/data/repo';
import { openSqlStore, type SqlDb, type BlobCodec } from './data/idbShim';
import type { SyncDeps } from '../../src/sync/engine';
import { newId } from '../../src/domain/ids';
import { PhoneBlob, bytesOfBlob, phoneFetch } from './blobs';

/** expo-sqlite behind the small interface the storage adapter wants. */
const expoSql = (db: SQLite.SQLiteDatabase): SqlDb => ({
  run: async (sql, params = []) => { await db.runAsync(sql, params as SQLite.SQLiteBindValue[]); },
  all: async (sql, params = []) => (await db.getAllAsync(sql, params as SQLite.SQLiteBindValue[])) as Record<string, unknown>[],
});
/** React Native blobs cannot always be read as bytes directly; this goes through a FileReader-free path. */
const codec: BlobCodec = {
  toBytes: (b) => bytesOfBlob(b),
  fromBytes: (bytes, type) => new PhoneBlob(bytes, type),
};

let repoP: Promise<Repo> | null = null;
export const openPhoneRepo = (): Promise<Repo> => (repoP ??= (async () => {
  const db = await SQLite.openDatabaseAsync('notecary.db');
  await db.execAsync('PRAGMA journal_mode = WAL;');
  return createRepo((await openSqlStore(expoSql(db), codec)) as never);
})());

/** The sync engine needs the server address; on a phone it is typed in by the person (there is no "same origin"). */
export const makeDeps = (repo: Repo, base: string): SyncDeps => ({ repo, fetch: phoneFetch((i, o) => fetch(i, o)), base: base.replace(/\/+$/, ''), newId: () => newId() });
