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
export const allowPrivate = () => process.env.ALLOW_PRIVATE_WEBHOOKS === '1'; // tests only: a receiver on localhost

/** A resolver that refuses private addresses, used at send time so a name cannot be pointed inside the network after it was checked. */
export const safeLookup = (host, opts, cb) => lookup(host, { all: true }, (err, addrs) => {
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
    CREATE TABLE IF NOT EXISTS cal_feed (user_id TEXT PRIMARY KEY, token TEXT UNIQUE NOT NULL, body TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS mail_alias (user_id TEXT PRIMARY KEY, alias TEXT UNIQUE NOT NULL, allow TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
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
    feedOf: (u) => { const r = db.prepare('SELECT token, updated_at, length(body) AS size FROM cal_feed WHERE user_id = ?').get(u); return r ? { token: r.token, updatedAt: r.updated_at, size: r.size } : null; },
    newFeed(u) { const token = randomBytes(24).toString('base64url'); db.prepare('INSERT INTO cal_feed (user_id, token, created_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET token = excluded.token, body = \'\', updated_at = 0, created_at = excluded.created_at').run(u, token, Date.now()); return token; },
    putFeed: (u, body) => db.prepare('UPDATE cal_feed SET body = ?, updated_at = ? WHERE user_id = ?').run(body, Date.now(), u).changes > 0,
    dropFeed: (u) => db.prepare('DELETE FROM cal_feed WHERE user_id = ?').run(u),
    feedByToken: (token) => db.prepare('SELECT body, updated_at FROM cal_feed WHERE token = ?').get(token) ?? null,
    aliasOf: (u) => { const r = db.prepare('SELECT alias, allow FROM mail_alias WHERE user_id = ?').get(u); return r ? { alias: r.alias, allow: r.allow ? r.allow.split(',') : [] } : null; },
    setAlias(u, alias) { db.prepare('INSERT INTO mail_alias (user_id, alias, created_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET alias = excluded.alias, created_at = excluded.created_at').run(u, alias, Date.now()); },
    setAllow: (u, list) => db.prepare('UPDATE mail_alias SET allow = ? WHERE user_id = ?').run(list.join(','), u),
    dropAlias: (u) => db.prepare('DELETE FROM mail_alias WHERE user_id = ?').run(u),
    userForAlias: (alias) => db.prepare('SELECT user_id, allow FROM mail_alias WHERE alias = ?').get(alias) ?? null,
    listNotes(u, { since = 0, limit = 50 } = {}) {
      return db.prepare("SELECT id, data FROM records WHERE user_id = ? AND coll = 'notes' AND deleted = 0 AND seq > ? ORDER BY seq LIMIT ?").all(u, since, limit).map((r) => { try { const d = JSON.parse(r.data); return d.state === 'trashed' || d.lock ? null : { id: d.id, title: String(d.title ?? ''), text: String(d.text ?? '').slice(0, 20_000), tags: d.tags ?? [], notebookId: d.notebookId ?? null, createdAt: d.createdAt, updatedAt: d.updatedAt }; } catch { return null; } }).filter(Boolean);
    },
    getNote(u, id) { const r = db.prepare("SELECT data FROM records WHERE user_id = ? AND coll = 'notes' AND id = ? AND deleted = 0").get(u, id); if (!r) return null; try { const d = JSON.parse(r.data); return d.lock ? null : { id: d.id, title: d.title, text: d.text, tags: d.tags ?? [], notebookId: d.notebookId ?? null, createdAt: d.createdAt, updatedAt: d.updatedAt, state: d.state }; } catch { return null; } },
  });
}

/** Builds a note record from plain text: one paragraph per line. */
/** A small Markdown subset (headings, bullet and numbered lists, quotes, links, bold and italic) to editor JSON, for clippers. Anything else stays text. */
export function markdownDoc(md) {
  const inline = (t) => {
    const out = []; let rest = String(t); const re = /\[([^\]]{1,300})\]\((https?:\/\/[^\s)]{1,1000})\)|\*\*([^*]{1,300})\*\*|_([^_]{1,300})_/;
    for (let m = re.exec(rest); m; m = re.exec(rest)) {
      if (m.index) out.push({ type: 'text', text: rest.slice(0, m.index) });
      if (m[1]) out.push({ type: 'text', text: m[1], marks: [{ type: 'link', attrs: { href: m[2] } }] }); else if (m[3]) out.push({ type: 'text', text: m[3], marks: [{ type: 'bold' }] }); else out.push({ type: 'text', text: m[4], marks: [{ type: 'italic' }] });
      rest = rest.slice(m.index + m[0].length);
    }
    if (rest) out.push({ type: 'text', text: rest }); return out;
  };
  const para = (t) => (t ? { type: 'paragraph', content: inline(t) } : { type: 'paragraph' });
  const blocks = []; let list = null;
  const flush = () => { if (list) { blocks.push(list); list = null; } };
  for (const line of String(md ?? '').replace(/\r\n?/g, '\n').split('\n').slice(0, 4000)) {
    const l = line.replace(/\s+$/, '').slice(0, 5000); let m;
    if ((m = /^(#{1,3})\s+(.+)$/.exec(l))) { flush(); blocks.push({ type: 'heading', attrs: { level: m[1].length }, content: inline(m[2]) }); }
    else if ((m = /^\s*[-*]\s+(.+)$/.exec(l))) { if (list?.type !== 'bulletList') { flush(); list = { type: 'bulletList', content: [] }; } list.content.push({ type: 'listItem', content: [para(m[1])] }); }
    else if ((m = /^\s*\d+[.)]\s+(.+)$/.exec(l))) { if (list?.type !== 'orderedList') { flush(); list = { type: 'orderedList', content: [] }; } list.content.push({ type: 'listItem', content: [para(m[1])] }); }
    else if ((m = /^>\s?(.*)$/.exec(l))) { flush(); blocks.push({ type: 'blockquote', content: [para(m[1])] }); }
    else if (!l) { flush(); }
    else { flush(); blocks.push(para(l)); }
  }
  flush(); return { type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] };
}

