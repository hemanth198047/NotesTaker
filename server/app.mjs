// The sync server: one origin that serves the built app (dist/) and the /api. Node built-ins only.
import { createServer } from 'node:http';
import { attachLive } from './live.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, sep } from 'node:path';
import { COLLECTIONS, SHARE_MAX_PER_USER, SPACE_COLLECTIONS } from './store.mjs';
import { aiConfig, buildPrompt, callProvider, extractJson } from './ai.mjs';
import { installPush, cleanSchedule, checkEndpoint } from './webpush.mjs';
import { installConnect, noteRecord, checkImages, attachImages, fireHooks, checkHookUrl, SCOPES, API_TEXT_MAX } from './connect.mjs';
import { newAlias } from './inbound.mjs';
import { checkTotp, newTotpSecret, otpauth, base32, newRecoveryCodes, newChallenge, verifyRegistration, verifyAssertion } from './mfa.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.txt': 'text/plain', '.map': 'application/json', '.gz': 'application/gzip' };
const ID_RE = /^[0-9A-Za-z_.:-]{3,128}$/;
const PLUGIN_HEADERS = { 'content-security-policy': "default-src 'none'; script-src 'self' 'unsafe-eval'; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'", 'x-content-type-options': 'nosniff' };
const VIEWER_HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-robots-tag': 'noindex, nofollow, noarchive', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
};
const SPACE_ID = /^s[0-9a-f]{24}$/;
const SHARE_ID = /^[0-9A-Za-z_-]{22}$/;
const SHARE_MAX = 3 * 1024 * 1024;
const HASH_RE = /^[0-9a-f]{64}$/;
export const LIMITS = { body: 16 * 1024 * 1024, blob: 52 * 1024 * 1024, record: 6 * 1024 * 1024, batch: 200, page: 200 };

import { validAddress } from './mail.mjs';
import { sendUserBackup } from './backup.mjs';

class Limiter {
  constructor(max, windowMs) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }
  take(key, now = Date.now()) {
    const h = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (h.length >= this.max) { this.hits.set(key, h); return false; }
    h.push(now); this.hits.set(key, h); if (this.hits.size > 5000) this.hits.clear(); return true;
  }
}

const json = (res, status, body, extra = {}) => { const s = JSON.stringify(body); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra }); res.end(s); };

function readRaw(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    let over = false;
    req.on('data', (c) => { size += c.length; if (over) return; if (size > max) { over = true; parts.length = 0; } else parts.push(c); }); // keep reading and drop the bytes, so the client receives our answer instead of a reset
    req.on('end', () => (over ? reject(Object.assign(new Error('too large'), { status: 413 })) : resolve(Buffer.concat(parts))));
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on('data', (c) => { size += c.length; if (size > LIMITS.body) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); } });
    req.on('error', reject);
  });
}

/** Checks one pushed change. Returns an error string or null. */
export function checkChange(ch, enc = null) {
  if (!ch || typeof ch !== 'object') return 'not an object';
  if (typeof ch.cid !== 'string' || !ID_RE.test(ch.cid)) return 'bad cid';
  if (!COLLECTIONS.includes(ch.coll)) return 'bad collection';
  if (typeof ch.id !== 'string' || !ID_RE.test(ch.id)) return 'bad id';
  if (!Number.isInteger(ch.baseRev) || ch.baseRev < 0) return 'bad baseRev';
  if (ch.space !== undefined && (typeof ch.space !== 'string' || !SPACE_ID.test(ch.space) || !SPACE_COLLECTIONS.includes(ch.coll))) return 'bad space';
  if (!ch.deleted) {
    if (!ch.data || typeof ch.data !== 'object' || Array.isArray(ch.data)) return 'bad data';
    if (ch.data.id !== ch.id) return 'data id mismatch';
    // once an account is encrypted the server takes only ciphertext made with that account's key
    if (enc) { const e = ch.data.enc; if (!e || typeof e !== 'object' || e.kid !== enc.kid || typeof e.iv !== 'string' || typeof e.ct !== 'string') return 'readable data is not accepted: this account is end-to-end encrypted'; }
    if (JSON.stringify(ch.data).length > LIMITS.record) return 'record too large';
  }
  return null;
}

