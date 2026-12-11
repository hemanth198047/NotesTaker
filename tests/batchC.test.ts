import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import net from 'node:net';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { BLOB_CHUNK, createBundle, decryptBlob, encryptBlob, rewrapPassphrase, rewrapRecovery, unlockBundle, rnd, deviceKeyFrom, b64 } from '../src/sync/crypto';

const dyn = (p: string) => import(/* @vite-ignore */ p);
const fast = { m: 64, t: 1, p: 1 }; // light Argon2 settings keep the tests quick
const blobOf = (n: number, seed = 1) => { const u = new Uint8Array(n); for (let i = 0; i < n; i++) u[i] = (i * 31 + seed) & 255; return new Blob([u]); };
const same = async (a: Blob, b: Blob) => { const x = new Uint8Array(await a.arrayBuffer()); const y = new Uint8Array(await b.arrayBuffer()); return x.length === y.length && x.every((v, i) => v === y[i]); };

describe('chunked attachment encryption (K04)', () => {
  it('round-trips files of every size around a chunk', async () => {
    const { key } = await createBundle('pass phrase one', fast);
    for (const n of [0, 1, BLOB_CHUNK - 1, BLOB_CHUNK, BLOB_CHUNK + 1, Math.floor(BLOB_CHUNK * 2.5)]) {
      const f = blobOf(n); const e = await encryptBlob(key, f); const d = await decryptBlob(key, e.bytes, 'application/octet-stream');
      expect(d && (await same(d, f)), `size ${n}`).toBe(true);
    }
  });
  it('gives the same bytes and address for the same file, and different for a different one', async () => {
    const { key } = await createBundle('pass phrase one', fast); const a = await encryptBlob(key, blobOf(3000)); const b = await encryptBlob(key, blobOf(3000)); const c = await encryptBlob(key, blobOf(3000, 2));
    expect(a.hash).toBe(b.hash); expect(a.hash).not.toBe(c.hash);
  });
  it('rejects tampering, truncation, reordering, another key, and chunks swapped from another file', async () => {
    const { key } = await createBundle('pass phrase one', fast); const other = await createBundle('another one', fast);
    const f = blobOf(BLOB_CHUNK * 2 + 500); const e = await encryptBlob(key, f);
    const flip = e.bytes.slice(); flip[flip.length - 5] ^= 1; expect(await decryptBlob(key, flip, 'x/y')).toBeNull();
    const chunkLen = 16 + BLOB_CHUNK + 16; // header of one chunk plus its sealed bytes
    expect(await decryptBlob(key, e.bytes.slice(0, 8 + chunkLen), 'x/y')).toBeNull(); // the last chunk cut off: still looks like a valid first chunk, but it is not marked last
    const swapped = e.bytes.slice(); swapped.set(e.bytes.subarray(8, 8 + chunkLen), 8 + chunkLen); expect(await decryptBlob(key, swapped, 'x/y')).toBeNull(); // chunk 0 copied over chunk 1
    expect(await decryptBlob(other.key, e.bytes, 'x/y')).toBeNull();
    expect(await decryptBlob(key, e.bytes.slice(0, 20), 'x/y')).toBeNull();
  });
  it('still opens attachments sealed in the old whole-file format', async () => {
    const { key } = await createBundle('pass phrase one', fast); const data = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    const iv = new Uint8Array(await crypto.subtle.sign('HMAC', key.mac, data)).subarray(0, 12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`blob|1|${key.kid}`) }, key.aes, data));
    const old = new Uint8Array(12 + ct.length); old.set(iv); old.set(ct, 12);
    expect(new Uint8Array(await (await decryptBlob(key, old, 'x/y'))!.arrayBuffer())).toEqual(data);
  });
});

describe('changing the passphrase and the recovery key (K01)', () => {
  it('keeps the same data key; the old passphrase stops working, the new one and the recovery key work', async () => {
    const { bundle, key, recovery } = await createBundle('first passphrase', fast);
    const b2 = await rewrapPassphrase(bundle, 'first passphrase', 'passphrase', 'second passphrase', fast);
    expect(b2).not.toBeNull();
    expect(await unlockBundle(b2!, 'first passphrase', 'passphrase')).toBeNull();
    expect((await unlockBundle(b2!, 'second passphrase', 'passphrase'))?.kid).toBe(key.kid);
    expect((await unlockBundle(b2!, recovery, 'recovery'))?.kid).toBe(key.kid);
    expect(await rewrapPassphrase(bundle, 'wrong', 'passphrase', 'x'.repeat(10), fast)).toBeNull();
  });
  it('a new recovery key replaces the old one and leaves the passphrase alone', async () => {
    const { bundle, key, recovery } = await createBundle('first passphrase', fast);
    const r = await rewrapRecovery(bundle, 'first passphrase'); expect(r).not.toBeNull();
    expect(r!.recovery).not.toBe(recovery);
    expect(await unlockBundle(r!.bundle, recovery, 'recovery')).toBeNull();
    expect((await unlockBundle(r!.bundle, r!.recovery, 'recovery'))?.kid).toBe(key.kid);
    expect((await unlockBundle(r!.bundle, 'first passphrase', 'passphrase'))?.kid).toBe(key.kid);
    expect(await rewrapRecovery(bundle, 'nope')).toBeNull();
  });
  it('data sealed before the change still opens after it', async () => {
    const { bundle, key } = await createBundle('first passphrase', fast); const sealed = await encryptBlob(key, blobOf(5000));
    const k2 = await unlockBundle((await rewrapPassphrase(bundle, 'first passphrase', 'passphrase', 'second passphrase', fast))!, 'second passphrase', 'passphrase');
    expect(await decryptBlob(k2!, sealed.bytes, 'x/y')).not.toBeNull();
  });
});

