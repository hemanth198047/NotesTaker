// Web Push reminders (G05 alternative for a closed app). VAPID (RFC 8292) and message encryption (RFC 8291, aes128gcm / RFC 8188)
// with Node built-ins only. The browser's push service delivers the message even while the app is closed.
import { createECDH, createPrivateKey, createSign, hkdfSync, createCipheriv, randomBytes } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { checkHookUrl, safeLookup, allowPrivate } from './connect.mjs';

const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => Buffer.from(String(s), 'base64url');
export const SUB_MAX = 10, ITEM_MAX = 200, HORIZON_MS = 400 * 86_400_000;

/** RFC 8291 section 3: encrypts `payload` for a browser subscription. `eph` and `salt` are only given by tests (RFC test vector). */
export function encryptPush(payload, uaPublic, authSecret, eph, salt) {
  const ecdh = createECDH('prime256v1'); if (eph) ecdh.setPrivateKey(eph); else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); const ua = Buffer.from(uaPublic);
  const secret = ecdh.computeSecret(ua);
  const s = salt ?? randomBytes(16);
  const ikm = Buffer.from(hkdfSync('sha256', secret, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPublic]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, s, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, s, Buffer.from('Content-Encoding: nonce\0'), 12));
  const plain = Buffer.concat([Buffer.from(payload), Buffer.from([2])]); // one record, last-record delimiter
  const c = createCipheriv('aes-128-gcm', cek, nonce); const body = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21 + asPublic.length); s.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = asPublic.length; asPublic.copy(head, 21);
  return Buffer.concat([head, body]);
}

/** A new VAPID key pair: public key in the form browsers want (65 bytes, base64url) and the private scalar. */
export function newVapid() { const e = createECDH('prime256v1'); e.generateKeys(); return { pub: b64u(e.getPublicKey()), priv: b64u(e.getPrivateKey()) }; }

/** RFC 8292 JWT (ES256) for the push service that owns `endpoint`. */
export function vapidAuth(vapid, endpoint, subject, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })); const c = b64u(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
  const pub = unb64u(vapid.pub); const key = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: vapid.priv, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) }, format: 'jwk' });
  const sig = createSign('SHA256').update(`${h}.${c}`).sign({ key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${h}.${c}.${b64u(sig)}, k=${vapid.pub}`;
}

/** Sends one message. Resolves to the HTTP status (0 for a network failure). Private addresses are refused like webhooks. */
export function sendPush(sub, payload, vapid, subject, now = Date.now()) {
  return new Promise((resolve) => {
    let u; try { u = new URL(sub.endpoint); } catch { return resolve(0); }
    let body; try { body = encryptPush(payload, unb64u(sub.p256dh), unb64u(sub.auth)); } catch { return resolve(0); }
    const req = (u.protocol === 'http:' ? httpRequest : httpsRequest)(u, { method: 'POST', lookup: safeLookup, timeout: 10_000, headers: {
      authorization: vapidAuth(vapid, sub.endpoint, subject, now), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', 'content-length': body.length, ttl: '86400', urgency: 'high',
    } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode ?? 0)); });
    req.on('timeout', () => req.destroy()); req.on('error', () => resolve(0)); req.end(body);
  });
}

export function installPush(store) {
  const db = store.db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS push_sub (user_id TEXT NOT NULL, endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (user_id, endpoint));
    CREATE TABLE IF NOT EXISTS push_due (user_id TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, title TEXT NOT NULL, note_id TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, id));
    CREATE INDEX IF NOT EXISTS push_due_at ON push_due (at);
  `);
  let vapid = null;
  Object.assign(store, {
    vapid() {
      if (vapid) return vapid;
      const r = db.prepare("SELECT v FROM push_kv WHERE k = 'vapid'").get();
      if (r) return (vapid = JSON.parse(r.v));
      vapid = newVapid(); db.prepare("INSERT INTO push_kv (k, v) VALUES ('vapid', ?)").run(JSON.stringify(vapid)); return vapid;
    },
    pushSubs: (u) => db.prepare('SELECT endpoint, p256dh, auth FROM push_sub WHERE user_id = ?').all(u),
    pushAdd(u, s) {
      const have = db.prepare('SELECT COUNT(*) AS n FROM push_sub WHERE user_id = ? AND endpoint != ?').get(u, s.endpoint).n;
      if (have >= SUB_MAX) return false;
      db.prepare('INSERT INTO push_sub (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth').run(u, s.endpoint, s.p256dh, s.auth, Date.now());
      return true;
    },
    pushDrop: (u, endpoint) => db.prepare('DELETE FROM push_sub WHERE user_id = ? AND endpoint = ?').run(u, endpoint),
    /** Replaces the whole schedule for a user: the app always sends everything it is still waiting to announce. */
    pushSchedule(u, items) {
      db.prepare('DELETE FROM push_due WHERE user_id = ?').run(u);
      const ins = db.prepare('INSERT OR REPLACE INTO push_due (user_id, id, at, title, note_id) VALUES (?, ?, ?, ?, ?)');
      for (const i of items) ins.run(u, i.id, i.at, i.title, i.noteId);
    },
    pushCount: (u) => db.prepare('SELECT COUNT(*) AS n FROM push_due WHERE user_id = ?').get(u).n,
    pushDue: (now) => db.prepare('SELECT user_id, id, at, title, note_id FROM push_due WHERE at <= ? ORDER BY at LIMIT 100').all(now),
    pushDone: (u, id) => db.prepare('DELETE FROM push_due WHERE user_id = ? AND id = ?').run(u, id),
    pushDeleteUser: (u) => { for (const t of ['push_sub', 'push_due']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(u); },
  });
}

/** Checks and trims what the app sent. Encrypted accounts never put note titles on the server. */
export function cleanSchedule(raw, encrypted, now = Date.now()) {
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const i of raw) {
    if (!i || typeof i.id !== 'string' || i.id.length > 64 || typeof i.at !== 'number' || !Number.isFinite(i.at)) return null;
    if (i.at > now + HORIZON_MS) continue; // far-future ones are re-sent when they come near
    out.push({ id: i.id, at: Math.max(i.at, 0), noteId: typeof i.noteId === 'string' ? i.noteId.slice(0, 64) : '',
      title: encrypted ? 'Reminder' : String(typeof i.title === 'string' ? i.title : 'Reminder').slice(0, 120) });
  }
  return out.length > ITEM_MAX ? null : out;
}
export const checkEndpoint = (e) => (typeof e === 'string' && e.length <= 1000 ? checkHookUrl(e) : 'That is not a push address.');

/** Sends everything that is due. `send` is injectable for tests. Returns how many messages went out. */
export async function runPush(store, { now = Date.now(), send = sendPush, subject = 'mailto:admin@localhost' } = {}) {
  let sent = 0;
  for (const d of store.pushDue(now)) {
    const subs = store.pushSubs(d.user_id);
    const msg = JSON.stringify({ id: d.id, noteId: d.note_id, title: d.title, at: d.at });
    for (const s of subs) {
      const status = await send(s, msg, store.vapid(), subject, now);
      if (status === 404 || status === 410) store.pushDrop(d.user_id, s.endpoint); // the browser forgot this subscription
      else if (status >= 200 && status < 300) sent++;
    }
    store.pushDone(d.user_id, d.id); // one attempt: the app re-sends its schedule, and reminders also show locally when it is open
  }
  return sent;
}
export { allowPrivate };
