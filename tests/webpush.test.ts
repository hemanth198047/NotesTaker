import 'fake-indexeddb/auto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRepo } from '../src/data/repo';
import { signIn, type SyncDeps } from '../src/sync/engine';
import { createDecipheriv, createECDH, createPublicKey, createVerify, hkdfSync } from 'node:crypto';
const dyn = (p: string) => import(/* @vite-ignore */ p);
const u = (s: string) => Buffer.from(s, 'base64url');

/** An independent receiver, written from RFC 8291 section 4, so the sender is not graded against itself. */
function receive(body: Buffer, uaPriv: Buffer, uaPub: Buffer, auth: Buffer): string {
  const salt = body.subarray(0, 16); const idlen = body[20]; const asPub = body.subarray(21, 21 + idlen); const ct = body.subarray(21 + idlen);
  const e = createECDH('prime256v1'); e.setPrivateKey(uaPriv); const secret = e.computeSecret(asPub);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  expect(plain[plain.length - 1]).toBe(2);
  return plain.subarray(0, plain.length - 1).toString();
}

describe('web push (G05 alternative)', () => {
  // The expected string is the RFC's message body; the ciphertext tail matching it exactly proves keys, nonce and padding are right.
  it('reproduces the RFC 8291 appendix A message exactly', async () => {
    const { encryptPush } = await dyn('../server/webpush.mjs');
    const out = encryptPush('When I grow up, I want to be a watermelon', u('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'), u('BTBZMqHH6r4Tts7J_aSIgg'), u('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), u('DGv6ra1nlYgDCS1FRnbzlw'));
    expect(out.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });
  it('round-trips through an independent receiver with fresh keys', async () => {
    const { encryptPush } = await dyn('../server/webpush.mjs');
    const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = Buffer.from('0123456789abcdef');
    const body = encryptPush('{"title":"Biology exam notes"}', ua.getPublicKey(), auth);
    expect(receive(body, ua.getPrivateKey(), ua.getPublicKey(), auth)).toBe('{"title":"Biology exam notes"}');
  });
  it('signs a VAPID token a push service can verify', async () => {
    const { newVapid, vapidAuth } = await dyn('../server/webpush.mjs'); const v = newVapid();
    const h = vapidAuth(v, 'https://push.example.net/send/abc', 'mailto:a@b.c', 1_700_000_000_000);
    const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(h)!; expect(m[4]).toBe(v.pub);
    expect(JSON.parse(u(m[2]).toString())).toMatchObject({ aud: 'https://push.example.net', sub: 'mailto:a@b.c' });
    const pub = u(v.pub); const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') }, format: 'jwk' });
    expect(createVerify('SHA256').update(`${m[1]}.${m[2]}`).verify({ key, dsaEncoding: 'ieee-p1363' }, u(m[3]))).toBe(true);
  });
  it('cleans the schedule and hides titles for encrypted accounts', async () => {
    const { cleanSchedule } = await dyn('../server/webpush.mjs'); const now = 1_000_000;
    expect(cleanSchedule([{ id: 'a', at: now + 5, title: 'Secret', noteId: 'n1' }], false, now)).toEqual([{ id: 'a', at: now + 5, noteId: 'n1', title: 'Secret' }]);
    expect(cleanSchedule([{ id: 'a', at: now + 5, title: 'Secret', noteId: 'n1' }], true, now)![0].title).toBe('Reminder');
    expect(cleanSchedule([{ id: 'a', at: now + 9e12, title: 'x' }], false, now)).toEqual([]);
    expect(cleanSchedule('nope', false, now)).toBeNull(); expect(cleanSchedule([{ id: 1, at: 2 }], false, now)).toBeNull();
    expect(cleanSchedule(Array.from({ length: 201 }, (_, i) => ({ id: `i${i}`, at: now + 1 })), false, now)).toBeNull();
  });
  it('sends what is due once, drops dead subscriptions, and leaves the future alone', async () => {
    const { SqliteStore } = await dyn('../server/store.mjs'); const { installConnect } = await dyn('../server/connect.mjs'); const { installPush, runPush } = await dyn('../server/webpush.mjs');
    const store = new SqliteStore(':memory:'); installConnect(store); installPush(store);
    store.pushAdd('u1', { endpoint: 'https://a.example/1', p256dh: 'p', auth: 'a' }); store.pushAdd('u1', { endpoint: 'https://a.example/dead', p256dh: 'p', auth: 'a' });
    store.pushSchedule('u1', [{ id: 'r1', at: 100, title: 'Due', noteId: 'n1' }, { id: 'r2', at: 9_999, title: 'Later', noteId: 'n2' }]);
    const seen: string[] = [];
    const send = async (s: { endpoint: string }, msg: string) => { seen.push(`${s.endpoint} ${JSON.parse(msg).title}`); return s.endpoint.endsWith('dead') ? 410 : 201; };
    expect(await runPush(store, { now: 500, send })).toBe(1);
    expect(seen.sort()).toEqual(['https://a.example/1 Due', 'https://a.example/dead Due']);
    expect(store.pushSubs('u1').map((s: { endpoint: string }) => s.endpoint)).toEqual(['https://a.example/1']);
    expect(store.pushCount('u1')).toBe(1); // only the future one is left
    expect(await runPush(store, { now: 500, send })).toBe(0);
    store.close();
  });
});

describe('web push through the real server', () => {
  let server: Server; let store: any; let base = ''; let push: Server; let pushUrl = ''; const got: { body: Buffer; auth: string }[] = [];
  beforeAll(async () => {
    process.env.ALLOW_PRIVATE_WEBHOOKS = '1';
    const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    push = createServer((req, res) => { const c: Buffer[] = []; req.on('data', (d) => c.push(d)); req.on('end', () => { got.push({ body: Buffer.concat(c), auth: String(req.headers.authorization) }); res.writeHead(201).end(); }); });
    await new Promise<void>((r) => push.listen(0, '127.0.0.1', r)); pushUrl = `http://127.0.0.1:${(push.address() as AddressInfo).port}/push/abc`;
  });
  afterAll(() => { server.close(); push.close(); store.close(); delete process.env.ALLOW_PRIVATE_WEBHOOKS; });

  it('subscribes a device, takes a schedule, and delivers the due reminder encrypted to it', async () => {
    const repo = await openRepo('wp-1'); const deps: SyncDeps = { repo, fetch, base, newId: () => Math.random().toString(36).slice(2) };
    await signIn(deps, 'register', `wp${Date.now()}@example.com`, 'correct horse battery');
    const tok = (await repo.sync.get<{ token: string }>('account'))!.token;
    const api = async (p: string, body: object = {}) => { const r = await fetch(`${base}/api/push/${p}`, { method: 'POST', headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() as any }; };
    const key = await api('key'); expect(u(key.json.key).length).toBe(65);
    expect((await api('schedule', { items: [{ id: 'x', at: 1 }] })).status).toBe(409); // nothing subscribed yet
    expect((await api('subscribe', { subscription: { endpoint: 'ftp://nope', p256dh: 'a', auth: 'b' } })).status).toBe(400);
    const ua = createECDH('prime256v1'); ua.generateKeys(); const authSecret = Buffer.from('0123456789abcdef');
    expect((await api('subscribe', { subscription: { endpoint: pushUrl, p256dh: ua.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url') } })).status).toBe(200);
    expect((await api('schedule', { items: [{ id: 'r1', at: Date.now() - 1000, title: 'Read chapter 4', noteId: 'n9' }, { id: 'r2', at: Date.now() + 3_600_000, title: 'Later', noteId: 'n8' }] })).json.count).toBe(2);
    const { runPush } = await dyn('../server/webpush.mjs'); expect(await runPush(store, { subject: 'mailto:t@example.com' })).toBe(1);
    expect(got.length).toBe(1); expect(got[0].auth).toMatch(/^vapid t=.+, k=/);
    expect(JSON.parse(receive(got[0].body, ua.getPrivateKey(), ua.getPublicKey(), authSecret))).toMatchObject({ title: 'Read chapter 4', noteId: 'n9' });
    expect(got[0].body.includes(Buffer.from('Read chapter 4'))).toBe(false); // the push service only sees ciphertext
    await api('unsubscribe', { endpoint: pushUrl }); expect((await api('schedule', { items: [] })).status).toBe(409);
    const anon = await fetch(`${base}/api/push/key`, { method: 'POST' }); expect(anon.status).toBe(401);
  });
});
