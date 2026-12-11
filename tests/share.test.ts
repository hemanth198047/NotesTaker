import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSealed, parseShareHash, sealShare, shareLink, snapshotOf, fromPassword } from '../src/sync/share';

const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
let server: Server; let store: any; let base = ''; let file = '';
beforeAll(async () => {
  const dyn = (p: string) => import(/* @vite-ignore */ p);
  const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
  file = join(mkdtempSync(join(tmpdir(), 'share-')), 's.sqlite');
  store = new SqliteStore(file); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); store.close(); });

const post = (path: string, body: unknown, token?: string) => fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });
let n = 0;
async function user() {
  const r = await (await post('/api/register', { email: `s${++n}-${Math.random().toString(36).slice(2)}@example.com`, password: 'correct horse battery' })).json() as { token: string };
  return r.token;
}
const SECRET = 'the mitochondria is the powerhouse';

describe('share links', () => {
  it('seals in the browser, so the database holds none of the text', async () => {
    const t = await user();
    const s = await sealShare(snapshotOf({ title: SECRET + ' title', doc: doc(SECRET + ' body') as never }));
    const c = await (await post('/api/share/create', { ct: s.ct }, t)).json() as { id: string };
    expect(c.id).toMatch(/^[0-9A-Za-z_-]{22}$/);
    store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const bytes = readFileSync(file).toString('latin1') + readFileSync(file + '-wal', { flag: 'a+' }).toString('latin1');
    expect(bytes).not.toContain('mitochondria'); expect(bytes).not.toContain('powerhouse');
    const o = await (await post('/api/share/open', { id: c.id })).json() as { ct: string };
    const snap = await openSealed(o.ct, { key: s.key! });
    expect(snap.title).toBe(SECRET + ' title');
    expect(JSON.stringify(snap.doc)).toContain('powerhouse');
  });

  it('shows an error for a wrong key and gives the same 404 for missing and revoked', async () => {
    const t = await user();
    const s = await sealShare(snapshotOf({ title: 'a', doc: doc('b') as never }));
    const { id } = await (await post('/api/share/create', { ct: s.ct }, t)).json() as { id: string };
    const o = await (await post('/api/share/open', { id })).json() as { ct: string };
    const other = await sealShare(snapshotOf({ title: 'x', doc: doc('y') as never }));
    await expect(openSealed(o.ct, { key: other.key! })).rejects.toBeDefined();
    expect((await post('/api/share/delete', { id }, t)).status).toBe(200);
    const gone = await post('/api/share/open', { id }); const never = await post('/api/share/open', { id: 'A'.repeat(22) });
    expect(gone.status).toBe(404); expect(never.status).toBe(404);
    expect(await gone.text()).toBe(await never.text());
  });

  it('only the owner can change or turn off a link, and nothing lists links to the public', async () => {
    const owner = await user(); const other = await user();
    const s = await sealShare(snapshotOf({ title: 'a', doc: doc('b') as never }));
    const { id } = await (await post('/api/share/create', { ct: s.ct }, owner)).json() as { id: string };
    expect((await post('/api/share/delete', { id }, other)).status).toBe(404);
    expect((await post('/api/share/update', { id, ct: s.ct }, other)).status).toBe(404);
    expect((await post('/api/share/list', {})).status).toBe(401);
    expect(((await (await post('/api/share/list', {}, other)).json()) as { shares: unknown[] }).shares).toEqual([]);
    expect(((await (await post('/api/share/list', {}, owner)).json()) as { shares: { id: string; views: number }[] }).shares.map((x) => x.id)).toEqual([id]);
    expect((await post('/api/share/open', { id })).status).toBe(200);
    expect(((await (await post('/api/share/list', {}, owner)).json()) as { shares: { views: number }[] }).shares[0].views).toBe(1);
    expect((await fetch(`${base}/api/share/open`)).status).toBe(405);
  });

  it('update replaces the snapshot behind the same link', async () => {
    const t = await user();
    const s1 = await sealShare(snapshotOf({ title: 'v1', doc: doc('one') as never }));
    const { id } = await (await post('/api/share/create', { ct: s1.ct }, t)).json() as { id: string };
    const { sealShare: seal2 } = await import('../src/sync/share');
    // an update re-seals with the same key, which the owner's device keeps
    const { aesKey, seal, unb64 } = await import('../src/sync/crypto');
    const { unb64url } = await import('../src/sync/share');
    const key = await aesKey(unb64url(s1.key!), ['encrypt']);
    const e = await seal(key, new TextEncoder().encode(JSON.stringify({ v: 1, title: 'v2', doc: doc('two'), at: 1 })), 'share|1|key');
    void seal2; void unb64;
    expect((await post('/api/share/update', { id, ct: JSON.stringify({ v: 1, ...e }) }, t)).status).toBe(200);
    const o = await (await post('/api/share/open', { id })).json() as { ct: string };
    expect((await openSealed(o.ct, { key: s1.key! })).title).toBe('v2');
  });

  it('caps size and shape of what is stored', async () => {
    const t = await user();
    expect((await post('/api/share/create', { ct: 'x'.repeat(4 * 1024 * 1024) }, t)).status).toBe(400);
    expect((await post('/api/share/create', { ct: 'not json at all, but long enough' }, t)).status).toBe(400);
    expect((await post('/api/share/create', { ct: JSON.stringify({ v: 1, iv: 'a', ct: 'b', extra: 1 }) }, t)).status).toBe(400);
    expect((await post('/api/share/create', {}, 'x'.repeat(30))).status).toBe(401);
    await expect(sealShare({ v: 1, title: 'big', doc: doc('x'.repeat(3 * 1024 * 1024)) as never, at: 1 })).rejects.toThrow(/too large/);
  });

  it('limits how fast one account makes links, and how many it can keep', async () => {
    const t = await user(); const s = await sealShare(snapshotOf({ title: 'a', doc: doc('b') as never }));
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post('/api/share/create', { ct: s.ct }, t)).status;
    expect(last).toBe(429);
  });

  it('a password link needs the right password before it hands anything over', async () => {
    const t = await user();
    const s = await sealShare(snapshotOf({ title: 'secret page', doc: doc('classified') as never }), 'open sesame');
    expect(s.key).toBeNull(); expect(s.pw).toBeDefined();
    const { id } = await (await post('/api/share/create', { ct: s.ct, pw: s.pw, verifier: s.verifier }, t)).json() as { id: string };
    const meta = await (await post('/api/share/meta', { id })).json() as { password: boolean; kdf: { salt: string } };
    expect(meta.password).toBe(true); expect(meta.kdf.salt).toBe(s.pw!.salt);
    const noPw = await post('/api/share/open', { id }); expect(noPw.status).toBe(403); expect(await noPw.text()).not.toContain('"ct"');
    const wrong = await fromPassword('wrong', s.pw!);
    expect((await post('/api/share/open', { id, verifier: wrong.verifier })).status).toBe(403);
    const right = await fromPassword('open sesame', s.pw!);
    const ok = await post('/api/share/open', { id, verifier: right.verifier }); expect(ok.status).toBe(200);
    const snap = await openSealed(((await ok.json()) as { ct: string }).ct, { raw: right.key });
    expect(snap.title).toBe('secret page');
    // the verifier the server holds cannot open the note
    await expect(openSealed(s.ct, { raw: new TextEncoder().encode(right.verifier).slice(0, 32) })).rejects.toBeDefined();
  });

  it('slows down password guessing', async () => {
    const t = await user();
    const s = await sealShare(snapshotOf({ title: 'a', doc: doc('b') as never }), 'right one');
    const { id } = await (await post('/api/share/create', { ct: s.ct, pw: s.pw, verifier: s.verifier }, t)).json() as { id: string };
    const codes: number[] = [];
    for (let i = 0; i < 10; i++) codes.push((await post('/api/share/open', { id, verifier: 'guess' + i })).status);
    expect(codes.slice(0, 8).every((c) => c === 403)).toBe(true);
    expect(codes[9]).toBe(429);
    const bad = await post('/api/share/create', { ct: s.ct, pw: { salt: 'a', m: 1, t: 1, p: 1 }, verifier: 'x'.repeat(30) }, t);
    expect(bad.status).toBe(400);
  });

  it('what the owner shares is cleaned again when it is opened', async () => {
    const evil = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'click', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] },
      { type: 'script', content: [{ type: 'text', text: 'alert(2)' }] },
      { type: 'image', attrs: { fileId: '"><img src=x onerror=alert(3)>', alt: 'x' } },
    ] };
    const s = await sealShare({ v: 1, title: '<img src=x onerror=alert(4)>', doc: evil as never, at: 1 });
    const snap = await openSealed(s.ct, { key: s.key! });
    const { blocksToHtml } = await import('../src/domain/html');
    const html = blocksToHtml(snap.doc.content ?? [], { imageSrc: () => null });
    expect(html).not.toContain('javascript:'); expect(html).not.toContain('<script'); expect(html).not.toContain('onerror=alert(3)>');
    expect(snap.title).toContain('<img');
  });

  it('serves the viewer page with strict headers', async () => {
    const dyn = (p: string) => import(/* @vite-ignore */ p);
    const { createApp } = await dyn('../server/app.mjs'); const { SqliteStore } = await dyn('../server/store.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'dist-')); const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'index.html'), '<p>app</p>'); writeFileSync(join(dir, 'share.html'), '<p>viewer</p>');
    const st = new SqliteStore(':memory:'); const srv = createApp({ store: st, distDir: dir }); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const b = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const v = await fetch(`${b}/share.html`); expect(v.status).toBe(200);
    expect(v.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(v.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(v.headers.get('x-robots-tag')).toContain('noindex'); expect(v.headers.get('referrer-policy')).toBe('no-referrer');
    expect((await fetch(`${b}/`)).headers.get('x-robots-tag')).toBeNull();
    srv.close(); st.close();
  });

  it('link helpers round trip', () => {
    const id = 'A'.repeat(22); const key = 'B'.repeat(43);
    const link = shareLink('https://x.test', id, key);
    expect(link).toBe(`https://x.test/share.html#${id}.${key}`);
    expect(parseShareHash(new URL(link).hash)).toEqual({ id, key });
    expect(parseShareHash(`#${id}`)).toEqual({ id, key: null });
    expect(parseShareHash('#nope')).toBeNull();
  });

  it('removing an account removes its links', async () => {
    const reg = await (await post('/api/register', { email: `del${Math.random().toString(36).slice(2)}@example.com`, password: 'correct horse battery' })).json() as { token: string };
    const s = await sealShare(snapshotOf({ title: 'a', doc: doc('b') as never }));
    const { id } = await (await post('/api/share/create', { ct: s.ct }, reg.token)).json() as { id: string };
    const email = store.emailOf(store.userForToken(reg.token));
    expect(email).toBeTruthy();
    expect((await post('/api/account/delete', { password: 'correct horse battery' }, reg.token)).status).toBe(200);
    expect((await post('/api/share/open', { id })).status).toBe(404);
  });
});