export function noteRecord({ title, text, tags, source, markdown }) {
  const now = Date.now(); const id = `${now.toString(36).padStart(9, '0')}${randomBytes(9).toString('hex')}`.toUpperCase();
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '').slice(0, 5000));
  const content = lines.filter((l, i) => l || (lines[i - 1] && i < lines.length - 1)).map((l) => (l ? { type: 'paragraph', content: [{ type: 'text', text: l }] } : { type: 'paragraph' }));
  let doc = { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
  let plain = String(text ?? '');
  if (markdown) { doc = markdownDoc(markdown); plain = String(markdown).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^#{1,3}\s+/gm, '').replace(/^\s*[-*>]\s+/gm, '').replace(/\*\*|_/g, ''); }
  return { id, schemaVersion: 1, title: String(title ?? '').slice(0, 300), doc, text: plain.slice(0, 400_000), notebookId: null, tags: (tags ?? []).slice(0, 20).map((t) => String(t).slice(0, 60)), pinned: false, favorite: false, state: 'active', trashedAt: null, color: null, properties: { inlineTags: [], source }, createdAt: now, updatedAt: now, rev: 1, deviceId: 'api' };
}

const IMAGE_MAX = 5 * 1024 * 1024;
/** Pictures sent with a note: [{name, data}] with base64 data. Only real PNG, JPEG or WebP bytes are kept, at most three, 5 MB each. Returns [{name, mime, bytes}]. */
export function checkImages(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const it of list.slice(0, 3)) {
    if (!it || typeof it.data !== 'string' || it.data.length > Math.ceil(IMAGE_MAX * 1.4)) continue;
    const bytes = Buffer.from(it.data.replace(/^data:[^,]*,/, ''), 'base64'); if (bytes.length < 12 || bytes.length > IMAGE_MAX) continue;
    const mime = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : null;
    if (!mime) continue;
    const ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp';
    out.push({ name: String(it.name ?? `screenshot.${ext}`).replace(/[^\w.\- ]/g, '').slice(0, 80) || `screenshot.${ext}`, mime, bytes });
  }
  return out;
}
/** Adds the pictures to a note record: one file record each plus an image block at the end of the note. Returns the file records and stores the bytes with putBlob. */
export function attachImages(store, userId, rec, images) {
  const files = [];
  for (const im of images) {
    const hash = createHash('sha256').update(im.bytes).digest('hex');
    if (store.putBlob(userId, hash, im.bytes) === 'quota') continue;
    const id = `${randomBytes(9).toString('hex')}`.toUpperCase();
    files.push({ id, noteId: rec.id, name: im.name, mime: im.mime, size: im.bytes.length, kind: 'image', createdAt: Date.now(), blobHash: hash });
    rec.doc.content.push({ type: 'image', attrs: { fileId: id, alt: im.name } });
  }
  return files;
}

export const isSlackHook = (url) => /^https:\/\/hooks\.slack\.com\/services\//.test(url);
/** The body for one webhook: signed JSON for most, a short {text} message for a Slack incoming webhook. */
export function hookBody(url, payload) {
  if (!isSlackHook(url)) return JSON.stringify({ event: 'note.changed', at: Date.now(), ...payload });
  const notes = payload.notes ?? [];
  return JSON.stringify({ text: `Marginalia: ${notes.slice(0, 5).map((n) => `${n.deleted ? 'deleted' : 'changed'} “${String(n.title || 'Untitled').replace(/[<>&]/g, ' ').slice(0, 80)}”`).join(', ')}${notes.length > 5 ? ` and ${notes.length - 5} more` : ''}` });
}

/** Sends one signed notification to every working webhook of a user. Never throws, never waits for the receiver. */
export function fireHooks(store, userId, payload) {
  const hooks = store.liveHooks(userId); if (!hooks.length) return;
  for (const h of hooks) {
    const body = hookBody(h.url, payload); // Slack incoming webhooks take {text} and no signature
    let u; try { u = new URL(h.url); } catch { continue; }
    const req = (u.protocol === 'https:' ? httpsRequest : httpRequest)(u, { method: 'POST', lookup: safeLookup, timeout: 5000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-marginalia-signature': `sha256=${createHmac('sha256', h.secret).update(body).digest('hex')}`, 'user-agent': 'Marginalia-Webhook/1' } }, (res) => { res.resume(); store.hookResult(h.id, res.statusCode ?? 0); });
    req.on('timeout', () => req.destroy()); req.on('error', () => { try { store.hookResult(h.id, 0); } catch { /* database closed */ } });
    req.end(body);
  }
}
