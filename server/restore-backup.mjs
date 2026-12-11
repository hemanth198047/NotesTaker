// node server/restore-backup.mjs <account email> <backup.json or .json.gz>
// Puts the records and attachments from a backup back into an existing account on this server (sign up in the app first).
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SqliteStore } from './store.mjs';

export function restore(store, email, data) {
  if (data?.format !== 'marginalia-server-export' || data.v !== 1 || !Array.isArray(data.records)) throw new Error('This is not a Marginalia backup.');
  const row = store.db.prepare('SELECT id FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
  if (!row) throw new Error('No such account on this server. Sign up first.');
  const hasRecords = store.db.prepare('SELECT 1 FROM records WHERE user_id = ? LIMIT 1').get(row.id);
  if (hasRecords) throw new Error('That account already has data. Restore into an empty account.');
  let n = 0;
  store.db.exec('BEGIN IMMEDIATE');
  try {
    for (const r of data.records) {
      if (typeof r?.coll !== 'string' || typeof r.id !== 'string') continue;
      const seq = store.db.prepare('UPDATE counter SET seq = seq + 1 WHERE k = 1 RETURNING seq').get().seq;
      store.db.prepare('INSERT INTO records (user_id, coll, id, rev, deleted, data, seq) VALUES (?, ?, ?, ?, ?, ?, ?)').run(row.id, r.coll, r.id, Number(r.rev) || 1, r.deleted ? 1 : 0, r.data ? JSON.stringify(r.data) : null, seq); n++;
    }
    if (data.enc?.kid && data.enc.bundle) store.db.prepare('INSERT OR IGNORE INTO enc (user_id, kid, bundle, created_at) VALUES (?, ?, ?, ?)').run(row.id, data.enc.kid, JSON.stringify(data.enc.bundle), Date.now());
    for (const b of data.blobs ?? []) { const bytes = Buffer.from(String(b.b64 ?? ''), 'base64'); if (bytes.length && /^[0-9a-f]{64}$/.test(b.hash)) store.putBlob(row.id, b.hash, bytes); }
    store.db.exec('COMMIT');
  } catch (e) { store.db.exec('ROLLBACK'); throw e; }
  return n;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [email, file] = process.argv.slice(2);
  if (!email || !file) { console.error('Usage: node server/restore-backup.mjs <account email> <backup file>'); process.exit(2); }
  const raw = readFileSync(file); const text = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString('utf8');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const store = new SqliteStore(process.env.SYNC_DB ?? join(root, 'server', 'data', 'sync.sqlite'));
  try { console.log(`Restored ${restore(store, email, JSON.parse(text))} records.`); } catch (e) { console.error(e.message); process.exit(1); } finally { store.close(); }
}