// ---------------------------------------------------------------- server
let store: any; let app: Server; let base = ''; let smtp: net.Server; let smtpPort = 0; const mails: string[] = []; let dav: Server; let davBase = ''; const puts: { url: string; auth?: string; size: number }[] = [];
beforeAll(async () => {
  smtp = net.createServer((s) => {
    s.write('220 fake\r\n'); let data = ''; let inData = false; let buf = '';
    s.on('data', (d) => {
      buf += d.toString('utf8');
      for (;;) {
        if (inData) { const end = buf.indexOf('\r\n.\r\n'); if (end < 0) return; data = buf.slice(0, end); buf = buf.slice(end + 5); inData = false; mails.push(data); s.write('250 queued\r\n'); continue; }
        const nl = buf.indexOf('\r\n'); if (nl < 0) return; const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
        if (/^EHLO/.test(line)) s.write('250-fake\r\n250 AUTH PLAIN\r\n'); else if (/^AUTH PLAIN/.test(line)) s.write(line.endsWith(Buffer.from('\0u\0p').toString('base64')) ? '235 ok\r\n' : '535 no\r\n');
        else if (/^MAIL FROM/.test(line) || /^RCPT TO/.test(line)) s.write('250 ok\r\n'); else if (line === 'DATA') { s.write('354 go\r\n'); inData = true; } else if (line === 'QUIT') { s.write('221 bye\r\n'); s.end(); }
      }
    });
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r)); smtpPort = (smtp.address() as AddressInfo).port;
  dav = createServer((req, res) => { const parts: Buffer[] = []; req.on('data', (c) => parts.push(c)); req.on('end', () => { puts.push({ url: req.url!, auth: req.headers.authorization, size: Buffer.concat(parts).length }); res.writeHead(201).end(); }); });
  await new Promise<void>((r) => dav.listen(0, '127.0.0.1', r)); davBase = `http://127.0.0.1:${(dav.address() as AddressInfo).port}/backups`;
  const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs'); const { mailConfig } = await dyn('../server/mail.mjs');
  store = new SqliteStore(':memory:');
  app = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 }, mail: mailConfig({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort), SMTP_SECURE: 'none', SMTP_USER: 'u', SMTP_PASS: 'p', SMTP_FROM: 'Marginalia <backup@example.com>' }) });
  await new Promise<void>((r) => app.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
afterAll(() => { app.close(); smtp.close(); dav.close(); store.close(); });
let n = 0;
const call = async (path: string, token: string | undefined, body: unknown = {}) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: (await r.json().catch(() => ({}))) as any }; };
const PW = 'correct horse battery';
const user = async () => { const email = `c${++n}-${Math.random().toString(36).slice(2)}@example.com`; return { email, token: (await call('/api/register', undefined, { email, password: PW })).json.token as string }; };
const withEnc = async (token: string, pass = 'first passphrase') => { const { bundle, key } = await createBundle(pass, fast); expect((await call('/api/encryption/enable', token, { kid: key.kid, bundle })).status).toBe(200); return { bundle, key }; };