export function createApp({ store, distDir, rate = { auth: 20, sync: 600 }, mail = null, publishHosts = [], inbound = null }) {
  const PUBLISH = new Set(publishHosts.map((h) => String(h).toLowerCase().trim()).filter(Boolean));
  const publishOrigin = PUBLISH.size ? `https://${[...PUBLISH][0]}` : null;
  /** who has which note open, in memory only: space -> note -> user -> last seen */
  const presence = new Map();
  installConnect(store); installPush(store); const apiLimit = new Limiter(60, 60_000); const hookLimit = new Limiter(30, 60_000); const aiLimit = new Limiter(20, 60_000); const aiDay = new Map();
  const authLimit = new Limiter(rate.auth, 60_000); const syncLimit = new Limiter(rate.sync, 60_000); const scrubLimit = new Limiter(3, 60_000); const shareMake = new Limiter(30, 3_600_000); const shareRead = new Limiter(120, 60_000); const shareGuess = new Limiter(8, 60_000);
  const bearer = (req) => { const m = /^Bearer\s+([\w-]{20,100})$/.exec(req.headers.authorization ?? ''); return m ? m[1] : null; };

  const tickets = new Map(); const regChallenges = new Map();
  const hostOf = (req) => String(req.headers.host ?? 'localhost');
  const rpIdOf = (req) => hostOf(req).replace(/:\d+$/, '');
  const originOf = (req) => process.env.PUBLIC_ORIGIN || `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${hostOf(req)}`;

  /** Share links the signed-in owner manages. A user can only see and change their own. */
  async function shareApi(req, res, url) {
    const userId = store.userForToken(bearer(req)); if (!userId) return json(res, 401, { error: 'Not signed in.' });
    const b = await readBody(req); const sub = url.pathname.slice('/api/share/'.length);
    const sealed = (v) => { if (typeof v !== 'string' || v.length > SHARE_MAX || v.length < 20) return null; try { const e = JSON.parse(v); return e && e.v === 1 && typeof e.iv === 'string' && typeof e.ct === 'string' && Object.keys(e).length === 3 ? Buffer.from(v, 'utf8') : null; } catch { return null; } };
    if (sub === 'list') return json(res, 200, { shares: store.listShares(userId) });
    if (sub === 'create' || sub === 'update') {
      const ct = sealed(b.ct); if (!ct) return json(res, 400, { error: 'That snapshot is not valid or is too large.' });
      if (sub === 'update') { const r = store.updateShare(userId, String(b.id), ct, typeof b.verifier === 'string' ? b.verifier.slice(0, 200) : ''); return r === 'ok' ? json(res, 200, { ok: true }) : r === 'password' ? json(res, 403, { error: 'That is not the password this link was made with.' }) : json(res, 404, { error: 'No such link.' }); }
      let pw = null, verifier = null;
      if (b.pw !== undefined) {
        const k = b.pw;
        if (!k || typeof k.salt !== 'string' || k.salt.length > 64 || !Number.isInteger(k.m) || k.m < 8192 || k.m > 65536 || !Number.isInteger(k.t) || k.t < 1 || k.t > 6 || k.p !== 1 || typeof b.verifier !== 'string' || b.verifier.length < 20 || b.verifier.length > 100) return json(res, 400, { error: 'Bad password settings.' });
        pw = { salt: k.salt, m: k.m, t: k.t, p: 1 }; verifier = b.verifier;
      }
      if (!shareMake.take(userId)) return json(res, 429, { error: 'You are creating links too fast. Try again later.' });
      const id = store.createShare(userId, ct, pw, verifier);
      return id ? json(res, 200, { id }) : json(res, 409, { error: `You can have up to ${SHARE_MAX_PER_USER} links. Turn some off first.` });
    }
    if (sub === 'delete') return store.deleteShare(userId, String(b.id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No such link.' });
    return json(res, 404, { error: 'No such endpoint.' });
  }

  /** Shared notebooks: create, invite, join, change roles, leave. Roles are checked here and again on every sync. */
  async function spacesApi(req, res, url, userId) {
    const b = await readBody(req); const sub = url.pathname.slice('/api/spaces/'.length);
    const sid = typeof b.id === 'string' && SPACE_ID.test(b.id) ? b.id : null;
    const isOwner = () => !!sid && store.roleOf(userId, sid) === 'owner';
    if (sub !== 'list' && store.encOf(userId)) return json(res, 409, { error: 'Shared notebooks are not available on an end-to-end encrypted account yet: the server would have to read them.' });
    if (sub === 'list') return json(res, 200, { spaces: store.spacesOf(userId) });
    if (sub === 'create') {
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 120) : ''; if (!name) return json(res, 400, { error: 'Give it a name.' });
      const id = store.createSpace(userId, name); return id ? json(res, 200, { id }) : json(res, 409, { error: 'You own as many shared notebooks as this server allows.' });
    }
    if (sub === 'join') {
      if (!authLimit.take(req.socket.remoteAddress ?? 'x')) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      store.db.exec('BEGIN IMMEDIATE'); let r; try { r = store.redeemInvite(userId, typeof b.token === 'string' ? b.token.slice(0, 100) : ''); store.db.exec('COMMIT'); } catch (e) { store.db.exec('ROLLBACK'); throw e; }
      if (r === 'full') return json(res, 409, { error: 'This shared notebook has as many people as it can hold.' });
      return r ? json(res, 200, r) : json(res, 404, { error: 'This invitation is not valid any more.' });
    }
    if (!sid || !store.roleOf(userId, sid)) return json(res, 404, { error: 'No such shared notebook.' });
    if (sub === 'presence') { // H02: how many other people have this note open right now (a count only; members never see each other's addresses)
      const note = typeof b.note === 'string' && /^[0-9A-Za-z_-]{6,40}$/.test(b.note) ? b.note : null; const now = Date.now();
      let room = presence.get(sid); if (!room) { room = new Map(); presence.set(sid, room); }
      for (const [k, m] of room) { for (const [u, t] of m) if (now - t > 20_000) m.delete(u); if (!m.size) room.delete(k); }
      if (note) { let m = room.get(note); if (!m) { m = new Map(); room.set(note, m); } m.set(userId, now); }
      const here = note ? [...(room.get(note)?.keys() ?? [])].filter((u) => u !== userId).length : 0;
      return json(res, 200, { here });
    }
    if (sub === 'leave') { if (isOwner()) return json(res, 409, { error: 'The owner cannot leave. Delete the shared notebook instead.' }); store.removeMember(sid, userId); return json(res, 200, { ok: true }); }
    if (!isOwner()) return json(res, 403, { error: 'Only the owner can do that.' });
    if (sub === 'members') return json(res, 200, { members: store.membersOf(sid) });
    if (sub === 'invite') {
      if (!authLimit.take(userId)) return json(res, 429, { error: 'Slow down.' });
      const role = b.role === 'edit' ? 'edit' : 'view'; const days = Math.min(30, Math.max(1, Number.isInteger(b.days) ? b.days : 7)); const uses = Math.min(50, Math.max(1, Number.isInteger(b.uses) ? b.uses : 1));
      const count = Math.min(60, Math.max(1, Number.isInteger(b.count) ? b.count : 1)); // H07: one link per student, in one go
      if (count > 1) return json(res, 200, { tokens: Array.from({ length: count }, () => store.createInvite(sid, role, days, 1)) });
      return json(res, 200, { token: store.createInvite(sid, role, days, uses) });
    }
    if (sub === 'role') return store.setRole(sid, String(b.user), b.role === 'edit' ? 'edit' : 'view') ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No such member.' });
    if (sub === 'remove') return store.removeMember(sid, String(b.user)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No such member.' });
    if (sub === 'delete') { store.db.exec('BEGIN IMMEDIATE'); try { store.dropSpace(sid); store.db.exec('COMMIT'); } catch (e) { store.db.exec('ROLLBACK'); throw e; } return json(res, 200, { ok: true }); }
    return json(res, 404, { error: 'No such endpoint.' });
  }

  async function api(req, res, url) {
    const ip = req.socket.remoteAddress ?? 'x';
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, ...(publishOrigin ? { publish: publishOrigin } : {}) });
    const blobPath = /^\/api\/blob\/([0-9a-f]{64})$/.exec(url.pathname);
    if (blobPath) {
      const uid = store.userForToken(bearer(req)); if (!uid) return json(res, 401, { error: 'Not signed in.' });
      if (!syncLimit.take(uid)) return json(res, 429, { error: 'Slow down.' });
      // A file in a shared notebook is kept under the shared space, so every member can read it with their role.
      const sp = url.searchParams.get('space'); if (sp !== null && !SPACE_ID.test(sp)) return json(res, 400, { error: 'Bad space.' });
      const owner = sp ?? uid; const role = sp ? store.roleOf(uid, sp) : 'owner';
      if (!role) return json(res, 404, { error: 'No such file.' });
      if (req.method === 'GET') {
        const data = store.getBlob(owner, blobPath[1]); if (!data) return json(res, 404, { error: 'No such file.' });
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-length': data.length }); return res.end(data);
      }
      if (req.method === 'PUT') {
        if (sp && role === 'view') return json(res, 403, { error: 'You can only read this shared notebook.' });
        const enc = store.encOf(uid); if (enc && req.headers['x-enc-kid'] !== enc.kid) { req.resume(); return json(res, 409, { error: 'This account is end-to-end encrypted: readable files are not accepted.', code: 'encrypted' }); }
        const bytes = await readRaw(req, LIMITS.blob);
        if (createHash('sha256').update(bytes).digest('hex') !== blobPath[1]) return json(res, 400, { error: 'The file does not match its fingerprint.' });
        const r = store.putBlob(owner, blobPath[1], bytes);
        return r === 'quota' ? json(res, 413, { error: 'Attachment storage on this server is full.' }) : json(res, 200, { ok: true });
      }
      return json(res, 405, { error: 'method' });
    }
    // Public calendar feed: the address itself is the secret (unguessable), read-only, and answers the same 404 for anything else.
    const feed = /^\/api\/calendar\/feed\/([0-9A-Za-z_-]{20,64})\.ics$/.exec(url.pathname);
    if (feed && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!shareRead.take(ip)) return json(res, 429, { error: 'Too many requests. Try again in a minute.' });
      const f = store.feedByToken(feed[1]); if (!f || !f.body) return json(res, 404, { error: 'Not found.' });
      res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' }); return res.end(req.method === 'HEAD' ? undefined : f.body);
    }
    if (req.method !== 'POST' && !url.pathname.startsWith('/api/v1/')) return json(res, 405, { error: 'method' });
    // Public: what a visitor with a link may ask. Every answer for a missing or revoked share is the same 404.
    if (url.pathname === '/api/share/meta' || url.pathname === '/api/share/open') {
      if (!shareRead.take(ip)) return json(res, 429, { error: 'Too many requests. Try again in a minute.' });
      const b = await readBody(req); const id = typeof b.id === 'string' && SHARE_ID.test(b.id) ? b.id : null;
      const gone = () => json(res, 404, { error: 'This link does not exist or has been turned off.' });
      if (!id) return gone();
      if (url.pathname === '/api/share/meta') { const m = store.shareMeta(id); return m ? json(res, 200, m) : gone(); }
      const meta = store.shareMeta(id); if (!meta) return gone();
      if (meta.password && !shareGuess.take(`${ip}|${id}`)) return json(res, 429, { error: 'Too many wrong passwords. Wait a minute.' });
      const ct = store.openShare(id, typeof b.verifier === 'string' ? b.verifier.slice(0, 200) : '');
      if (!ct) return meta.password ? json(res, 403, { error: 'Wrong password.' }) : gone();
      return json(res, 200, { ct: Buffer.from(ct).toString('utf8') });
    }
    if (url.pathname.startsWith('/api/share/')) return await shareApi(req, res, url);
    if (url.pathname === '/api/register' || url.pathname === '/api/login') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const b = await readBody(req);
      const email = typeof b.email === 'string' ? b.email.trim() : ''; const password = typeof b.password === 'string' ? b.password : '';
      if (!/^[^\s@]{1,64}@[^\s@]{1,190}$/.test(email) || email.length > 254) return json(res, 400, { error: 'Enter a valid email address.' });
      if (url.pathname === '/api/register') {
        if (password.length < 8 || password.length > 200) return json(res, 400, { error: 'Use a password of 8 to 200 characters.' });
        const id = store.createUser(email, password);
        if (!id) return json(res, 409, { error: 'That email already has an account.' });
        return json(res, 200, { token: store.newSession(id), email: email.toLowerCase() });
      }
      const id = store.checkLogin(email, password);
      if (!id) return json(res, 401, { error: 'Wrong email or password.' });
      if (store.mfaOn(id)) { // password is right, but a second step is required before a session exists
        const ticket = base32(randomBytes(20)); const st = store.mfaStatus(id); const challenge = newChallenge();
        tickets.set(ticket, { userId: id, email: email.toLowerCase(), exp: Date.now() + 5 * 60_000, tries: 0, challenge });
        const pk = store.passkeys(id);
        return json(res, 200, { mfa: true, ticket, methods: { totp: st.totp, passkey: pk.length > 0, recovery: true }, passkey: pk.length ? { challenge, rpId: rpIdOf(req), allowCredentials: pk.map((p) => p.cred_id) } : null });
      }
      return json(res, 200, { token: store.newSession(id), email: email.toLowerCase() });
    }
    if (url.pathname === '/api/login/mfa') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const b = await readBody(req); const t = tickets.get(String(b.ticket));
      if (!t || t.exp < Date.now()) return json(res, 401, { error: 'That sign-in expired. Start again.' });
      if (++t.tries > 6) { tickets.delete(String(b.ticket)); return json(res, 429, { error: 'Too many wrong codes. Start again.' }); }
      let good = false;
      try {
        if (typeof b.totp === 'string') { const r = store.mfaRow(t.userId); const step = r?.totp ? checkTotp(r.totp, b.totp.trim(), Date.now(), r.last_step) : null; if (step !== null) { store.setLastStep(t.userId, step); good = true; } }
        else if (typeof b.recovery === 'string') good = store.useRecovery(t.userId, b.recovery);
        else if (b.passkey && typeof b.passkey === 'object') {
          const c = store.passkeys(t.userId).find((p) => p.cred_id === b.passkey.id);
          if (c) { const n = verifyAssertion(b.passkey, { jwk: JSON.parse(c.jwk), counter: c.counter }, t.challenge, originOf(req), rpIdOf(req)); store.setPasskeyCounter(t.userId, c.cred_id, n); good = true; }
        }
      } catch { good = false; }
      if (!good) return json(res, 401, { error: 'That code is not right.' });
      tickets.delete(String(b.ticket));
      return json(res, 200, { token: store.newSession(t.userId), email: t.email });
    }
    // ---- public API with a personal token (J06) and email-in (J02). A token never reaches the sync or account endpoints.
    if (url.pathname === '/api/inbox' || url.pathname.startsWith('/api/v1/')) {
      const tk = store.tokenAuth(bearer(req)); if (!tk) return json(res, 401, { error: 'Not a valid token.' });
      if (!apiLimit.take(tk.id)) return json(res, 429, { error: 'Slow down: 60 requests a minute.' });
      const can = (...sc) => sc.includes(tk.scope);
      const enc = store.encOf(tk.userId);
      if (enc) return json(res, 409, { error: 'This account is end-to-end encrypted, so the server cannot read or write notes for you.' });
      const notesPath = url.pathname === '/api/v1/notes';
      if ((url.pathname === '/api/inbox' || notesPath) && req.method === 'POST') {
        if (!can('inbox', 'write')) return json(res, 403, { error: 'This token cannot add notes.' });
        const ctype = String(req.headers['content-type'] ?? ''); const raw = (await readRaw(req, notesPath ? 22 * 1024 * 1024 : 2 * 1024 * 1024)).toString('utf8'); let b = {};
        try { b = ctype.includes('application/json') ? JSON.parse(raw || '{}') : Object.fromEntries(new URLSearchParams(raw)); } catch { return json(res, 400, { error: 'Send JSON or a form.' }); }
        const pick = (...k) => { for (const x of k) if (typeof b[x] === 'string' && b[x]) return b[x]; return ''; };
        const markdown = notesPath ? pick('markdown').slice(0, API_TEXT_MAX) : ''; const text = pick('text', 'body', 'plain', 'body-plain', 'stripped-text', 'TextBody').slice(0, API_TEXT_MAX) || markdown; const title = pick('title', 'subject', 'Subject');
        if (!text && !title) return json(res, 400, { error: 'Send a title or some text.' });
        const email = url.pathname === '/api/inbox'; const from = pick('from', 'sender', 'From');
        const tags = tk.scope === 'write' && Array.isArray(b.tags) ? b.tags.filter((t) => typeof t === 'string') : [];
        const rec = noteRecord({ title: title || text.split('\n')[0].slice(0, 80), text: email && from ? `From: ${from.slice(0, 200)}\n\n${text}` : text, markdown: markdown || undefined, tags: email ? ['email', ...tags] : tags, source: email ? 'email' : (tk.scope === 'write' && typeof b.source === 'string' && /^https?:\/\//.test(b.source) ? b.source.slice(0, 500) : 'api') });
        const files = notesPath ? attachImages(store, tk.userId, rec, checkImages(b.images)) : [];
        const r = store.applyChanges(tk.userId, [...files.map((f) => ({ cid: `api-${f.id}`, coll: 'files', id: f.id, baseRev: 0, deleted: false, data: f })), { cid: `api-${rec.id}`, coll: 'notes', id: rec.id, baseRev: 0, deleted: false, data: rec }]).at(-1);
        if (r.status !== 'ok') return json(res, 500, { error: 'Could not save the note.' });
        if (hookLimit.take(tk.userId)) fireHooks(store, tk.userId, { notes: [{ id: rec.id, title: rec.title, deleted: false }] });
        return json(res, 201, { id: rec.id });
      }
      if (notesPath && req.method === 'GET') {
        if (!can('read', 'write')) return json(res, 403, { error: 'This token cannot read notes.' });
        const since = Math.max(0, Number(url.searchParams.get('since')) || 0); const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));
        return json(res, 200, { notes: store.listNotes(tk.userId, { since, limit }) });
      }
      const one = /^\/api\/v1\/notes\/([0-9A-Za-z_-]{3,64})$/.exec(url.pathname);
      if (one && req.method === 'GET') {
        if (!can('read', 'write')) return json(res, 403, { error: 'This token cannot read notes.' });
        const n = store.getNote(tk.userId, one[1]); return n ? json(res, 200, n) : json(res, 404, { error: 'No such note.' });
      }
      return json(res, 404, { error: 'No such endpoint.' });
    }
    const token = bearer(req); const userId = store.userForToken(token);
    if (!userId) return json(res, 401, { error: 'Not signed in.' });
    if (url.pathname === '/api/ai/status') { const c = aiConfig(); return json(res, 200, c ? { on: true, provider: c.provider, model: c.model } : { on: false }); }
    if (url.pathname === '/api/ai/run') {
      const cfg = aiConfig(); if (!cfg) return json(res, 404, { error: 'AI is not set up on this server. The server owner sets AI_API_KEY.' });
      if (!aiLimit.take(userId)) return json(res, 429, { error: 'Slow down: 20 requests a minute.' });
      const day = new Date().toISOString().slice(0, 10); const used = aiDay.get(userId); const n = used && used.day === day ? used.n : 0;
      if (n >= cfg.daily) return json(res, 429, { error: `The daily limit of ${cfg.daily} AI requests is used up.` });
      const b = await readBody(req); const p = buildPrompt(b); if (p.error) return json(res, 400, { error: p.error });
      aiDay.set(userId, { day, n: n + 1 }); if (aiDay.size > 5000) aiDay.clear();
      try {
        const text = await callProvider(cfg, p); let data;
        if (b.task === 'flashcards' || b.task === 'tags') { data = extractJson(text); if (!data) return json(res, 502, { error: 'The AI answer could not be read. Try again.' }); return json(res, 200, { data }); }
        return json(res, 200, { text });
      } catch (e) { return json(res, 502, { error: e instanceof Error ? e.message : 'The AI service failed.' }); }
    }
    if (url.pathname === '/api/doi') {
      if (!aiLimit.take(`doi-${userId}`)) return json(res, 429, { error: 'Slow down.' });
      const b = await readBody(req); const doi = String(b.doi ?? '').trim().replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/i, '');
      if (!/^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]{1,200}$/.test(doi) || doi.includes('..')) return json(res, 400, { error: 'That does not look like a DOI. It starts with 10. and has a slash, like 10.1000/xyz123.' });
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10_000);
      try {
        const r = await fetch(`${process.env.CROSSREF_BASE || 'https://api.crossref.org'}/works/${encodeURIComponent(doi)}`, { signal: ctl.signal, headers: { 'user-agent': 'Notecary/1 (study notes app)' } });
        if (r.status === 404) return json(res, 404, { error: 'No work with that DOI was found.' });
        if (!r.ok) return json(res, 502, { error: 'The DOI service did not answer well. Try again later.' });
        const m = (await r.json()).message ?? {}; const part = (a) => (Array.isArray(a) ? a[0] : undefined);
        const year = m.issued?.['date-parts']?.[0]?.[0] ?? m.published?.['date-parts']?.[0]?.[0] ?? null;
        return json(res, 200, { doi, title: String(part(m.title) ?? '').slice(0, 400), authors: (m.author ?? []).slice(0, 20).map((a) => ({ family: String(a.family ?? a.name ?? '').slice(0, 80), given: String(a.given ?? '').slice(0, 80) })), year, journal: String(part(m['container-title']) ?? '').slice(0, 200), url: `https://doi.org/${doi}` });
      } catch { return json(res, 502, { error: 'The DOI service could not be reached.' }); } finally { clearTimeout(timer); }
    }
    if (url.pathname.startsWith('/api/alias/')) { // J02: the person's own mail address
      const sub = url.pathname.slice('/api/alias/'.length); const b = await readBody(req);
      const view = () => { const a = store.aliasOf(userId); return { on: !!inbound, domain: inbound?.domain ?? null, alias: a?.alias ?? null, address: a && inbound ? `${a.alias}@${inbound.domain}` : null, allow: a?.allow ?? [], encrypted: !!store.encOf(userId) }; };
      if (sub === 'get') return json(res, 200, view());
      if (!inbound) return json(res, 409, { error: 'This server does not receive mail. The server owner sets INBOUND_SMTP_PORT and INBOUND_DOMAIN.' });
      if (store.encOf(userId)) return json(res, 409, { error: 'This account is end-to-end encrypted, so the server cannot turn mail into notes.' });
      if (sub === 'new') { if (!authLimit.take(userId)) return json(res, 429, { error: 'Slow down.' }); store.setAlias(userId, newAlias()); return json(res, 200, view()); }
      if (sub === 'off') { store.dropAlias(userId); return json(res, 200, view()); }
      if (sub === 'allow') {
        if (!store.aliasOf(userId)) return json(res, 409, { error: 'Make an address first.' });
        const list = (Array.isArray(b.list) ? b.list : []).map((x) => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 20);
        if (list.some((x) => !/^(@[a-z0-9.-]+\.[a-z]{2,}|[^\s@,<>]+@[a-z0-9.-]+\.[a-z]{2,})$/.test(x))) return json(res, 400, { error: 'Use full addresses like sam@example.com, or @example.com for a whole domain.' });
        store.setAllow(userId, list); return json(res, 200, view());
      }
      return json(res, 404, { error: 'No such endpoint.' });
    }
    if (/^\/api\/(tokens|hooks)\//.test(url.pathname)) {
      const b = await readBody(req); const sub = url.pathname.slice(5);
      if (sub === 'tokens/list') return json(res, 200, { tokens: store.tokensOf(userId) });
      if (sub === 'tokens/create') {
        const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : ''; if (!name || !SCOPES.includes(b.scope)) return json(res, 400, { error: 'Give the token a name and a kind.' });
        const r = store.createToken(userId, name, b.scope); return r ? json(res, 200, r) : json(res, 409, { error: 'You have 20 tokens already. Delete one first.' });
      }
      if (sub === 'tokens/delete') return store.deleteToken(userId, String(b.id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No such token.' });
      if (sub === 'hooks/list') return json(res, 200, { hooks: store.hooksOf(userId) });
      if (sub === 'hooks/create') {
        const bad = checkHookUrl(b.url); if (bad) return json(res, 400, { error: bad });
        const r = store.createHook(userId, String(b.url)); return r ? json(res, 200, r) : json(res, 409, { error: 'You have 10 webhooks already. Delete one first.' });
      }
      if (sub === 'hooks/delete') return store.deleteHook(userId, String(b.id)) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'No such webhook.' });
      return json(res, 404, { error: 'No such endpoint.' });
    }
    if (url.pathname.startsWith('/api/mfa/')) {
      const b = await readBody(req); const sub = url.pathname.slice(9);
      if (/^(totp\/confirm|totp\/disable|recovery\/new|passkey\/delete)$/.test(sub) && !authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' }); // anything that checks a secret is rate limited
      const pw = typeof b.password === 'string' ? b.password : '';
      if (sub === 'status') return json(res, 200, store.mfaStatus(userId));
      if (sub === 'totp/begin') { const s = newTotpSecret(); store.setPending(userId, s); return json(res, 200, { secret: base32(s), uri: otpauth(store.emailOf(userId), s) }); }
      if (sub === 'totp/confirm') {
        const r = store.mfaRow(userId); const step = r?.pending ? checkTotp(r.pending, String(b.code ?? '').trim()) : null;
        if (step === null) return json(res, 400, { error: 'That code is not right. Check the time on your phone and try the next code.' });
        const first = !store.mfaOn(userId); const codes = newRecoveryCodes(); store.confirmTotp(userId, step, codes); return json(res, 200, { ...store.mfaStatus(userId), recoveryCodes: first ? codes : null });
      }
      if (sub === 'totp/disable') { if (!store.checkPassword(userId, pw)) return json(res, 403, { error: 'Wrong password.' }); store.disableTotp(userId); return json(res, 200, store.mfaStatus(userId)); }
      if (sub === 'recovery/new') {
        if (!store.checkPassword(userId, pw)) return json(res, 403, { error: 'Wrong password.' });
        if (!store.mfaOn(userId)) return json(res, 400, { error: 'Turn on two-step sign-in first.' });
        const codes = newRecoveryCodes(); store.setRecovery(userId, codes); return json(res, 200, { recoveryCodes: codes });
      }
      if (sub === 'passkey/begin') {
        const challenge = newChallenge(); regChallenges.set(userId, { challenge, exp: Date.now() + 5 * 60_000 });
        return json(res, 200, { challenge, rp: { id: rpIdOf(req), name: 'Notecary' }, user: { id: base32(Buffer.from(userId)), name: store.emailOf(userId), displayName: store.emailOf(userId) }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }], authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' }, attestation: 'none', excludeCredentials: store.passkeys(userId).map((p) => p.cred_id) });
      }
      if (sub === 'passkey/finish') {
        const c = regChallenges.get(userId); regChallenges.delete(userId);
        if (!c || c.exp < Date.now()) return json(res, 400, { error: 'That took too long. Try again.' });
        try {
          const first = !store.mfaOn(userId);
          const k = verifyRegistration(b.credential ?? {}, c.challenge, originOf(req), rpIdOf(req));
          store.addPasskey(userId, k.credId, k.jwk, k.counter, String(b.name || 'Passkey').slice(0, 60));
          const codes = first ? newRecoveryCodes() : null; if (codes) store.setRecovery(userId, codes);
          return json(res, 200, { ...store.mfaStatus(userId), recoveryCodes: codes });
        } catch { return json(res, 400, { error: 'That passkey could not be verified.' }); }
      }
      if (sub === 'passkey/delete') { if (!store.checkPassword(userId, pw)) return json(res, 403, { error: 'Wrong password.' }); store.deletePasskey(userId, String(b.id)); return json(res, 200, store.mfaStatus(userId)); }
      return json(res, 404, { error: 'No such endpoint.' });
    }
    if (url.pathname.startsWith('/api/spaces/')) return await spacesApi(req, res, url, userId);
    if (url.pathname === '/api/logout') { store.endSession(token); return json(res, 200, { ok: true }); }
    if (url.pathname === '/api/blobs/missing') {
      const b = await readBody(req);
      const hashes = Array.isArray(b.hashes) ? b.hashes.filter((h) => typeof h === 'string' && HASH_RE.test(h)).slice(0, 200) : [];
      const enc = store.encOf(userId);
      const msp = typeof b.space === 'string' && SPACE_ID.test(b.space) ? b.space : null; if (msp && !store.canEdit(userId, msp)) return json(res, 403, { error: 'You can only read this shared notebook.' });
      return json(res, 200, { missing: store.missingBlobs(msp ?? userId, hashes), enc: enc ? { on: true, kid: enc.kid } : { on: false } });
    }
    if (url.pathname.startsWith('/api/push/')) {
      const sub = url.pathname.slice('/api/push/'.length); const b = sub === 'key' ? {} : await readBody(req);
      if (sub === 'key') return json(res, 200, { key: store.vapid().pub, count: store.pushSubs(userId).length });
      if (sub === 'subscribe') {
        const s = b.subscription ?? {}; const bad = checkEndpoint(s.endpoint);
        if (bad || typeof s.p256dh !== 'string' || typeof s.auth !== 'string' || s.p256dh.length > 200 || s.auth.length > 60) return json(res, 400, { error: bad ?? 'That is not a push subscription.' });
        return store.pushAdd(userId, { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'Too many devices are subscribed. Turn it off on one of them first.' });
      }
      if (sub === 'unsubscribe') { if (typeof b.endpoint === 'string') store.pushDrop(userId, b.endpoint); return json(res, 200, { ok: true }); }
      if (sub === 'schedule') {
        const items = cleanSchedule(b.items, !!store.encOf(userId));
        if (!items) return json(res, 400, { error: 'That schedule is not valid.' });
        if (!store.pushSubs(userId).length) return json(res, 409, { error: 'No device is subscribed.' });
        store.pushSchedule(userId, items); return json(res, 200, { count: items.length });
      }
      return json(res, 404, { error: 'Not found.' });
    }
    if (url.pathname.startsWith('/api/calendar/') && url.pathname !== '/api/calendar/feed') {
      const sub = url.pathname.slice('/api/calendar/'.length); const f = store.feedOf(userId); const view = (x) => ({ on: !!x, ...(x ? { token: x.token, updatedAt: x.updatedAt } : {}) });
      if (sub === 'get') return json(res, 200, view(f));
      if (store.encOf(userId)) return json(res, 409, { error: 'This account is end-to-end encrypted, so the server cannot hold a calendar feed: it would have to read your notes.' });
      if (sub === 'new') { store.newFeed(userId); return json(res, 200, view(store.feedOf(userId))); }
      if (sub === 'off') { store.dropFeed(userId); return json(res, 200, view(null)); }
      if (sub === 'put') {
        if (!f) return json(res, 409, { error: 'Turn the calendar feed on first.' });
        const b = await readBody(req); const text = typeof b.text === 'string' ? b.text : '';
        if (!text.startsWith('BEGIN:VCALENDAR') || !text.trimEnd().endsWith('END:VCALENDAR') || text.length > 1_000_000) return json(res, 400, { error: 'That is not a calendar file.' });
        store.putFeed(userId, text); return json(res, 200, view(store.feedOf(userId)));
      }
      return json(res, 404, { error: 'No such endpoint.' });
    }
    if (url.pathname === '/api/encryption/get') return json(res, 200, { enc: store.encOf(userId) });
    if (url.pathname === '/api/encryption/enable') {
      const b = await readBody(req);
      const bd = b.bundle;
      if (typeof b.kid !== 'string' || !/^[0-9a-f]{16}$/.test(b.kid) || !bd || typeof bd !== 'object' || JSON.stringify(bd).length > 4000) return json(res, 400, { error: 'Bad encryption setup.' });
      if (store.spacesOf(userId).length) return json(res, 409, { error: 'Leave or stop sharing your shared notebooks first. Their notes are readable by the server, so they cannot be end-to-end encrypted.' });
      return store.enableEnc(userId, b.kid, bd) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'Encryption is already on for this account.' });
    }
    if (url.pathname === '/api/encryption/rewrap') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const b = await readBody(req); const bd = b.bundle; const prev = b.prev;
      if (typeof b.kid !== 'string' || !bd || typeof bd !== 'object' || !prev || typeof prev !== 'object' || JSON.stringify(bd).length > 4000) return json(res, 400, { error: 'Bad request.' });
      if (!store.checkPassword(userId, b.password)) return json(res, 403, { error: 'Wrong account password.' });
      return store.rewrapEnc(userId, b.kid, prev, bd) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'The key changed on another device. Unlock again and retry.' });
    }
    if (url.pathname === '/api/encryption/disable') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const b = await readBody(req);
      if (typeof b.kid !== 'string') return json(res, 400, { error: 'Bad request.' });
      if (!store.checkPassword(userId, b.password)) return json(res, 403, { error: 'Wrong account password.' });
      return store.disableEnc(userId, b.kid) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'Encryption is not on, or its key changed on another device.' });
    }
    if (url.pathname === '/api/account/export') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const b = await readBody(req);
      if (!store.checkPassword(userId, b.password)) return json(res, 403, { error: 'Wrong password.' });
      return json(res, 200, store.exportAll(userId));
    }
    if (url.pathname === '/api/backup/get') return json(res, 200, { mail: !!mail, prefs: store.backupPrefs(userId), encrypted: !!store.encOf(userId) });
    if (url.pathname === '/api/backup/set') {
      const b = await readBody(req);
      if (b.off) { store.clearBackupPrefs(userId); return json(res, 200, { ok: true }); }
      if (!mail) return json(res, 409, { error: 'This server is not set up to send email.' });
      if (!store.encOf(userId)) return json(res, 409, { error: 'Turn on end-to-end encryption first. Backups are only emailed when they are sealed.' });
      if (!validAddress(b.email) || ![1, 7, 30].includes(b.everyDays)) return json(res, 400, { error: 'Enter an email address and choose daily, weekly or monthly.' });
      store.setBackupPrefs(userId, b.email, b.everyDays); return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/backup/send') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const p = store.backupPrefs(userId); if (!p || !mail) return json(res, 409, { error: 'Set up the email backup first.' });
      try { await sendUserBackup(store, mail, userId, p.email); store.markBackup(userId, Date.now(), null); return json(res, 200, { ok: true }); }
      catch (e) { store.markBackup(userId, p.lastAt, String(e.message).slice(0, 200)); return json(res, 502, { error: e.message }); }
    }
    if (url.pathname === '/api/encryption/scrub') {
      // VACUUM locks the whole database, so it is only for accounts that are encrypted, and rarely
      if (!store.encOf(userId) || !scrubLimit.take(userId)) return json(res, 429, { error: 'Not now.' });
      store.scrub(); return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/blobs/keep') {
      const b = await readBody(req); store.keepBlobs(userId, Array.isArray(b.keep) ? b.keep.filter((h) => typeof h === 'string' && HASH_RE.test(h)) : []);
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/account/delete') {
      if (!authLimit.take(ip)) return json(res, 429, { error: 'Too many attempts. Wait a minute.' });
      const b = await readBody(req);
      return store.deleteUser(userId, typeof b.password === 'string' ? b.password : '') ? json(res, 200, { ok: true }) : json(res, 403, { error: 'Wrong password.' });
    }
    if (url.pathname === '/api/sync') {
      if (!syncLimit.take(userId)) return json(res, 429, { error: 'Slow down.' });
      const b = await readBody(req);
      const cursor = Number.isInteger(b.cursor) && b.cursor >= 0 ? b.cursor : 0;
      const list = Array.isArray(b.changes) ? b.changes : [];
      if (list.length > LIMITS.batch) return json(res, 400, { error: 'Too many changes in one request.' });
      const enc = store.encOf(userId);
      for (const ch of list) { const bad = checkChange(ch, enc); if (bad) return json(res, bad.startsWith('readable') ? 409 : 400, { error: `Rejected a change: ${bad}.`, code: bad.startsWith('readable') ? 'encrypted' : undefined }); }
      // A change aimed at a shared notebook is checked against the sender's role here, on the server, whatever the app showed.
      const spaceErr = (ch) => {
        if (!ch.space) return null;
        if (enc) return 'encrypted';
        if (!store.canEdit(userId, ch.space)) return 'forbidden';
        if (ch.coll === 'notes' && !ch.deleted && !store.hasRecord(ch.space, 'notebooks', ch.data.notebookId)) return 'forbidden';
        return null;
      };
      const results = list.map((ch) => { const bad = spaceErr(ch); return bad ? { cid: ch.cid, status: bad, rev: 0 } : store.applyChanges(ch.space ?? userId, [ch])[0]; });
      const touched = list.map((ch, i) => (ch.coll === 'notes' && !ch.space && results[i].status === 'ok' ? { id: ch.id, title: enc || ch.deleted ? undefined : ch.data?.title, deleted: !!ch.deleted } : null)).filter(Boolean);
      if (touched.length && hookLimit.take(userId)) fireHooks(store, userId, { notes: touched.slice(0, 50) });
      return json(res, 200, { results, ...store.changesSince(userId, cursor, LIMITS.page), enc: enc ? { on: true, kid: enc.kid } : { on: false } });
    }
    return json(res, 404, { error: 'No such endpoint.' });
  }

  async function serveStatic(req, res, url) {
    if (!distDir) return json(res, 404, { error: 'No app build is served here.' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method' });
    let rel = decodeURIComponent(url.pathname); if (rel.endsWith('/')) rel += 'index.html';
    let file = normalize(join(distDir, rel));
    if (!file.startsWith(distDir + sep) && file !== distDir) return json(res, 403, { error: 'forbidden' });
    let st = await stat(file).catch(() => null);
    if (!st?.isFile()) { file = join(distDir, 'index.html'); st = await stat(file).catch(() => null); if (!st) return json(res, 404, { error: 'Build the app first (npm run build).' }); }
    const body = await readFile(file);
    const isSw = file.endsWith(`${sep}sw.js`);
    const viewer = file.endsWith(`${sep}share.html`); const pluginHost = file.endsWith(`${sep}plugin-host.html`);
    res.writeHead(200, { ...(viewer ? VIEWER_HEADERS : {}), ...(pluginHost ? PLUGIN_HEADERS : {}), ...(rel.startsWith('/assets/') ? { 'access-control-allow-origin': '*' } : {}), 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': isSw || file.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600', 'x-content-type-options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  const srv = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://x');
      const host = String(req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
      if (PUBLISH.has(host)) { // H08: on a publishing domain only the read-only viewer exists; no app, no sign-in, no sync
        if (url.pathname === '/api/share/meta' || url.pathname === '/api/share/open') return await api(req, res, url);
        if (url.pathname === '/' || url.pathname === '/share.html') return await serveStatic(req, res, new URL('/share.html', 'http://x'));
        if (url.pathname.startsWith('/assets/') && req.method === 'GET') return await serveStatic(req, res, url);
        return json(res, 404, { error: 'Not found.' });
      }
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      return await serveStatic(req, res, url);
    } catch (e) {
      const status = e.status ?? 500;
      if (!res.headersSent) json(res, status, { error: status === 500 ? 'Server error.' : e.message });
      if (status === 500) console.error(e);
    }
  });
  const live = attachLive(srv, store); srv.on('close', () => live.close());
  return srv;
}
