// SyncStore: the storage behind the sync server. This is the SQLite adapter (node:sqlite, built into
// Node 22). Every query is scoped by user id. A Postgres adapter would implement the same methods.
import { DatabaseSync } from 'node:sqlite';
import { hashCode } from './mfa.mjs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');
export const COLLECTIONS = ['notes', 'notebooks', 'canvases', 'propdefs', 'queries', 'cards', 'revlog', 'files'];
export const SHARE_MAX_PER_USER = 100;
export const SPACE_MAX_OWNED = 20;
export const SPACE_MAX_MEMBERS = 50;
export const SPACE_COLLECTIONS = ['notes', 'notebooks', 'files'];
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
      CREATE TABLE IF NOT EXISTS shares (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, ct BLOB NOT NULL, pw TEXT, verifier TEXT, views INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS shares_user ON shares (user_id);
      CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS members (space_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner', 'edit', 'view')), joined_at INTEGER NOT NULL, PRIMARY KEY (space_id, user_id));
      CREATE INDEX IF NOT EXISTS members_user ON members (user_id);
      CREATE TABLE IF NOT EXISTS invites (hash TEXT PRIMARY KEY, space_id TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('edit', 'view')), expires_at INTEGER NOT NULL, uses_left INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS backup_prefs (user_id TEXT PRIMARY KEY, email TEXT NOT NULL, every_days INTEGER NOT NULL, last_at INTEGER NOT NULL DEFAULT 0, last_error TEXT);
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
    try { for (const sp of this.db.prepare('SELECT id FROM spaces WHERE owner_id = ?').all(userId)) this.dropSpace(sp.id); this.db.prepare('DELETE FROM members WHERE user_id = ?').run(userId); for (const t of ['backup_prefs', 'blobs', 'cids', 'records', 'sessions', 'enc', 'mfa', 'passkeys', 'shares', ...(this.tokensOf ? ['api_tokens', 'hooks', 'cal_feed', 'mail_alias', 'push_sub', 'push_due'] : [])]) this.db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId); this.db.prepare('DELETE FROM users WHERE id = ?').run(userId); this.db.exec('COMMIT'); }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return true;
  }

  // ---- shared notebooks. A space keeps its records under its own id, in the same table as a user's, so one set of rules serves both.
  newSeq() { return this.db.prepare('UPDATE counter SET seq = seq + 1 WHERE k = 1 RETURNING seq').get().seq; }
  roleOf(userId, spaceId) { return this.db.prepare('SELECT role FROM members WHERE space_id = ? AND user_id = ?').get(spaceId, userId)?.role ?? null; }
  canEdit(userId, spaceId) { const r = this.roleOf(userId, spaceId); return r === 'owner' || r === 'edit'; }
  createSpace(userId, name) {
    if (this.db.prepare('SELECT COUNT(*) AS n FROM spaces WHERE owner_id = ?').get(userId).n >= SPACE_MAX_OWNED) return null;
    const id = 's' + randomBytes(12).toString('hex'); const now = Date.now();
    this.db.prepare('INSERT INTO spaces (id, owner_id, name, created_at) VALUES (?, ?, ?, ?)').run(id, userId, name, now);
    this.db.prepare("INSERT INTO members (space_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)").run(id, userId, now);
    return id;
  }
  spacesOf(userId) {
    return this.db.prepare('SELECT s.id, s.name, m.role, (SELECT COUNT(*) FROM members x WHERE x.space_id = s.id) AS members FROM members m JOIN spaces s ON s.id = m.space_id WHERE m.user_id = ? ORDER BY s.created_at').all(userId).map((r) => ({ id: r.id, name: r.name, role: r.role, members: r.members }));
  }
  scopes(userId) { return [userId, ...this.db.prepare('SELECT space_id FROM members WHERE user_id = ?').all(userId).map((r) => r.space_id)]; }
  membersOf(spaceId) { return this.db.prepare('SELECT user_id, role, joined_at FROM members WHERE space_id = ? ORDER BY joined_at').all(spaceId).map((r) => ({ user: r.user_id, email: this.emailOf(r.user_id), role: r.role, joined: r.joined_at })); }
  /** An invite is a random token shown once; only its hash is kept. */
  createInvite(spaceId, role, days, uses) {
    const token = randomBytes(18).toString('base64url'); const now = Date.now();
    this.db.prepare('INSERT INTO invites (hash, space_id, role, expires_at, uses_left, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(sha(token), spaceId, role, now + days * 864e5, uses, now);
    return token;
  }
  redeemInvite(userId, token) {
    const inv = this.db.prepare('SELECT space_id, role, expires_at, uses_left FROM invites WHERE hash = ?').get(sha(String(token)));
    if (!inv || inv.expires_at < Date.now() || inv.uses_left < 1) return null;
    const sp = this.db.prepare('SELECT id, name FROM spaces WHERE id = ?').get(inv.space_id); if (!sp) return null;
    const had = this.roleOf(userId, sp.id);
    if (!had) {
      if (this.db.prepare('SELECT COUNT(*) AS n FROM members WHERE space_id = ?').get(sp.id).n >= SPACE_MAX_MEMBERS) return 'full';
      this.db.prepare('INSERT INTO members (space_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(sp.id, userId, inv.role, Date.now());
      this.db.prepare('UPDATE invites SET uses_left = uses_left - 1 WHERE hash = ?').run(sha(String(token)));
      this.resequence(sp.id); // the joiner's cursor is already past these records, so they are numbered again, in order, to be sent to everyone once more
    }
    return { id: sp.id, name: sp.name, role: had ?? inv.role };
  }
  resequence(spaceId) { for (const r of this.db.prepare('SELECT coll, id FROM records WHERE user_id = ? ORDER BY seq').all(spaceId)) this.db.prepare('UPDATE records SET seq = ? WHERE user_id = ? AND coll = ? AND id = ?').run(this.newSeq(), spaceId, r.coll, r.id); }
  setRole(spaceId, userId, role) { return this.db.prepare("UPDATE members SET role = ? WHERE space_id = ? AND user_id = ? AND role != 'owner'").run(role, spaceId, userId).changes === 1; }
  removeMember(spaceId, userId) { return this.db.prepare("DELETE FROM members WHERE space_id = ? AND user_id = ? AND role != 'owner'").run(spaceId, userId).changes === 1; }
  dropSpace(spaceId) { for (const t of ['records', 'cids']) this.db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(spaceId); this.db.prepare('DELETE FROM invites WHERE space_id = ?').run(spaceId); this.db.prepare('DELETE FROM members WHERE space_id = ?').run(spaceId); this.db.prepare('DELETE FROM spaces WHERE id = ?').run(spaceId); }
  hasRecord(scope, coll, id) { const r = this.db.prepare('SELECT deleted FROM records WHERE user_id = ? AND coll = ? AND id = ?').get(scope, coll, id); return !!r && !r.deleted; }

  // ---- share links: the server holds only ciphertext sealed in the browser with a key it never sees
  shareCount(userId) { return this.db.prepare('SELECT COUNT(*) AS n FROM shares WHERE user_id = ?').get(userId).n; }
  createShare(userId, ct, pw, verifier) {
    if (this.shareCount(userId) >= SHARE_MAX_PER_USER) return null;
    const id = randomBytes(16).toString('base64url'); const now = Date.now();
    this.db.prepare('INSERT INTO shares (id, user_id, ct, pw, verifier, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, userId, ct, pw ? JSON.stringify(pw) : null, verifier ? sha(verifier) : null, now, now);
    return id;
  }
  /** A password link keeps its password: the new snapshot must come with the same verifier, so visitors' password still opens it. */
  updateShare(userId, id, ct, verifier) {
    const r = this.db.prepare('SELECT verifier FROM shares WHERE id = ? AND user_id = ?').get(id, userId); if (!r) return 'none';
    if (r.verifier && !(typeof verifier === 'string' && timingSafeEqual(Buffer.from(sha(verifier), 'hex'), Buffer.from(r.verifier, 'hex')))) return 'password';
    this.db.prepare('UPDATE shares SET ct = ?, updated_at = ? WHERE id = ?').run(ct, Date.now(), id); return 'ok';
  }
  deleteShare(userId, id) { const r = this.db.prepare('DELETE FROM shares WHERE id = ? AND user_id = ?').run(id, userId).changes === 1; return r; }
  listShares(userId) { return this.db.prepare('SELECT id, pw IS NOT NULL AS locked, views, created_at, updated_at, length(ct) AS size FROM shares WHERE user_id = ? ORDER BY created_at DESC').all(userId).map((r) => ({ id: r.id, password: !!r.locked, views: r.views, created: r.created_at, updated: r.updated_at, size: r.size })); }
  /** What a visitor may learn before opening: only whether a password is needed and how to derive its key. */
  shareMeta(id) { const r = this.db.prepare('SELECT pw FROM shares WHERE id = ?').get(id); return r ? { password: !!r.pw, kdf: r.pw ? JSON.parse(r.pw) : null } : null; }
  /** Returns the ciphertext, or null when the share is gone or the password check fails. */
  openShare(id, verifier) {
    const r = this.db.prepare('SELECT ct, verifier FROM shares WHERE id = ?').get(id); if (!r) return null;
    if (r.verifier) { const got = Buffer.from(sha(String(verifier ?? '')), 'hex'); if (!timingSafeEqual(got, Buffer.from(r.verifier, 'hex'))) return null; }
    this.db.prepare('UPDATE shares SET views = views + 1 WHERE id = ?').run(id);
    return r.ct;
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

  // ---- account export and backups (K06, I07)
  /** Everything the server holds for one account, as stored (sealed, if the account is encrypted). Attachment bytes are listed, not included. */
  exportAll(userId) {
    const u = this.db.prepare('SELECT email, created_at FROM users WHERE id = ?').get(userId);
    const records = this.db.prepare('SELECT coll, id, rev, deleted, data FROM records WHERE user_id = ? ORDER BY seq').all(userId).map((r) => ({ coll: r.coll, id: r.id, rev: r.rev, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null }));
    const blobs = this.db.prepare('SELECT hash, size FROM blobs WHERE user_id = ?').all(userId);
    return { format: 'marginalia-server-export', v: 1, exportedAt: Date.now(), email: u?.email ?? null, createdAt: u?.created_at ?? null, enc: this.encOf(userId), records, blobs };
  }
  blobBytes(userId, hash) { return this.getBlob(userId, hash); }
  backupPrefs(userId) { const r = this.db.prepare('SELECT email, every_days, last_at, last_error FROM backup_prefs WHERE user_id = ?').get(userId); return r ? { email: r.email, everyDays: r.every_days, lastAt: r.last_at, lastError: r.last_error } : null; }
  setBackupPrefs(userId, email, everyDays) {
    this.db.prepare('INSERT INTO backup_prefs (user_id, email, every_days, last_at) VALUES (?, ?, ?, 0) ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, every_days = excluded.every_days').run(userId, email, everyDays);
  }
  clearBackupPrefs(userId) { this.db.prepare('DELETE FROM backup_prefs WHERE user_id = ?').run(userId); }
  markBackup(userId, at, error) { this.db.prepare('UPDATE backup_prefs SET last_at = ?, last_error = ? WHERE user_id = ?').run(at, error, userId); }
  dueBackups(now) { return this.db.prepare('SELECT user_id, email, every_days FROM backup_prefs WHERE last_at + every_days * 86400000 <= ?').all(now).map((r) => ({ userId: r.user_id, email: r.email, everyDays: r.every_days })); }
  /** A consistent copy of the whole database (every account) written to a new file. */
  snapshotTo(path) { this.db.exec(`VACUUM INTO '${String(path).replace(/'/g, "''")}'`); }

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
  /** Turns encryption off. The client sent everything readable only after this (it re-uploads), so sealed attachment bytes (unusable now) are dropped, and email backups, which only exist for sealed accounts, are stopped. */
  disableEnc(userId, kid) {
    const cur = this.encOf(userId); if (!cur || cur.kid !== kid) return false;
    this.db.exec('BEGIN IMMEDIATE');
    try { this.db.prepare('DELETE FROM enc WHERE user_id = ?').run(userId); this.db.prepare('DELETE FROM blobs WHERE user_id = ?').run(userId); this.db.prepare('DELETE FROM backup_prefs WHERE user_id = ?').run(userId); this.db.exec('COMMIT'); }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
    return true;
  }
  /** Replaces the wrapped key bundle for the same data key (new passphrase or new recovery key). The account password must be right and the client must name the bundle it is replacing, so two devices cannot overwrite each other unseen. */
  rewrapEnc(userId, kid, prev, bundle) {
    const cur = this.encOf(userId);
    if (!cur || cur.kid !== kid || JSON.stringify(cur.bundle) !== JSON.stringify(prev)) return false;
    this.db.prepare('UPDATE enc SET bundle = ? WHERE user_id = ?').run(JSON.stringify(bundle), userId); return true;
  }
  checkPassword(userId, password) {
    const u = this.db.prepare('SELECT salt, hash FROM users WHERE id = ?').get(userId);
    return !!u && typeof password === 'string' && timingSafeEqual(scryptSync(password, u.salt, 64), Buffer.from(u.hash, 'hex'));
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
    const seq = this.newSeq();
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
    const scopes = this.scopes(userId);
    const rows = this.db.prepare(`SELECT user_id, coll, id, rev, deleted, data, seq FROM records WHERE user_id IN (${scopes.map(() => '?').join(',')}) AND seq > ? ORDER BY seq LIMIT ?`).all(...scopes, cursor, limit + 1);
    const more = rows.length > limit; const use = more ? rows.slice(0, limit) : rows;
    return { changes: use.map((r) => ({ coll: r.coll, id: r.id, rev: r.rev, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null, seq: r.seq, ...(r.user_id !== userId ? { space: r.user_id } : {}) })), cursor: use.length ? use[use.length - 1].seq : cursor, more };
  }
  /** Every record of one user, as a canonical list (used by tests and by account export). */
  dump(userId) {
    return this.db.prepare('SELECT coll, id, rev, deleted, data FROM records WHERE user_id = ? ORDER BY coll, id').all(userId).map((r) => ({ ...r, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null }));
  }
}