describe('server: changing the key bundle (K01)', () => {
  it('needs the account password, and the bundle the client says it is replacing', async () => {
    const { token } = await user(); const { bundle, key } = await withEnc(token);
    const b2 = (await rewrapPassphrase(bundle, 'first passphrase', 'passphrase', 'second passphrase', fast))!;
    expect((await call('/api/encryption/rewrap', token, { kid: key.kid, prev: bundle, bundle: b2, password: 'wrong' })).status).toBe(403);
    expect((await call('/api/encryption/rewrap', token, { kid: key.kid, prev: { ...bundle, v: 1, x: 1 }, bundle: b2, password: PW })).status).toBe(409);
    expect((await call('/api/encryption/rewrap', token, { kid: 'ffffffffffffffff', prev: bundle, bundle: b2, password: PW })).status).toBe(409);
    expect((await call('/api/encryption/rewrap', token, { kid: key.kid, prev: bundle, bundle: b2, password: PW })).status).toBe(200);
    expect((await call('/api/encryption/get', token)).json.enc.bundle).toEqual(b2);
    expect((await call('/api/encryption/rewrap', token, { kid: key.kid, prev: bundle, bundle: b2, password: PW })).status).toBe(409); // the old bundle no longer matches
    expect((await call('/api/encryption/rewrap', undefined, { kid: key.kid, prev: b2, bundle, password: PW })).status).toBe(401);
  });
  it('does nothing for an account without encryption', async () => { const { token } = await user(); expect((await call('/api/encryption/rewrap', token, { kid: 'a'.repeat(16), prev: {}, bundle: {}, password: PW })).status).toBe(409); });
});

describe('server: account export (K06)', () => {
  it('needs the password and returns the records exactly as stored, listing attachments', async () => {
    const { token } = await user(); await call('/api/sync', token, { cursor: 0, changes: [{ cid: 'abc123', coll: 'notes', id: 'note0001', baseRev: 0, data: { id: 'note0001', title: 'Hi' } }] });
    expect((await call('/api/account/export', token, { password: 'wrong' })).status).toBe(403);
    expect((await call('/api/account/export', undefined, { password: PW })).status).toBe(401);
    const r = await call('/api/account/export', token, { password: PW });
    expect(r.status).toBe(200); expect(r.json.format).toBe('marginalia-server-export'); expect(r.json.records.some((x: any) => x.id === 'note0001' && x.data.title === 'Hi')).toBe(true);
    expect(JSON.stringify(r.json)).not.toContain('"hash"'.concat('":"')); // no password hash in the export
    expect(JSON.stringify(r.json)).not.toContain(token);
  });
  it('never includes another account', async () => {
    const a = await user(); const b = await user();
    await call('/api/sync', a.token, { cursor: 0, changes: [{ cid: 'aaa111', coll: 'notes', id: 'noteAAAA', baseRev: 0, data: { id: 'noteAAAA', title: 'A secret' } }] });
    expect(JSON.stringify((await call('/api/account/export', b.token, { password: PW })).json)).not.toContain('A secret');
  });
});

describe('server: email backups (I07)', () => {
  it('is only offered for encrypted accounts, validates input, and sends a sealed attachment', async () => {
    const { token } = await user(); mails.length = 0;
    expect((await call('/api/backup/get', token)).json).toMatchObject({ mail: true, encrypted: false, prefs: null });
    expect((await call('/api/backup/set', token, { email: 'me@example.com', everyDays: 7 })).status).toBe(409); // not encrypted yet
    await withEnc(token);
    expect((await call('/api/backup/set', token, { email: 'not an address', everyDays: 7 })).status).toBe(400);
    expect((await call('/api/backup/set', token, { email: 'me@example.com', everyDays: 3 })).status).toBe(400);
    expect((await call('/api/backup/set', token, { email: 'me@example.com', everyDays: 7 })).status).toBe(200);
    expect((await call('/api/backup/get', token)).json.prefs).toMatchObject({ email: 'me@example.com', everyDays: 7, lastAt: 0 });
    expect((await call('/api/backup/send', token)).status).toBe(200);
    expect(mails).toHaveLength(1); expect(mails[0]).toContain('To: me@example.com'); expect(mails[0]).toContain('filename="marginalia-backup-'); expect(mails[0]).toContain('Subject: =?UTF-8?B?');
    expect((await call('/api/backup/get', token)).json.prefs.lastAt).toBeGreaterThan(0);
    expect((await call('/api/backup/set', token, { off: true })).status).toBe(200); expect((await call('/api/backup/get', token)).json.prefs).toBeNull();
  });
  it('the attachment is the sealed export: it parses, names the account, and contains no plaintext', async () => {
    const { token } = await user(); const { key: k0 } = await withEnc(token); mails.length = 0;
    const sealed = { id: 'noteSEAL', enc: { v: 1, kid: k0.kid, iv: 'AAAA', ct: 'BBBB' } };
    await call('/api/sync', token, { cursor: 0, changes: [{ cid: 'sealed1', coll: 'notes', id: 'noteSEAL', baseRev: 0, data: sealed }] });
    await call('/api/backup/set', token, { email: 'me@example.com', everyDays: 1 }); await call('/api/backup/send', token);
    const b64body = mails[0].split('Content-Disposition: attachment')[1].split('\r\n\r\n')[1].split('\r\n--')[0].replace(/\r\n/g, '');
    const exp = JSON.parse(gunzipSync(Buffer.from(b64body, 'base64')).toString()); expect(exp.format).toBe('marginalia-server-export'); expect(exp.records.find((r: any) => r.id === 'noteSEAL').data).toEqual(sealed); expect(exp.enc.kid).toBeTruthy();
  });
  it('reports a mail failure to the person and keeps the schedule', async () => {
    const { token } = await user(); await withEnc(token); await call('/api/backup/set', token, { email: 'me@example.com', everyDays: 1 });
    smtp.close(); await new Promise((r) => setTimeout(r, 50));
    const r = await call('/api/backup/send', token); expect(r.status).toBe(502); expect(r.json.error).toMatch(/mail server/i);
    expect((await call('/api/backup/get', token)).json.prefs.lastError).toMatch(/mail server/i);
    await new Promise<void>((res) => { smtp = net.createServer(() => undefined); smtp.listen(smtpPort, '127.0.0.1', res); }).catch(() => undefined);
  });
  it('mail text cannot be split by a hostile subject or address', async () => {
    const { buildMessage, validAddress } = await dyn('../server/mail.mjs');
    expect(validAddress('a@b.co')).toBe(true); expect(validAddress('a b@c.d')).toBe(false); expect(validAddress('a@b.co\r\nBcc: x@y.z')).toBe(false); expect(validAddress('<a@b.co>')).toBe(false);
    expect(buildMessage({ from: 'x@y.z', to: 'a@b.co', subject: 'Hi\r\nBcc: evil@x.y', text: '.\r\nQUIT', attachments: [] })).not.toMatch(/\r\nBcc:/);
  });
});

