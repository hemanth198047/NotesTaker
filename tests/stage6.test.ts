import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, readZip, writeZip, ZipError } from '../src/domain/zip';
import { enmlToMarkdown, parseEnex, planMarkdownFiles, trimCommonFolder, exportMarkdownZip } from '../src/domain/importers';
import { markdownToDoc } from '../src/domain/markdown';
import { dueReminders, markReminded, presetTimes, reminderOf, upcomingReminders, withReminder } from '../src/domain/reminders';
import { createNote } from '../src/domain/notes';

const enc = new TextEncoder(); const dec = new TextDecoder();

describe('zip', () => {
  it('round-trips names, bytes and non-ASCII names', async () => {
    const z = writeZip([{ name: 'a/b.md', data: enc.encode('hello') }, { name: 'ü/ñ.txt', data: enc.encode('x'.repeat(5000)) }]);
    const r = await readZip(z);
    expect(r.files.map((f) => f.name)).toEqual(['a/b.md', 'ü/ñ.txt']); expect(dec.decode(r.files[0].data)).toBe('hello'); expect(r.files[1].data.length).toBe(5000);
  });
  it('matches a known crc32', () => { expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926); });
  it('reads a real deflate zip made by the zip tool', async () => {
    const { execFileSync } = await import('node:child_process'); const { mkdtempSync, writeFileSync, readFileSync, mkdirSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
    const d = mkdtempSync(join(tmpdir(), 'zt-')); mkdirSync(join(d, 'sub')); writeFileSync(join(d, 'sub', 'n.md'), '# Title\n\n' + 'word '.repeat(2000));
    try { execFileSync('zip', ['-qr', 'out.zip', 'sub'], { cwd: d }); } catch { return; } // no zip tool here: the other tests still cover the reader
    const r = await readZip(new Uint8Array(readFileSync(join(d, 'out.zip'))));
    expect(r.files.map((f) => f.name)).toEqual(['sub/n.md']); expect(dec.decode(r.files[0].data)).toContain('word word');
  });
  it('drops path tricks and macOS clutter, refuses non-zips', async () => {
    const z = writeZip([{ name: '../evil.md', data: enc.encode('x') }, { name: '/abs.md', data: enc.encode('y') }, { name: '__MACOSX/._a', data: enc.encode('z') }, { name: 'ok.md', data: enc.encode('k') }]);
    const r = await readZip(z); expect(r.files.map((f) => f.name)).toEqual(['abs.md', 'ok.md']);
    await expect(readZip(enc.encode('not a zip at all, just text'))).rejects.toBeInstanceOf(ZipError);
  });
  it('enforces size and count limits', async () => {
    const z = writeZip([{ name: 'big.md', data: new Uint8Array(2000) }, { name: 'b.md', data: new Uint8Array(10) }]);
    expect((await readZip(z, { entries: 10, entryBytes: 1000, totalBytes: 100000 })).skipped[0]).toMatch(/too large/);
    await expect(readZip(z, { entries: 1, entryBytes: 5000, totalBytes: 100000 })).rejects.toThrow(/more than/);
    await expect(readZip(z, { entries: 10, entryBytes: 5000, totalBytes: 1500 })).rejects.toThrow(/too large/);
  });
  it('does not let a lying size header expand a bomb', async () => {
    const { deflateRawSync } = await import('node:zlib'); const payload = deflateRawSync(Buffer.alloc(5_000_000));
    const base = writeZip([{ name: 'bomb.md', data: new Uint8Array(payload) }]); const dv = new DataView(base.buffer); // method 8, claim a tiny size
    dv.setUint16(8, 8, true); dv.setUint32(22, 100, true);
    const cd = base.length - 22 - 46 - 'bomb.md'.length; dv.setUint16(cd + 10, 8, true); dv.setUint32(cd + 24, 100, true);
    await expect(readZip(base, { entries: 10, entryBytes: 1_000_000, totalBytes: 10_000_000 })).rejects.toThrow(/too large/);
  });
});

