// SyncStore: the storage behind the sync server. This is the SQLite adapter (node:sqlite, built into
// Node 22). Every query is scoped by user id. A Postgres adapter would implement the same methods.
import { DatabaseSync } from 'node:sqlite';
import { hashCode } from './mfa.mjs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');
export const COLLECTIONS = ['notes', 'notebooks', 'canvases', 'propdefs', 'queries', 'cards', 'revlog', 'files'];
export const BLOB_QUOTA = 512 * 1024 * 1024; // bytes of attachments per account

export class SqliteStore {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS counter (k INTEGER PRIMARY KEY CHECK (k = 1), seq INTEGER NOT NULL);
      INSERT OR IGNORE INTO counter (k, seq) VALUES (1, 0);
      CREATE TABLE IF NOT EXISTS records (
        user_id TEXT NOT NULL, coll TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL, data TEXT, seq INTEGER NOT NULL,
        PRIMARY KEY (user_id, coll, id));
      CREATE INDEX IF NOT EXISTS records_seq ON records (user_id, seq);
      CREATE TABLE IF NOT EXISTS blobs (user_id TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (user_id, hash));
      CREATE TABLE IF NOT EXISTS enc (user_id TEXT PRIMARY KEY, kid TEXT NOT NULL, bundle TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS mfa (user_id TEXT PRIMARY KEY, totp BLOB, pending BLOB, last_step INTEGER NOT NULL DEFAULT -1, recovery TEXT NOT NULL DEFAULT '[]');
      CREATE TABLE IF NOT EXISTS passkeys (user_id TEXT NOT NULL, cred_id TEXT NOT NULL, jwk TEXT NOT NULL, counter INTEGER NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, cred_id));
      CREATE TABLE IF NOT EXISTS cids (user_id TEXT NOT NULL, cid TEXT NOT NULL, coll TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, PRIMARY KEY (user_id, cid));
    `);
  }
  close() { this.db.close(); }

  // ---- accounts
  createUser(email, password) {
    const e = String(email).trim().toLowerCase();
    if (this.db.prepare('SELECT 1 FROM users WHERE email = ?').get(e)) return null;
    const id = 'u' + randomBytes(12).toString('hex'); const salt = randomBytes(16).toString('hex');
    this.db.prepare('INSERT INTO users (id, email, salt, hash, created_at) VALUES (?, ?, ?, ?, ?)').run(id, e, salt, scryptSync(password, salt, 64).toString('hex'), Date.now());
    return id;
  }
  checkLogin(email, password) {
    const u = this.db.prepare('SELECT id, salt, hash FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
    // Always hash, so a wrong email takes as long as a wrong password.
    const salt = u?.salt ?? '00'.repeat(16); const got = scryptSync(password, salt, 64); const want = Buffer.from(u?.hash ?? '00'.repeat(64), 'hex');
    return u && timingSafeEqual(got, want) ? u.id : null;
  }
  newSession(userId) {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, created_at) VALUES (?, ?, ?)').run(sha(token), userId, Date.now());
    return token;
  }
  userForToken(token) { return token ? this.db.prepare('SELECT user_id FROM sessions WHERE token_hash = ?').get(sha(token))?.user_id ?? null : null; }
  endSession(token) { this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token)); }

  /** Removes the account and everything stored for it. Returns false if the password is wrong. */
  deleteUser(userId, password) {
    const u = this.db.prepare('SELECT email, salt, hash FROM users WHERE id = ?').get(userId);
    if (!u || !timingSafeEqual(scryptSync(password, u.salt, 64), Buffer.from(u.hash, 'hex'))) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try { for (const t of ['blobs', 'cids', 'records', 'sessions', 'enc', 'mfa', 'passkeys']) this.db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId); this.db.prepare('DELETE FROM users WHERE id = ?').run(userId); this.db.exec('COMMIT'); }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return true;
  }

  // ---- two-step sign-in
  emailOf(userId) { return this.db.prepare('SELECT email FROM users WHERE id = ?').get(userId)?.email ?? null; }
  checkPassword(userId, password) { const u = this.db.prepare('SELECT salt, hash FROM users WHERE id = ?').get(userId); return !!u && timingSafeEqual(scryptSync(password, u.salt, 64), Buffer.from(u.hash, 'hex')); }
  mfaRow(userId) { return this.db.prepare('SELECT totp, pending, last_step, recovery FROM mfa WHERE user_id = ?').get(userId) ?? null; }
  passkeys(userId) { return this.db.prepare('SELECT cred_id, jwk, counter, name, created_at FROM passkeys WHERE user_id = ? ORDER BY created_at').all(userId); }
  mfaStatus(userId) { const r = this.mfaRow(userId); const pk = this.passkeys(userId); return { totp: !!r?.totp, passkeys: pk.map((p) => ({ id: p.cred_id, name: p.name, created: p.created_at })), recoveryLeft: r?.totp || pk.length ? JSON.parse(r?.recovery ?? '[]').length : 0 }; }
  mfaOn(userId) { const s = this.mfaStatus(userId); return s.totp || s.passkeys.length > 0; }
  setPending(userId, secret) { this.db.prepare('INSERT INTO mfa (user_id, pending) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET pending = excluded.pending').run(userId, secret); }
  /** Moves the pending TOTP secret into use. Creates recovery codes the first time two-step is switched on. */
  confirmTotp(userId, step, newCodes) {
    const r = this.mfaRow(userId); if (!r?.pending) return false;
    const rec = newCodes && !this.mfaOn(userId) ? JSON.stringify(newCodes.map(hashCode)) : r.recovery;
    this.db.prepare('UPDATE mfa SET totp = pending, pending = NULL, last_step = ?, recovery = ? WHERE user_id = ?').run(step, rec, userId); return true;
  }
  setLastStep(userId, step) { this.db.prepare('UPDATE mfa SET last_step = ? WHERE user_id = ?').run(step, userId); }
  disableTotp(userId) { this.db.prepare('UPDATE mfa SET totp = NULL, pending = NULL WHERE user_id = ?').run(userId); if (!this.mfaOn(userId)) this.db.prepare("UPDATE mfa SET recovery = '[]' WHERE user_id = ?").run(userId); }
  setRecovery(userId, codes) { this.db.prepare('INSERT INTO mfa (user_id, recovery) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET recovery = excluded.recovery').run(userId, JSON.stringify(codes.map(hashCode))); }
  useRecovery(userId, code) {
    const r = this.mfaRow(userId); if (!r) return false; const list = JSON.parse(r.recovery); const h = hashCode(code); const i = list.indexOf(h); if (i < 0) return false;
    list.splice(i, 1); this.db.prepare('UPDATE mfa SET recovery = ? WHERE user_id = ?').run(JSON.stringify(list), userId); return true;
  }
  addPasskey(userId, credId, jwk, counter, name) { this.db.prepare('INSERT OR REPLACE INTO passkeys (user_id, cred_id, jwk, counter, name, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, credId, JSON.stringify(jwk), counter, name, Date.now()); }
  deletePasskey(userId, credId) { this.db.prepare('DELETE FROM passkeys WHERE user_id = ? AND cred_id = ?').run(userId, credId); if (!this.mfaOn(userId)) this.db.prepare("UPDATE mfa SET recovery = '[]' WHERE user_id = ?").run(userId); }
  setPasskeyCounter(userId, credId, n) { this.db.prepare('UPDATE passkeys SET counter = ? WHERE user_id = ? AND cred_id = ?').run(n, userId, credId); }

  // ---- end-to-end encryption. The server only keeps the wrapped key bundle (opaque to it) and a fingerprint.
  encOf(userId) { const r = this.db.prepare('SELECT kid, bundle FROM enc WHERE user_id = ?').get(userId); return r ? { kid: r.kid, bundle: JSON.parse(r.bundle) } : null; }
  /** Turns encryption on. Plaintext attachment bytes are deleted, and free pages are wiped so old readable text does not linger in the file. */
  enableEnc(userId, kid, bundle) {
    if (this.encOf(userId)) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try { this.db.prepare('INSERT INTO enc (user_id, kid, bundle, created_at) VALUES (?, ?, ?, ?)').run(userId, kid, JSON.stringify(bundle), Date.now()); this.db.prepare('DELETE FROM blobs WHERE user_id = ?').run(userId); this.db.exec('COMMIT'); }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return true;
  }
  /** Run after the client has re-sent everything encrypted: removes the readable leftovers from the database file and its log. */
  scrub() { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);'); }
  /** Deletes attachment bytes that no record refers to any more. The client says which addresses it still uses. */
  keepBlobs(userId, keep) {
    const have = this.db.prepare('SELECT hash FROM blobs WHERE user_id = ?').all(userId).map((r) => r.hash); const k = new Set(keep);
    for (const h of have) if (!k.has(h)) this.db.prepare('DELETE FROM blobs WHERE user_id = ? AND hash = ?').run(userId, h);
  }

  // ---- attachment bytes, stored by SHA-256 so identical files are kept once
  blobUsed(userId) { return this.db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM blobs WHERE user_id = ?').get(userId).n; }
  putBlob(userId, hash, bytes) {
    if (this.db.prepare('SELECT 1 FROM blobs WHERE user_id = ? AND hash = ?').get(userId, hash)) return 'exists';
    if (this.blobUsed(userId) + bytes.length > BLOB_QUOTA) return 'quota';
    this.db.prepare('INSERT INTO blobs (user_id, hash, size, data) VALUES (?, ?, ?, ?)').run(userId, hash, bytes.length, bytes);
    return 'stored';
  }
  getBlob(userId, hash) { return this.db.prepare('SELECT data FROM blobs WHERE user_id = ? AND hash = ?').get(userId, hash)?.data ?? null; }
  missingBlobs(userId, hashes) { return hashes.filter((h) => !this.db.prepare('SELECT 1 FROM blobs WHERE user_id = ? AND hash = ?').get(userId, h)); }

  // ---- sync
  /** Applies one change. Idempotent on cid. Returns { status: 'ok' | 'conflict', rev, current? }. */
  applyChange(userId, ch) {
    const seen = this.db.prepare('SELECT rev FROM cids WHERE user_id = ? AND cid = ?').get(userId, ch.cid);
    if (seen) return { status: 'ok', rev: seen.rev, duplicate: true };
    const cur = this.db.prepare('SELECT rev, deleted, data FROM records WHERE user_id = ? AND coll = ? AND id = ?').get(userId, ch.coll, ch.id);
    const curRev = cur?.rev ?? 0;
    if (ch.baseRev !== curRev) return { status: 'conflict', rev: curRev, current: cur ? { rev: cur.rev, deleted: !!cur.deleted, data: cur.data ? JSON.parse(cur.data) : null } : null };
    const rev = curRev + 1;
    const seq = this.db.prepare('UPDATE counter SET seq = seq + 1 WHERE k = 1 RETURNING seq').get().seq;
    this.db.prepare('INSERT INTO records (user_id, coll, id, rev, deleted, data, seq) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, coll, id) DO UPDATE SET rev = excluded.rev, deleted = excluded.deleted, data = excluded.data, seq = excluded.seq')
      .run(userId, ch.coll, ch.id, rev, ch.deleted ? 1 : 0, ch.deleted ? null : JSON.stringify(ch.data), seq);
    this.db.prepare('INSERT INTO cids (user_id, cid, coll, id, rev) VALUES (?, ?, ?, ?, ?)').run(userId, ch.cid, ch.coll, ch.id, rev);
    return { status: 'ok', rev };
  }
  /** Applies a batch atomically per change, so a crash leaves each change either fully applied or not. */
  applyChanges(userId, list) {
    return list.map((ch) => { this.db.exec('BEGIN IMMEDIATE'); try { const r = this.applyChange(userId, ch); this.db.exec('COMMIT'); return { cid: ch.cid, ...r }; } catch (e) { this.db.exec('ROLLBACK'); throw e; } });
  }
  /** The latest state of every record changed after the cursor (at most `limit`), oldest first. */
  changesSince(userId, cursor, limit = 200) {
    const rows = this.db.prepare('SELECT coll, id, rev, deleted, data, seq FROM records WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?').all(userId, cursor, limit + 1);
    const more = rows.length > limit; const use = more ? rows.slice(0, limit) : rows;
    return { changes: use.map((r) => ({ coll: r.coll, id: r.id, rev: r.rev, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null, seq: r.seq })), cursor: use.length ? use[use.length - 1].seq : cursor, more };
  }
  /** Every record of one user, as a canonical list (used by tests and by account export). */
  dump(userId) {
    return this.db.prepare('SELECT coll, id, rev, deleted, data FROM records WHERE user_id = ? ORDER BY coll, id').all(userId).map((r) => ({ ...r, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null }));
  }
}