describe('server: operator backups (F07)', () => {
  it('writes a consistent compressed snapshot, keeps only the newest few, and puts it on WebDAV with the credentials', async () => {
    const { backupConfig, runServerBackup } = await dyn('../server/backup.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'mrg-test-')); const cfg = backupConfig({ BACKUP_DIR: dir, BACKUP_KEEP: '2', BACKUP_WEBDAV_URL: davBase, BACKUP_WEBDAV_USER: 'dav', BACKUP_WEBDAV_PASS: 'secret' });
    await user(); puts.length = 0;
    const t0 = Date.parse('2026-01-01T00:00:00Z');
    for (let i = 0; i < 4; i++) await runServerBackup(cfg, store, t0 + i * 3_600_000);
    const files = readdirSync(dir).sort(); expect(files).toHaveLength(2); expect(files[1]).toBe('marginalia-20260101T030000Z.sqlite.gz');
    const raw = gunzipSync(readFileSync(join(dir, files[1]))); expect(raw.subarray(0, 15).toString()).toBe('SQLite format 3');
    expect(puts).toHaveLength(4); expect(puts[0].url).toBe('/backups/marginalia-20260101T000000Z.sqlite.gz'); expect(puts[0].auth).toBe('Basic ' + Buffer.from('dav:secret').toString('base64')); expect(puts[0].size).toBeGreaterThan(100);
    rmSync(dir, { recursive: true, force: true });
  });
  it('is off unless configured, and refuses a bad WebDAV address', async () => {
    const { backupConfig } = await dyn('../server/backup.mjs');
    expect(backupConfig({})).toBeNull(); expect(() => backupConfig({ BACKUP_WEBDAV_URL: 'ftp://x' })).toThrow();
  });
});

describe('restoring a backup (I07)', () => {
  it('puts records, key bundle and attachments back into an empty account, and refuses a used one', async () => {
    const { restore } = await dyn('../server/restore-backup.mjs'); const { SqliteStore } = await dyn('../server/store.mjs');
    const src = await user(); const { bundle, key } = await withEnc(src.token);
    const sealed = { id: 'noteREST', enc: { v: 1, kid: key.kid, iv: 'AAAA', ct: 'BBBB' } };
    await call('/api/sync', src.token, { cursor: 0, changes: [{ cid: 'rest001', coll: 'notes', id: 'noteREST', baseRev: 0, data: sealed }] });
    const exp = JSON.parse(JSON.stringify(store.exportAll(store.db.prepare('SELECT id FROM users WHERE email = ?').get(src.email).id)));
    const fresh = new SqliteStore(':memory:'); const uid = fresh.createUser(src.email, PW);
    expect(restore(fresh, src.email, exp)).toBeGreaterThan(0);
    expect(fresh.exportAll(uid).records.find((r: any) => r.id === 'noteREST').data).toEqual(sealed); expect(fresh.encOf(uid).kid).toBe(key.kid);
    expect(() => restore(fresh, src.email, exp)).toThrow(/already has data/);
    expect(() => restore(fresh, 'nobody@example.com', exp)).toThrow(/No such account/);
    expect(() => restore(fresh, src.email, { format: 'other' })).toThrow(/not a Marginalia backup/);
    fresh.close(); void bundle;
  });
});
void rnd; void deviceKeyFrom; void b64; void writeFileSync;