describe('Evernote import', () => {
  const enex = `<?xml version="1.0"?><en-export><note><title>Cell &amp; Biology</title><content><![CDATA[<?xml version="1.0"?><en-note><div><b>Bold</b> and <i>it</i> with <a href="https://example.com/a?b=1&amp;c=2">a link</a></div><h2>Part</h2><ul><li>one</li><li>two<ul><li>deep</li></ul></li></ul><ol><li>first</li><li>second</li></ol><div><en-todo checked="true"/>done thing</div><div><en-todo/>open thing</div><div><en-media hash="abc" type="image/png"/></div><table><tr><td>a</td><td>b</td></tr></table><div>script <a href="javascript:alert(1)">bad</a></div></en-note>]]></content><created>20240305T101500Z</created><updated>20240306T000000Z</updated><tag>bio</tag><tag>Exam 1</tag><resource><data>AAAA</data></resource></note><note><title></title><content><![CDATA[<en-note><div>second</div></en-note>]]></content></note></en-export>`;
  it('turns notes into Markdown with tags, dates and a count of lost attachments', () => {
    const p = parseEnex(enex); expect(p.notes).toHaveLength(2);
    const n = p.notes[0];
    expect(n.title).toBe('Cell & Biology'); expect(n.tags).toEqual(['bio', 'exam-1']);
    expect(n.created).toBe(Date.UTC(2024, 2, 5, 10, 15, 0)); expect(n.updated).toBe(Date.UTC(2024, 2, 6));
    expect(n.md).toContain('**Bold** and *it* with [a link](https://example.com/a?b=1&c=2)');
    expect(n.md).toContain('## Part'); expect(n.md).toContain('- one'); expect(n.md).toContain('  - deep'); expect(n.md).toContain('1. first'); expect(n.md).toContain('2. second');
    expect(n.md).toContain('- [x] done thing'); expect(n.md).toContain('- [ ] open thing'); expect(n.md).toContain('| a | b |');
    expect(n.md).not.toContain('javascript:'); expect(p.attachmentsLost).toBe(1); expect(p.notes[1].title).toBe('Untitled');
  });
  it('the Markdown becomes a real document with tasks and a list', () => {
    const { doc } = markdownToDoc(parseEnex(enex).notes[0].md, 'x'); const types = JSON.stringify(doc);
    expect(types).toContain('taskItem'); expect(types).toContain('bulletList'); expect(types).toContain('orderedList');
  });
  it('survives broken input', () => { expect(parseEnex('<note><title>x</title></note>').notes[0].md).toBe(''); expect(parseEnex('garbage').notes).toEqual([]); expect(enmlToMarkdown('<div><b>unclosed').md).toContain('unclosed'); });
});

describe('folders, Notion and Obsidian', () => {
  it('Notion: ids are stripped from names, folders become notebooks, CSVs and pictures are left out', () => {
    const p = planMarkdownFiles([
      { path: 'Export-abc/Biology 0123456789abcdef0123456789abcdef/Cells 1123456789abcdef0123456789abcdef.md', text: '# Cells\n\nbody' },
      { path: 'Export-abc/Biology 0123456789abcdef0123456789abcdef/pic.png', text: '' },
      { path: 'Export-abc/Tasks 2123456789abcdef0123456789abcdef.csv', text: 'a,b' },
      { path: 'Export-abc/Home 3123456789abcdef0123456789abcdef.md', text: 'hi' },
    ], 'notion');
    const t = trimCommonFolder(p.notes);
    expect(t.map((n) => [n.title, n.folder.join('/')])).toEqual([['Cells', 'Biology'], ['Home', '']]);
    expect(p.skipped).toHaveLength(2); expect(p.attachmentsLost).toBe(1);
  });
  it('Obsidian: front matter tags and dates are read, hidden folders skipped, other properties kept', () => {
    const p = planMarkdownFiles([
      { path: 'vault/.obsidian/app.md', text: 'x' }, { path: 'vault/.trash/old.md', text: 'x' },
      { path: 'vault/Notes/Plan.md', text: '---\ntags: [study, "exam/one"]\ncreated: 2024-01-02\nstatus: draft\n---\n# Plan\n\nSee [[Other]] and #inline' },
    ], 'obsidian');
    expect(p.notes).toHaveLength(1); const n = p.notes[0];
    expect(n.tags).toEqual(['study', 'exam/one']); expect(n.created).toBe(Date.parse('2024-01-02')); expect(n.pairs).toEqual([['status', 'draft']]); expect(n.folder).toEqual(['vault', 'Notes']);
    expect(trimCommonFolder(p.notes)[0].folder).toEqual(['Notes']);
  });
  it('plain Markdown keeps the folders it was given and ignores a lone top folder only when asked', () => {
    const p = planMarkdownFiles([{ path: 'a/x.md', text: 'x' }, { path: 'b/y.txt', text: 'y' }, { path: 'z.md', text: 'z' }], 'markdown');
    expect(p.notes.map((n) => n.folder.join('/'))).toEqual(['a', 'b', '']); expect(trimCommonFolder(p.notes).map((n) => n.folder.join('/'))).toEqual(['a', 'b', '']);
  });
});

