// Connections: personal API tokens, email-in and webhooks (J02, J06). Node built-ins only.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { isIP } from 'node:net';

const sha = (s) => createHash('sha256').update(s).digest('hex');
export const TOKEN_MAX = 20, HOOK_MAX = 10, API_TEXT_MAX = 200_000;
export const SCOPES = ['inbox', 'read', 'write'];

/** True for addresses a webhook must never reach: loopback, private, link-local, carrier-grade NAT, multicast, unspecified, unique-local IPv6. */
export function isPrivateAddress(ip) {
  if (isIP(ip) === 6) {
    const l = ip.toLowerCase(); const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l); if (m) return isPrivateAddress(m[1]);
    const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(l); if (h) { const a = parseInt(h[1], 16), b = parseInt(h[2], 16); return isPrivateAddress(`${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`); }
    return l === '::' || l === '::1' || /^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith('ff');
  }
  const p = ip.split('.').map(Number); if (p.length !== 4 || p.some((n) => !(n >= 0 && n <= 255))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || a >= 224;
}
const allowPrivate = () => process.env.ALLOW_PRIVATE_WEBHOOKS === '1'; // tests only: a receiver on localhost

/** A resolver that refuses private addresses, used at send time so a name cannot be pointed inside the network after it was checked. */
const safeLookup = (host, opts, cb) => lookup(host, { all: true }, (err, addrs) => {
  if (err) return cb(err);
  const ok = addrs.filter((a) => allowPrivate() || !isPrivateAddress(a.address));
  if (!ok.length) return cb(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }));
  return opts?.all ? cb(null, ok) : cb(null, ok[0].address, ok[0].family);
});

export function checkHookUrl(raw) {
  let u; try { u = new URL(String(raw)); } catch { return 'That is not a web address.'; }
  if (String(raw).length > 500) return 'That address is too long.';
  if (u.protocol !== 'https:' && !(allowPrivate() && u.protocol === 'http:')) return 'Webhooks need an https:// address.';
  if (u.username || u.password) return 'Leave the user name and password out of the address.';
  if (isIP(u.hostname.replace(/^\[|\]$/g, '')) && !allowPrivate() && isPrivateAddress(u.hostname.replace(/^\[|\]$/g, ''))) return 'That address is on a private network.';
  if (!allowPrivate() && (u.hostname === 'localhost' || u.hostname.endsWith('.local') || u.hostname.endsWith('.internal'))) return 'That address is on a private network.';
  return null;
}

