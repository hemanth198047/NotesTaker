/**
 * The same storage code as the web app, on the phone's SQLite.
 *
 * The web app keeps all data access in src/data/repo.ts, written against IndexedDB. Instead of rewriting that (and risking
 * different sync behaviour), the phone gives it this small IndexedDB-shaped adapter over SQLite. So the rules for dirty marks,
 * base snapshots, conflict handling and applying server changes are literally the same code on both sides.
 *
 * Only the IndexedDB calls repo.ts really makes are provided. Writes inside one "transaction" are applied one after another,
 * not as one atomic unit (SQLite still makes each statement durable).
 */
export interface SqlDb {
  run(sql: string, params?: unknown[]): Promise<void> | void;
  all(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]> | Record<string, unknown>[];
}
export interface BlobCodec { toBytes(b: Blob): Promise<Uint8Array>; fromBytes(bytes: Uint8Array, type: string): Blob }
export const webBlobCodec: BlobCodec = {
  toBytes: async (b) => new Uint8Array(await new Response(b).arrayBuffer()),
  fromBytes: (bytes, type) => new Blob([bytes as BlobPart], { type }),
};

const KEY_PATH: Record<string, string> = { notes: 'id', notebooks: 'id', cards: 'id', revlog: 'id', files: 'id', versions: 'id', settings: 'key', meta: 'key', sync: 'key' };
const INDEXES: Record<string, string[]> = { notes: ['state', 'notebookId', 'updatedAt'], versions: ['noteId', 'savedAt'], revlog: ['cardId', 'at'], files: ['noteId'] };
type Range = { lower: string; upper: string };
const isRange = (x: unknown): x is Range => !!x && typeof x === 'object' && 'lower' in x && 'upper' in x;

/** repo.ts calls `IDBKeyRange.bound(...)` as a global; the phone has none, so install a stand-in once. */
export function installKeyRange() {
  const g = globalThis as { IDBKeyRange?: unknown };
  if (!g.IDBKeyRange) g.IDBKeyRange = { bound: (lower: string, upper: string): Range => ({ lower, upper }) };
}

export async function openSqlStore(sql: SqlDb, codec: BlobCodec = webBlobCodec) {
  installKeyRange();
  await sql.run('CREATE TABLE IF NOT EXISTS kv (store TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, blob BLOB, PRIMARY KEY (store, key))');
  const keyOf = (store: string, v: Record<string, unknown>) => String(v[KEY_PATH[store]]);
  const rowToValue = async (store: string, r: Record<string, unknown>) => {
    const v = JSON.parse(String(r.value)) as Record<string, unknown>;
    if (store === 'files' && r.blob) v.blob = codec.fromBytes(r.blob as Uint8Array, String(v.mime ?? ''));
    return v;
  };
  const where = (store: string, range?: unknown): [string, unknown[]] => {
    if (range === undefined || range === null) return ['store = ?', [store]];
    if (isRange(range)) return ['store = ? AND key >= ? AND key <= ?', [store, range.lower, range.upper]];
    return ['store = ? AND key = ?', [store, String(range)]];
  };
  const api = {
    async get(store: string, key: string) { const r = await sql.all('SELECT value, blob FROM kv WHERE store = ? AND key = ?', [store, String(key)]); return r[0] ? rowToValue(store, r[0]) : undefined; },
    async put(store: string, v: Record<string, unknown>) {
      let blob: Uint8Array | null = null; let json = v;
      if (store === 'files' && v.blob instanceof Blob) { const { blob: b, ...rest } = v; blob = await codec.toBytes(b as Blob); json = rest; }
      else if (store === 'files') { const { blob: _b, ...rest } = v; json = rest; }
      await sql.run('INSERT INTO kv (store, key, value, blob) VALUES (?, ?, ?, ?) ON CONFLICT(store, key) DO UPDATE SET value = excluded.value, blob = excluded.blob', [store, keyOf(store, v), JSON.stringify(json), blob]);
    },
    async delete(store: string, key: unknown) { const [w, p] = where(store, key); await sql.run(`DELETE FROM kv WHERE ${w}`, p); },
    async clear(store: string) { await sql.run('DELETE FROM kv WHERE store = ?', [store]); },
    async getAll(store: string, range?: unknown) { const [w, p] = where(store, range); return Promise.all((await sql.all(`SELECT value, blob FROM kv WHERE ${w} ORDER BY key`, p)).map((r) => rowToValue(store, r))); },
    async getAllKeys(store: string, range?: unknown) { const [w, p] = where(store, range); return (await sql.all(`SELECT key FROM kv WHERE ${w} ORDER BY key`, p)).map((r) => String(r.key)); },
    async getAllFromIndex(store: string, index: string, value: unknown) {
      if (!INDEXES[store]?.includes(index)) throw new Error(`No index ${index} on ${store}`);
      return Promise.all((await sql.all(`SELECT value, blob FROM kv WHERE store = ? AND json_extract(value, '$.${index}') = ? ORDER BY key`, [store, value])).map((r) => rowToValue(store, r)));
    },
    async getAllKeysFromIndex(store: string, index: string, value: unknown) {
      if (!INDEXES[store]?.includes(index)) throw new Error(`No index ${index} on ${store}`);
      return (await sql.all(`SELECT key FROM kv WHERE store = ? AND json_extract(value, '$.${index}') = ? ORDER BY key`, [store, value])).map((r) => String(r.key));
    },
    async getAllKeysFromIndexRange(store: string, index: string, r: Range) {
      if (!INDEXES[store]?.includes(index)) throw new Error(`No index ${index} on ${store}`);
      return (await sql.all(`SELECT key FROM kv WHERE store = ? AND json_extract(value, '$.${index}') >= ? AND json_extract(value, '$.${index}') <= ? ORDER BY key`, [store, r.lower, r.upper])).map((x) => String(x.key));
    },
    close() { /* the app owns the connection */ },
    transaction(stores: string | string[], _mode?: string) {
      const list = Array.isArray(stores) ? stores : [stores];
      const objectStore = (store: string) => ({
        get: (k: string) => api.get(store, k),
        put: (v: Record<string, unknown>) => api.put(store, v),
        delete: (k: unknown) => api.delete(store, k),
        getAll: (r?: unknown) => api.getAll(store, r),
        getAllKeys: (r?: unknown) => api.getAllKeys(store, r),
        index: (name: string) => ({ getAllKeys: (value: unknown) => (isRange(value) ? api.getAllKeysFromIndexRange(store, name, value) : api.getAllKeysFromIndex(store, name, value)) as Promise<string[]>, getAll: (value: unknown) => api.getAllFromIndex(store, name, value) }),
        /** repo.ts walks files with a cursor to list them without keeping the bytes; here that is a plain list. */
        async openCursor() {
          const rows = await sql.all('SELECT value FROM kv WHERE store = ? ORDER BY key', [store]);
          const next = (i: number): unknown => (i >= rows.length ? null : { value: JSON.parse(String(rows[i].value)), continue: async () => next(i + 1) });
          return next(0);
        },
      });
      return { objectStore, store: objectStore(list[0]), done: Promise.resolve() };
    },
  };
  return api;
}