describe('open-format export', () => {
  it('writes unique, safe file names in notebook folders with front matter, and the files read back', async () => {
    const mk = (id: string, title: string, nb: string | null) => ({ id, title, text: 'body', tags: ['t1'], notebookId: nb, createdAt: 1, updatedAt: 2, md: `body of ${id}` });
    const z = await readZip(exportMarkdownZip([mk('1', 'Same', 'n'), mk('2', 'Same', 'n'), mk('3', 'a/b:c*?', null), mk('4', '', 'n')], (id) => (id ? ['Bio', 'Sub/..'] : [])));
    const names = z.files.map((f) => f.name);
    expect(names).toEqual(['Bio/Sub ../Same.md'.replace('Sub ../', 'Sub ../'), 'Bio/Sub ../Same 2.md', 'a b c.md', 'Bio/Sub ../body.md'].map((n) => n));
    expect(names.every((n) => !n.includes('..') || n.includes('Sub ..'))).toBe(true);
    const text = dec.decode(z.files[0].data); expect(text).toMatch(/^---\ntags: \["t1"\]\ncreated: 1970/); expect(text).toContain('body of 1');
  });
});

describe('reminders', () => {
  const note = (props = {}) => ({ ...createNote({ deviceId: 'd', title: 't', properties: props }) });
  it('sets, reads and removes a reminder without touching other properties', () => {
    const n = note({ fields: { a: 1 } }); const p = withReminder(n, 5000); expect(reminderOf({ properties: p })).toEqual({ at: 5000, done: false }); expect(p.fields).toEqual({ a: 1 });
    expect(withReminder({ properties: p }, null)).toEqual({ fields: { a: 1 }, inlineTags: [] });
  });
  it('announces a due reminder once, skips future and trashed notes', () => {
    const a = { ...note(), properties: { remindAt: 1000 } }; const b = { ...note(), properties: { remindAt: 9000 } }; const c = { ...note(), state: 'trashed' as const, properties: { remindAt: 500 } };
    expect(dueReminders([a, b, c], 2000).map((n) => n.id)).toEqual([a.id]);
    const done = { ...a, properties: markReminded(a) }; expect(dueReminders([done], 2000)).toEqual([]);
    expect(upcomingReminders([a, b, done, c]).map((n) => n.id)).toEqual([a.id, b.id]);
    expect(dueReminders([{ ...done, properties: withReminder(done, 1500) }], 2000)).toHaveLength(1); // a new time re-arms it
  });
  it('quick choices are in the future and in order', () => { const now = new Date(2026, 5, 3, 10, 0).getTime(); const p = presetTimes(now); expect(p.every((x) => x.at > now)).toBe(true); expect(p.map((x) => x.at)).toEqual([...p.map((x) => x.at)].sort((x, y) => x - y)); expect(new Date(p[p.length - 1].at).getDay()).toBe(1); });
});