export function installConnect(store) {
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS api_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, scope TEXT NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER);
    CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens (user_id);
    CREATE TABLE IF NOT EXISTS hooks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, url TEXT NOT NULL, secret TEXT NOT NULL, created_at INTEGER NOT NULL, last_status INTEGER, failures INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS hooks_user ON hooks (user_id);
  `);
  const db = store.db;
  Object.assign(store, {
    tokensOf: (u) => db.prepare('SELECT id, name, scope, created_at, last_used FROM api_tokens WHERE user_id = ? ORDER BY created_at').all(u).map((r) => ({ id: r.id, name: r.name, scope: r.scope, created: r.created_at, lastUsed: r.last_used })),
    createToken(u, name, scope) {
      if (db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?').get(u).n >= TOKEN_MAX) return null;
      const secret = `mrg_${randomBytes(30).toString('base64url')}`; const id = randomBytes(9).toString('base64url'); const now = Date.now();
      db.prepare('INSERT INTO api_tokens (id, user_id, hash, name, scope, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, u, sha(secret), name, scope, now);
      return { token: secret, row: { id, name, scope, created: now, lastUsed: null } };
    },
    deleteToken: (u, id) => db.prepare('DELETE FROM api_tokens WHERE user_id = ? AND id = ?').run(u, id).changes > 0,
    tokenAuth(secret) { if (!secret || !secret.startsWith('mrg_')) return null; const r = db.prepare('SELECT id, user_id, scope FROM api_tokens WHERE hash = ?').get(sha(secret)); if (!r) return null; db.prepare('UPDATE api_tokens SET last_used = ? WHERE id = ?').run(Date.now(), r.id); return { id: r.id, userId: r.user_id, scope: r.scope }; },
    hooksOf: (u) => db.prepare('SELECT id, url, created_at, last_status, failures FROM hooks WHERE user_id = ? ORDER BY created_at').all(u).map((r) => ({ id: r.id, url: r.url, created: r.created_at, lastStatus: r.last_status, failures: r.failures })),
    createHook(u, url) {
      if (db.prepare('SELECT COUNT(*) AS n FROM hooks WHERE user_id = ?').get(u).n >= HOOK_MAX) return null;
      const id = randomBytes(9).toString('base64url'); const secret = randomBytes(24).toString('base64url'); const now = Date.now();
      db.prepare('INSERT INTO hooks (id, user_id, url, secret, created_at) VALUES (?, ?, ?, ?, ?)').run(id, u, url, secret, now);
      return { secret, row: { id, url, created: now, lastStatus: null, failures: 0 } };
    },
    deleteHook: (u, id) => db.prepare('DELETE FROM hooks WHERE user_id = ? AND id = ?').run(u, id).changes > 0,
    liveHooks: (u) => db.prepare('SELECT id, url, secret FROM hooks WHERE user_id = ? AND failures < 10').all(u),
    hookResult(id, status) { db.prepare('UPDATE hooks SET last_status = ?, failures = CASE WHEN ? BETWEEN 200 AND 299 THEN 0 ELSE failures + 1 END WHERE id = ?').run(status, status, id); },
    listNotes(u, { since = 0, limit = 50 } = {}) {
      return db.prepare("SELECT id, data FROM records WHERE user_id = ? AND coll = 'notes' AND deleted = 0 AND seq > ? ORDER BY seq LIMIT ?").all(u, since, limit).map((r) => { try { const d = JSON.parse(r.data); return d.state === 'trashed' || d.lock ? null : { id: d.id, title: String(d.title ?? ''), text: String(d.text ?? '').slice(0, 20_000), tags: d.tags ?? [], notebookId: d.notebookId ?? null, createdAt: d.createdAt, updatedAt: d.updatedAt }; } catch { return null; } }).filter(Boolean);
    },
    getNote(u, id) { const r = db.prepare("SELECT data FROM records WHERE user_id = ? AND coll = 'notes' AND id = ? AND deleted = 0").get(u, id); if (!r) return null; try { const d = JSON.parse(r.data); return d.lock ? null : { id: d.id, title: d.title, text: d.text, tags: d.tags ?? [], notebookId: d.notebookId ?? null, createdAt: d.createdAt, updatedAt: d.updatedAt, state: d.state }; } catch { return null; } },
  });
}

/** Builds a note record from plain text: one paragraph per line. */
export function noteRecord({ title, text, tags, source }) {
  const now = Date.now(); const id = `${now.toString(36).padStart(9, '0')}${randomBytes(9).toString('hex')}`.toUpperCase();
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '').slice(0, 5000));
  const content = lines.filter((l, i) => l || (lines[i - 1] && i < lines.length - 1)).map((l) => (l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph' }));
  const doc = { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
  return { id, schemaVersion: 1, title: String(title ?? '').slice(0, 300), doc, text: String(text ?? '').slice(0, 400_000), notebookId: null, tags: (tags ?? []).slice(0, 20).map((t) => String(t).slice(0, 60)), pinned: false, favorite: false, state: 'active', trashedAt: null, color: null, properties: { inlineTags: [], source }, createdAt: now, updatedAt: now, rev: 1, deviceId: 'api' };
}

/** Sends one signed notification to every working webhook of a user. Never throws, never waits for the receiver. */
export function fireHooks(store, userId, payload) {
  const hooks = store.liveHooks(userId); if (!hooks.length) return;
  const body = JSON.stringify({ event: 'note.changed', at: Date.now(), ...payload });
  for (const h of hooks) {
    let u; try { u = new URL(h.url); } catch { continue; }
    const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(u, { method: 'POST', lookup: safeLookup, timeout: 5000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-marginalia-signature': `sha256=${createHmac('sha256', h.secret).update(body).digest('hex')}`, 'user-agent': 'Marginalia-Webhook/1' } }, (res) => { res.resume(); store.hookResult(h.id, res.statusCode ?? 0); });
    req.on('timeout', () => req.destroy()); req.on('error', () => { try { store.hookResult(h.id, 0); } catch { /* database closed */ } });
    req.end(body);
  }
}