/* ---------------------------------------------------------------- server */
let server: Server; let store: any; let base = ''; let hookServer: Server; let hookBase = ''; const received: { sig: string; body: string }[] = [];
beforeAll(async () => {
  process.env.ALLOW_PRIVATE_WEBHOOKS = '1';
  const dyn = (p: string) => import(/* @vite-ignore */ p);
  const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
  store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  hookServer = createServer((req, res) => { const parts: Buffer[] = []; req.on('data', (c) => parts.push(c)); req.on('end', () => { received.push({ sig: String(req.headers['x-marginalia-signature']), body: Buffer.concat(parts).toString() }); res.writeHead(204); res.end(); }); });
  await new Promise<void>((r) => hookServer.listen(0, '127.0.0.1', r)); hookBase = `http://127.0.0.1:${(hookServer.address() as AddressInfo).port}/h`;
});
afterAll(() => { delete process.env.ALLOW_PRIVATE_WEBHOOKS; server.close(); hookServer.close(); store.close(); });
let n = 0;
const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => { const r = await fetch(`${base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined && typeof body !== 'string' ? { 'content-type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, json: (await r.json().catch(() => ({}))) as any }; };
const user = async () => (await call('POST', '/api/register', undefined, { email: `c${++n}-${Math.random().toString(36).slice(2)}@example.com`, password: 'correct horse battery' })).json.token as string;
const mkToken = async (t: string, scope: string, name = 'x') => (await call('POST', '/api/tokens/create', t, { name, scope })).json;

describe('API tokens, email-in and the public API', () => {
  it('a token adds a note that then arrives through normal sync, with the right shape', async () => {
    const u = await user(); const tk = (await mkToken(u, 'write')).token as string; expect(tk).toMatch(/^mrg_/);
    const r = await call('POST', '/api/v1/notes', tk, { title: 'From API', text: 'line one\n\nline two', tags: ['api'] }); expect(r.status).toBe(201);
    const s = await call('POST', '/api/sync', u, { cursor: 0, changes: [] }); const rec = s.json.changes.find((c: any) => c.id === r.json.id);
    expect(rec.data.title).toBe('From API'); expect(rec.data.tags).toEqual(['api']); expect(rec.data.doc.content[0].content[0].text).toBe('line one'); expect(rec.data.properties.source).toBe('api');
    const { cleanNote } = await import('../src/sync/clean'); expect(cleanNote(rec.data)).not.toBeNull();
  });
  it('a note can carry pictures: real images only, stored as attachments that arrive through sync (J01)', async () => {
    const u = await user(); const tk = (await mkToken(u, 'write')).token as string;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const r = await call('POST', '/api/v1/notes', tk, { title: 'Shot', images: [{ name: 'a b!.png', data: png.toString('base64') }, { name: 'evil.png', data: Buffer.from('<script>alert(1)</script>').toString('base64') }] });
    expect(r.status).toBe(201);
    const s = await call('POST', '/api/sync', u, { cursor: 0, changes: [] });
    const files = s.json.changes.filter((c: any) => c.coll === 'files'); expect(files).toHaveLength(1);
    const f = files[0].data; expect(f.kind).toBe('image'); expect(f.mime).toBe('image/png'); expect(f.name).toBe('a b.png'); expect(f.noteId).toBe(r.json.id);
    const note = s.json.changes.find((c: any) => c.id === r.json.id).data;
    expect(note.doc.content.at(-1)).toEqual({ type: 'image', attrs: { fileId: f.id, alt: 'a b.png' } });
    const { cleanFileRec, cleanNote } = await import('../src/sync/clean'); expect(cleanFileRec(f)).not.toBeNull(); expect(cleanNote(note)).not.toBeNull();
    const blob = await fetch(`${base}/api/blob/${f.blobHash}`, { headers: { authorization: `Bearer ${u}` } }); expect(blob.status).toBe(200); expect(Buffer.from(await blob.arrayBuffer()).equals(png)).toBe(true);
  });
  it('the secret is stored only as a hash, shown once, and a deleted token stops working', async () => {
    const u = await user(); const t = await mkToken(u, 'inbox', 'mail');
    expect(JSON.stringify(store.db.prepare('SELECT * FROM api_tokens').all())).not.toContain(t.token);
    expect(JSON.stringify((await call('POST', '/api/tokens/list', u, {})).json)).not.toContain(t.token);
    expect((await call('POST', '/api/inbox', t.token, { subject: 's', text: 't' })).status).toBe(201);
    expect((await call('POST', '/api/tokens/delete', u, { id: t.row.id })).status).toBe(200);
    expect((await call('POST', '/api/inbox', t.token, { subject: 's', text: 't' })).status).toBe(401);
  });
  it('scopes: inbox adds only, read reads only, neither can reach sync or account endpoints', async () => {
    const u = await user(); const inbox = (await mkToken(u, 'inbox')).token; const read = (await mkToken(u, 'read')).token; const write = (await mkToken(u, 'write')).token;
    const made = (await call('POST', '/api/v1/notes', write, { title: 'A', text: 'secret body' })).json.id;
    expect((await call('GET', '/api/v1/notes', inbox)).status).toBe(403); expect((await call('POST', '/api/v1/notes', read, { title: 'x' })).status).toBe(403);
    const list = await call('GET', '/api/v1/notes', read); expect(list.json.notes.map((x: any) => x.id)).toContain(made);
    expect((await call('GET', `/api/v1/notes/${made}`, read)).json.text).toBe('secret body'); expect((await call('GET', '/api/v1/notes/nope1', read)).status).toBe(404);
    for (const p of ['/api/sync', '/api/share/list', '/api/tokens/list', '/api/account/delete', '/api/spaces/list']) expect((await call('POST', p, write, {})).status).toBe(401);
    expect((await call('GET', '/api/v1/notes')).status).toBe(401); expect((await call('GET', '/api/v1/notes', 'mrg_' + 'a'.repeat(40))).status).toBe(401);
  });
  it('an inbox token cannot choose tags; email mode records the sender, accepts forms and Postmark-style fields', async () => {
    const u = await user(); const inbox = (await mkToken(u, 'inbox')).token; const read = (await mkToken(u, 'read')).token;
    await call('POST', '/api/inbox', inbox, { subject: 'Hello', text: 'body', from: 'a@b.c', tags: ['sneaky'] });
    await call('POST', '/api/inbox', inbox, 'subject=Form&body-plain=formbody&from=x%40y.z', { 'content-type': 'application/x-www-form-urlencoded' });
    await call('POST', '/api/inbox', inbox, { Subject: 'PM', TextBody: 'pmbody' });
    const l = (await call('GET', '/api/v1/notes', read)).json.notes; const by = (t: string) => l.find((x: any) => x.title === t);
    expect(by('Hello').tags).toEqual(['email']); expect(by('Hello').text).toContain('From: a@b.c'); expect(by('Form').text).toContain('formbody'); expect(by('PM').text).toBe('pmbody');
    expect((await call('POST', '/api/inbox', inbox, {})).status).toBe(400);
  });
  it('never returns locked or trashed notes, and refuses encrypted accounts', async () => {
    const u = await user(); const w = (await mkToken(u, 'write')).token; const now = Date.now();
    const rec = (id: string, extra: object) => ({ cid: `c-${id}`, coll: 'notes', id, baseRev: 0, deleted: false, data: { id, title: id, doc: { type: 'doc', content: [] }, text: 't', tags: [], rev: 1, ...extra } });
    await call('POST', '/api/sync', u, { cursor: 0, changes: [rec('lockedone', { lock: { x: 1 } }), rec('trashedone', { state: 'trashed' }), rec('plainone', {})] });
    const ids = (await call('GET', '/api/v1/notes', w)).json.notes.map((x: any) => x.id); expect(ids).toEqual(['plainone']); expect((await call('GET', '/api/v1/notes/lockedone', w)).status).toBe(404);
    void now;
    const e = await user(); const et = (await mkToken(e, 'write')).token; await call('POST', '/api/encryption/enable', e, { kid: 'c'.repeat(16), bundle: { x: 1 } });
    expect((await call('GET', '/api/v1/notes', et)).status).toBe(409); expect((await call('POST', '/api/v1/notes', et, { title: 'x' })).status).toBe(409);
  });
  it('limits: 20 tokens, validates names and scopes, rate limit per token, removal with the account', async () => {
    const u = await user(); expect((await call('POST', '/api/tokens/create', u, { name: '', scope: 'read' })).status).toBe(400); expect((await call('POST', '/api/tokens/create', u, { name: 'x', scope: 'admin' })).status).toBe(400);
    for (let i = 0; i < 20; i++) expect((await mkToken(u, 'inbox', `t${i}`)).token).toBeTruthy();
    expect((await call('POST', '/api/tokens/create', u, { name: 'one more', scope: 'inbox' })).status).toBe(409);
    const v = await user(); const t = (await mkToken(v, 'inbox')).token; let last = 0; for (let i = 0; i < 62; i++) last = (await call('POST', '/api/inbox', t, { text: 'x' })).status; expect(last).toBe(429);
    expect((await call('POST', '/api/account/delete', v, { password: 'correct horse battery' })).status).toBe(200); expect(store.db.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id NOT IN (SELECT id FROM users)').get().n).toBe(0);
  });
});

describe('webhooks', () => {
  it('rejects addresses on private networks and non-https when not testing', async () => {
    const { checkHookUrl, isPrivateAddress } = await import(/* @vite-ignore */ ['..', 'server', 'connect.mjs'].join('/')); const keep = process.env.ALLOW_PRIVATE_WEBHOOKS; delete process.env.ALLOW_PRIVATE_WEBHOOKS;
    try {
      for (const bad of ['http://example.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://10.1.2.3/x', 'https://[::1]/x', 'https://169.254.169.254/latest', 'https://user:pw@example.com/', 'ftp://example.com', 'nonsense', 'https://printer.local/x', 'https://[::ffff:10.0.0.1]/x']) expect(checkHookUrl(bad), bad).toBeTruthy();
      expect(checkHookUrl('https://example.com/hook')).toBeNull();
      for (const ip of ['0.0.0.0', '100.64.0.1', '172.16.5.5', '172.31.255.1', '192.168.1.1', '224.0.0.1', 'fd00::1', 'fe80::1']) expect(isPrivateAddress(ip), ip).toBe(true);
      for (const ip of ['8.8.8.8', '172.32.0.1', '1.1.1.1', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false);
    } finally { process.env.ALLOW_PRIVATE_WEBHOOKS = keep; }
  });
  it('sends a signed message with ids and titles when notes change, never the text, and stops after failures', async () => {
    const { createHmac } = await import('node:crypto'); const u = await user(); received.length = 0;
    const h = await call('POST', '/api/hooks/create', u, { url: hookBase }); expect(h.status).toBe(200);
    const changes = [{ cid: 'hk1', coll: 'notes', id: 'hooknote1', baseRev: 0, deleted: false, data: { id: 'hooknote1', title: 'Hook title', doc: { type: 'doc', content: [] }, text: 'TEXT-NOT-SENT', tags: [], rev: 1 } }];
    await call('POST', '/api/sync', u, { cursor: 0, changes });
    for (let i = 0; i < 40 && !received.length; i++) await new Promise((r) => setTimeout(r, 50));
    expect(received).toHaveLength(1); const msg = JSON.parse(received[0].body);
    expect(msg.event).toBe('note.changed'); expect(msg.notes).toEqual([{ id: 'hooknote1', title: 'Hook title', deleted: false }]); expect(received[0].body).not.toContain('TEXT-NOT-SENT');
    expect(received[0].sig).toBe(`sha256=${createHmac('sha256', h.json.secret).update(received[0].body).digest('hex')}`);
    for (let i = 0; i < 40 && (await call('POST', '/api/hooks/list', u, {})).json.hooks[0].lastStatus === null; i++) await new Promise((r) => setTimeout(r, 50));
    expect((await call('POST', '/api/hooks/list', u, {})).json.hooks[0].lastStatus).toBe(204);
    expect(JSON.stringify((await call('POST', '/api/hooks/list', u, {})).json)).not.toContain(h.json.secret);
    store.db.prepare('UPDATE hooks SET failures = 10').run(); received.length = 0;
    await call('POST', '/api/sync', u, { cursor: 0, changes: [{ ...changes[0], cid: 'hk2', id: 'hooknote2', data: { ...changes[0].data, id: 'hooknote2' } }] }); await new Promise((r) => setTimeout(r, 300));
    expect(received).toHaveLength(0);
  });
  it('a failing receiver is counted, a bad address and the 10-hook cap are refused, owners only', async () => {
    const u = await user(); const o = await user(); expect((await call('POST', '/api/hooks/create', u, { url: 'not a url' })).status).toBe(400);
    for (let i = 0; i < 10; i++) expect((await call('POST', '/api/hooks/create', u, { url: `${hookBase}${i}` })).status).toBe(200);
    expect((await call('POST', '/api/hooks/create', u, { url: hookBase })).status).toBe(409);
    const id = (await call('POST', '/api/hooks/list', u, {})).json.hooks[0].id; expect((await call('POST', '/api/hooks/delete', o, { id })).status).toBe(404); expect((await call('POST', '/api/hooks/delete', u, { id })).status).toBe(200);
    const dead = await user(); await call('POST', '/api/hooks/create', dead, { url: 'http://127.0.0.1:9/h' });
    await call('POST', '/api/sync', dead, { cursor: 0, changes: [{ cid: 'dead-1', coll: 'notes', id: 'deadnote1', baseRev: 0, deleted: false, data: { id: 'deadnote1', title: 't', doc: { type: 'doc', content: [] }, text: '', tags: [], rev: 1 } }] });
    for (let i = 0; i < 40 && (await call('POST', '/api/hooks/list', dead, {})).json.hooks[0].failures === 0; i++) await new Promise((r) => setTimeout(r, 50));
    expect((await call('POST', '/api/hooks/list', dead, {})).json.hooks[0].failures).toBeGreaterThan(0);
  });
});
