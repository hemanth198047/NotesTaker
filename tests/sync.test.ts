import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openRepo } from '../src/data/repo';
import { createNote } from '../src/domain/notes';
import { newId } from '../src/domain/ids';
import type { Note, Notebook } from '../src/domain/types';
import { canon, mergeNote, mergeNotebook, pick3 } from '../src/sync/merge';
import { signIn, signOut, deleteAccount, enableEncryption, disableEncryption, acceptEncryptionOff, unlockEncryption, syncOnce, readActivity, SyncError, type SyncDeps } from '../src/sync/engine';
import { cleanNote } from '../src/sync/clean';

const mkNote = (o: Omit<Parameters<typeof createNote>[0], 'deviceId'>) => createNote({ deviceId: 'dev-test', ...o });
const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const withText = (n: Note, t: string): Note => ({ ...n, doc: doc(t), text: t, rev: n.rev + 1, updatedAt: n.updatedAt + 5 });

let server: Server; let store: any; let base = '';
beforeAll(async () => {
  const dyn = (p: string) => import(/* @vite-ignore */ p);
  const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
  store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); store.close(); });

const post = (path: string, body: unknown, token?: string) => fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });
let counter = 0;
async function device(name: string) {
  const repo = await openRepo(`${name}-${++counter}`);
  const applied: { notes: string[]; notebooks: string[] }[] = [];
  const deps: SyncDeps = { repo, fetch, base, newId: () => newId(Date.now() + Math.floor(Math.random() * 1e6)), onApplied: (a) => applied.push(a) };
  return { repo, deps, applied, sync: () => syncOnce(deps) };
}
type Dev = Awaited<ReturnType<typeof device>>;
const email = () => `u${++counter}-${Math.random().toString(36).slice(2)}@example.com`;
const dumpNotes = async (d: Dev) => (await d.repo.allNotes()).map(({ rev: _r, deviceId: _d, ...n }) => n).sort((a, b) => a.id.localeCompare(b.id));
const converged = async (a: Dev, b: Dev) => { expect(canon(await dumpNotes(a))).toBe(canon(await dumpNotes(b))); expect(canon(await a.repo.allNotebooks())).toBe(canon(await b.repo.allNotebooks())); };
async function pair() {
  const a = await device('A'); const b = await device('B'); const e = email();
  await signIn(a.deps, 'register', e, 'correct horse battery');
  await signIn(b.deps, 'login', e, 'correct horse battery');
  return { a, b };
}

describe('merge rules', () => {
  const mk = (over: Partial<Note> = {}): Note => ({ ...mkNote({ title: 'T', now: 1000 }), id: 'note0001', ...over });
  const nid = () => 'copy0001';
  it('three-way choice', () => {
    expect(pick3(1, 1, 2)).toMatchObject({ value: 2, from: 'remote', conflict: false });
    expect(pick3(1, 2, 1)).toMatchObject({ value: 2, from: 'local', conflict: false });
    expect(pick3(1, 2, 2).conflict).toBe(false);
    expect(pick3(1, 2, 3)).toMatchObject({ value: 3, conflict: true });
  });
  it('canon ignores key order', () => { expect(canon({ a: 1, b: { c: 2, d: 3 } })).toBe(canon({ b: { d: 3, c: 2 }, a: 1 })); });
  it('different fields on both sides are both kept', () => {
    const b = mk(); const local = { ...b, pinned: true, tags: ['x'] }; const remote = { ...b, title: 'New title', color: null, favorite: true };
    const m = mergeNote(b, local, remote, nid);
    expect(m.merged).toMatchObject({ pinned: true, tags: ['x'], title: 'New title', favorite: true }); expect(m.copy).toBeNull(); expect(m.activity).toHaveLength(0);
  });
  it('same metadata field on both sides: the server wins and it is logged', () => {
    const b = mk(); const m = mergeNote(b, { ...b, title: 'Mine' }, { ...b, title: 'Theirs' }, nid);
    expect(m.merged.title).toBe('Theirs'); expect(m.activity[0]).toMatchObject({ kind: 'field' });
  });
  it('same body on both sides: keeps mine and saves theirs as a conflict copy', () => {
    const b = mk({ doc: doc('base'), text: 'base' }); const m = mergeNote(b, withText(b, 'mine'), withText(b, 'theirs'), nid);
    expect(m.merged.text).toBe('mine'); expect(m.copy).toMatchObject({ id: 'copy0001', text: 'theirs' }); expect(m.copy!.title).toContain('conflict copy'); expect(m.activity[0].kind).toBe('conflict-copy');
  });
  it('property values merge key by key', () => {
    const b = mk({ properties: { fields: { a: '1', b: '1' } } });
    const m = mergeNote(b, { ...b, properties: { fields: { a: '2', b: '1' } } }, { ...b, properties: { fields: { a: '1', b: '9' } } }, nid);
    expect(m.merged.properties.fields).toEqual({ a: '2', b: '9' });
  });
  it('notebooks merge field by field', () => {
    const b: Notebook = { id: 'nbk0001', name: 'N', emoji: null, hue: 1, parentId: null, sort: 0, examDate: null, createdAt: 1, updatedAt: 1, state: 'active' };
    expect(mergeNotebook(b, { ...b, hue: 3 }, { ...b, name: 'Renamed' }).merged).toMatchObject({ hue: 3, name: 'Renamed' });
  });
  it('untrusted records are cleaned', () => {
    const n = cleanNote({ ...mk(), doc: { type: 'doc', content: [{ type: 'script', content: [] }, { type: 'paragraph' }] }, color: 'javascript:alert(1)', tags: ['ok', 5], state: 'weird' })!;
    expect(n.color).toBeNull(); expect(n.tags).toEqual(['ok']); expect(n.state).toBe('active'); expect(JSON.stringify(n.doc)).not.toContain('script');
    expect(cleanNote({ id: '../x', doc: doc('a') })).toBeNull(); expect(cleanNote({ id: 'abc123', doc: 'nope' })).toBeNull();
  });
});

describe('two devices and a server', () => {
  it('a note made on A appears on B, and edits flow back', async () => {
    const { a, b } = await pair();
    const n = mkNote({ title: 'Cells', doc: doc('Mitochondria') }); await a.repo.putNote(n);
    expect((await a.sync()).pushed).toBe(1); await b.sync();
    expect((await b.repo.getNote(n.id))?.title).toBe('Cells'); expect(b.applied.at(-1)?.notes).toContain(n.id);
    await b.repo.putNote(withText((await b.repo.getNote(n.id))!, 'Mitochondria make ATP')); await b.sync(); await a.sync();
    expect((await a.repo.getNote(n.id))?.text).toBe('Mitochondria make ATP'); await converged(a, b);
  });
  it('first sign-in on a device that already has notes merges, it does not replace', async () => {
    const e = email(); const a = await device('A'); const b = await device('B');
    await a.repo.putNote(mkNote({ title: 'From A' })); await b.repo.putNote(mkNote({ title: 'From B' }));
    await signIn(a.deps, 'register', e, 'correct horse battery'); await a.sync();
    await signIn(b.deps, 'login', e, 'correct horse battery'); await b.sync(); await a.sync();
    expect((await a.repo.allNotes()).map((n) => n.title).sort()).toEqual(['From A', 'From B']); await converged(a, b);
  });
  it('both offline, different fields of one note: both changes survive', async () => {
    const { a, b } = await pair(); const n = mkNote({ title: 'Shared', doc: doc('body') }); await a.repo.putNote(n); await a.sync(); await b.sync();
    await a.repo.putNote({ ...(await a.repo.getNote(n.id))!, pinned: true, rev: 2 });
    await b.repo.putNote({ ...(await b.repo.getNote(n.id))!, tags: ['exam'], title: 'Shared (renamed)', rev: 2 });
    await a.sync(); await b.sync(); await a.sync();
    const got = (await a.repo.getNote(n.id))!; expect(got).toMatchObject({ pinned: true, tags: ['exam'], title: 'Shared (renamed)' });
    await converged(a, b);
  });
  it('both offline, same body: identical results everywhere and no text is lost', async () => {
    const { a, b } = await pair(); const n = mkNote({ title: 'Essay', doc: doc('draft') }); await a.repo.putNote(n); await a.sync(); await b.sync();
    await a.repo.putNote(withText((await a.repo.getNote(n.id))!, 'text written on A')); await b.repo.putNote(withText((await b.repo.getNote(n.id))!, 'text written on B'));
    await a.sync(); await b.sync(); await a.sync(); await b.sync();
    await converged(a, b);
    const all = await a.repo.allNotes(); const texts = all.map((x) => x.text);
    expect(all).toHaveLength(2); expect(texts).toContain('text written on A'); expect(texts).toContain('text written on B');
    expect(all.some((x) => x.title.includes('conflict copy'))).toBe(true);
    expect((await readActivity(b.repo)).some((x) => x.kind === 'conflict-copy')).toBe(true);
  });
  it('delete on A while B edits: the edit wins on both', async () => {
    const { a, b } = await pair(); const n = mkNote({ title: 'Doomed', doc: doc('x') }); await a.repo.putNote(n); await a.sync(); await b.sync();
    await a.repo.deleteNote(n.id); await b.repo.putNote(withText((await b.repo.getNote(n.id))!, 'edited on B'));
    await a.sync(); await b.sync(); await a.sync(); await b.sync();
    expect((await a.repo.getNote(n.id))?.text).toBe('edited on B'); await converged(a, b);
  });
  it('delete on A while B did nothing: deleted on B too', async () => {
    const { a, b } = await pair(); const n = mkNote({ title: 'Gone' }); await a.repo.putNote(n); await a.sync(); await b.sync();
    await a.repo.deleteNote(n.id); await a.sync(); await b.sync();
    expect(await b.repo.getNote(n.id)).toBeUndefined(); expect(b.applied.at(-1)?.notes).toContain(n.id); await converged(a, b);
  });
  it('edit on A and delete on B (the reverse): the edit wins on both', async () => {
    const { a, b } = await pair(); const n = mkNote({ title: 'Keep', doc: doc('x') }); await a.repo.putNote(n); await a.sync(); await b.sync();
    await a.repo.putNote(withText((await a.repo.getNote(n.id))!, 'edited on A')); await b.repo.deleteNote(n.id);
    await b.sync(); await a.sync(); await b.sync(); await a.sync();
    expect((await b.repo.getNote(n.id))?.text).toBe('edited on A'); await converged(a, b);
  });
  it('a pending outbox survives closing and reopening the database', async () => {
    const e = email(); const name = `persist-${++counter}`;
    let repo = await openRepo(name); let deps: SyncDeps = { repo, fetch, base, newId: () => newId() };
    await signIn(deps, 'register', e, 'correct horse battery');
    const n = mkNote({ title: 'Offline note' }); await repo.putNote(n); expect((await repo.sync.dirty()).length).toBe(1);
    repo.close(); repo = await openRepo(name); repo.setSyncOn(true); deps = { repo, fetch, base, newId: () => newId() };
    expect((await repo.sync.dirty()).length).toBe(1); await syncOnce(deps);
    const b = await device('B'); await signIn(b.deps, 'login', e, 'correct horse battery'); await b.sync();
    expect((await b.repo.getNote(n.id))?.title).toBe('Offline note');
  });
  it('retrying the same pushes does not create duplicates (idempotent by change id)', async () => {
    const e = email(); const reg = await (await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ email: e, password: 'correct horse battery' }) })).json();
    const n = mkNote({ title: 'Once' }); const body = JSON.stringify({ cursor: 0, changes: [{ cid: 'cid-0001', coll: 'notes', id: n.id, baseRev: 0, deleted: false, data: n }] });
    const call = async () => (await fetch(`${base}/api/sync`, { method: 'POST', headers: { authorization: `Bearer ${reg.token}` }, body })).json();
    const r1 = await call(); const r2 = await call();
    expect(r1.results[0]).toMatchObject({ status: 'ok', rev: 1 }); expect(r2.results[0]).toMatchObject({ status: 'ok', rev: 1, duplicate: true });
    expect(r2.changes.filter((c: any) => c.id === n.id)).toHaveLength(1);
  });
  it('a stale base revision is refused with the current record', async () => {
    const e = email(); const reg = await (await fetch(`${base}/api/register`, { method: 'POST', body: JSON.stringify({ email: e, password: 'correct horse battery' }) })).json();
    const n = mkNote({ title: 'V1' }); const push = async (cid: string, baseRev: number, data: Note) => (await (await fetch(`${base}/api/sync`, { method: 'POST', headers: { authorization: `Bearer ${reg.token}` }, body: JSON.stringify({ cursor: 0, changes: [{ cid, coll: 'notes', id: n.id, baseRev, deleted: false, data }] }) })).json()).results[0];
    expect((await push('cid-aaaa', 0, n)).status).toBe('ok');
    const stale = await push('cid-bbbb', 0, { ...n, title: 'V2' }); expect(stale.status).toBe('conflict'); expect(stale.current.data.title).toBe('V1');
  });
});

describe('server safety', () => {
  it('rejects a missing or wrong token', async () => {
    expect((await post('/api/sync', { cursor: 0, changes: [] })).status).toBe(401);
    expect((await post('/api/sync', { cursor: 0, changes: [] }, 'x'.repeat(43))).status).toBe(401);
    const a = await device('A'); await signIn(a.deps, 'register', email(), 'correct horse battery');
    await a.repo.sync.set('account', { email: 'x', token: 'y'.repeat(43), since: 0 });
    await expect(a.sync()).rejects.toMatchObject({ kind: 'auth' });
  });
  it('wrong password is refused, and a weak one cannot register', async () => {
    const e = email(); await post('/api/register', { email: e, password: 'correct horse battery' });
    expect((await post('/api/login', { email: e, password: 'wrong password!' })).status).toBe(401);
    expect((await post('/api/register', { email: email(), password: 'short' })).status).toBe(400);
    expect((await post('/api/register', { email: e, password: 'correct horse battery' })).status).toBe(409);
  });
  it('one user never sees another user\'s records', async () => {
    const x = await pair(); const y = await pair(); const secret = mkNote({ title: 'Secret of X', doc: doc('private') });
    await x.a.repo.putNote(secret); await x.a.sync(); await y.a.sync(); await y.b.sync();
    expect(await y.a.repo.getNote(secret.id)).toBeUndefined(); expect(await y.b.repo.getNote(secret.id)).toBeUndefined();
    // and a user cannot overwrite another user's record id: it is a separate record in their own partition
    await y.a.repo.putNote({ ...secret, title: 'Y writes same id' }); await y.a.sync(); await x.b.sync();
    expect((await x.b.repo.getNote(secret.id))?.title).toBe('Secret of X');
  });
  it('rejects malformed changes and oversized batches', async () => {
    const reg = await (await post('/api/register', { email: email(), password: 'correct horse battery' })).json();
    expect((await post('/api/sync', { cursor: 0, changes: [{ cid: 'a', coll: 'notes', id: 'abc', baseRev: 0, deleted: false, data: {} }] }, reg.token)).status).toBe(400);
    expect((await post('/api/sync', { cursor: 0, changes: [{ cid: 'cid-0001', coll: 'users', id: 'abcd', baseRev: 0, deleted: false, data: { id: 'abcd' } }] }, reg.token)).status).toBe(400);
    expect((await post('/api/sync', { cursor: 0, changes: Array.from({ length: 250 }, (_, i) => ({ cid: `cid-${i}xx`, coll: 'notes', id: `abcd${i}`, baseRev: 0, deleted: true })) }, reg.token)).status).toBe(400);
    expect((await fetch(`${base}/api/sync`, { method: 'POST', headers: { authorization: `Bearer ${reg.token}` }, body: '{nope' })).status).toBe(400);
  });
  it('signing out stops syncing', async () => {
    const a = await device('A'); await signIn(a.deps, 'register', email(), 'correct horse battery'); await signOut(a.deps);
    await expect(a.sync()).rejects.toBeInstanceOf(SyncError);
  });
});

// ---- Stage 4.3b: every other kind of data --------------------------------------------------
const cv = (id: string, nodes: object[] = [], edges: object[] = []) => ({ id, name: 'Map', nodes, edges, createdAt: 1000, updatedAt: 1000 });
const tn = (id: string, x: number, y: number) => ({ id, kind: 'text', x, y, w: 200, h: 100, text: id });
const card = (id: string, over: object = {}) => ({ id, algo: 'fsrs', due: 5000, last: 1000, reps: 1, lapses: 0, interval: 1, stability: 2, difficulty: 5, ease: 2.5, ...over });
const fileMeta = (id: string, noteId: string, size: number, over: object = {}) => ({ id, noteId, name: 'a.txt', mime: 'text/plain', size, kind: 'file', createdAt: 1000, ...over });
const setting = (d: Dev, k: string) => d.repo.getSetting<any>(k, null);

describe('canvases, properties, smart folders', () => {
  it('a canvas made on A appears on B; moving different cards on both keeps both moves', async () => {
    const { a, b } = await pair();
    await a.repo.setSetting('canvas:cvs0001', cv('cvs0001', [tn('nd01', 0, 0), tn('nd02', 300, 0)])); await a.repo.setSetting('canvasIds', ['cvs0001']);
    await a.sync(); await b.sync();
    expect((await setting(b, 'canvas:cvs0001')).nodes).toHaveLength(2); expect(await setting(b, 'canvasIds')).toEqual(['cvs0001']);
    const edit = async (d: Dev, id: string, x: number) => { const c = await setting(d, 'canvas:cvs0001'); await d.repo.setSetting('canvas:cvs0001', { ...c, nodes: c.nodes.map((n: any) => (n.id === id ? { ...n, x } : n)), updatedAt: c.updatedAt + 1 }); };
    await edit(a, 'nd01', 111); await edit(b, 'nd02', 222);
    await a.sync(); await b.sync(); await a.sync();
    for (const d of [a, b]) { const c = await setting(d, 'canvas:cvs0001'); expect(c.nodes.find((n: any) => n.id === 'nd01').x).toBe(111); expect(c.nodes.find((n: any) => n.id === 'nd02').x).toBe(222); }
  });
  it('deleting a canvas on A deletes it on B', async () => {
    const { a, b } = await pair();
    await a.repo.setSetting('canvas:cvs0002', cv('cvs0002')); await a.repo.setSetting('canvasIds', ['cvs0002']); await a.sync(); await b.sync();
    expect(await setting(b, 'canvas:cvs0002')).not.toBeNull();
    await a.repo.setSetting('canvas:cvs0002', null); await a.repo.setSetting('canvasIds', []); await a.sync(); await b.sync();
    expect(await setting(b, 'canvas:cvs0002')).toBeNull(); expect(await setting(b, 'canvasIds')).toEqual([]);
  });
  it('property definitions merge by id, and deleting one propagates', async () => {
    const { a, b } = await pair();
    const d1 = { id: 'prop001', name: 'Status', type: 'select', options: ['a'], updatedAt: 1 }; const d2 = { id: 'prop002', name: 'Due', type: 'date', options: [], updatedAt: 1 };
    await a.repo.setSetting('propdefs', { defs: [d1], updatedAt: 1 }); await a.sync(); await b.sync();
    await b.repo.setSetting('propdefs', { defs: [d1, d2], updatedAt: 2 }); await b.sync(); await a.sync();
    expect((await setting(a, 'propdefs')).defs.map((d: any) => d.id).sort()).toEqual(['prop001', 'prop002']);
    await a.repo.setSetting('propdefs', { defs: [d2], updatedAt: 3 }); await a.sync(); await b.sync();
    expect((await setting(b, 'propdefs')).defs.map((d: any) => d.id)).toEqual(['prop002']);
  });
  it('smart folders sync', async () => {
    const { a, b } = await pair();
    const q = { id: 'qry0001', name: 'Due soon', kind: 'smart', query: { text: '', tags: [], notebookId: null, states: ['active'] }, createdAt: 1 };
    await a.repo.setSetting('savedQueries', [q]); await a.sync(); await b.sync();
    expect(((await setting(b, 'savedQueries')) as any[]).map((x) => x.id)).toEqual(['qry0001']);
  });
});

describe('flashcards and attachments', () => {
  it('card ids that contain ":" sync; the more recent review wins; reviews are a union', async () => {
    const { a, b } = await pair(); const id = 'note0001:c:ab12';
    await a.repo.putCardState(card(id) as any); await a.sync(); await b.sync();
    expect((await b.repo.allCardStates()).map((c) => c.id)).toEqual([id]);
    await a.repo.putCardState(card(id, { last: 2000, reps: 2 }) as any); await b.repo.putCardState(card(id, { last: 3000, reps: 2, interval: 4 }) as any);
    await a.repo.addReview({ id: 'rv000001', cardId: id, at: 2000, grade: 3 } as any); await b.repo.addReview({ id: 'rv000002', cardId: id, at: 3000, grade: 4 } as any);
    await a.sync(); await b.sync(); await a.sync();
    for (const d of [a, b]) { expect((await d.repo.allCardStates())[0]).toMatchObject({ last: 3000, interval: 4 }); expect((await d.repo.allReviews()).map((r) => r.id).sort()).toEqual(['rv000001', 'rv000002']); }
  });
  it('an attachment arrives with its bytes, and is deleted everywhere when removed', async () => {
    const { a, b } = await pair(); const bytes = new Blob(['hello attachment bytes'], { type: 'text/plain' });
    await a.repo.putFile({ ...fileMeta('file0001', 'note0001', bytes.size), blob: bytes } as any); await a.sync(); await b.sync();
    const got = await b.repo.getFile('file0001'); expect(got).toBeTruthy(); expect(await got!.blob.text()).toBe('hello attachment bytes');
    await a.repo.deleteFiles(['file0001']); await a.sync(); await b.sync();
    expect(await b.repo.getFile('file0001')).toBeUndefined();
  });
  it('the same bytes are stored once on the server', async () => {
    const { a } = await pair(); const mk = (id: string) => ({ ...fileMeta(id, 'note0001', 5), blob: new Blob(['12345'], { type: 'text/plain' }) });
    const before = store.db.prepare('SELECT COUNT(*) AS n FROM blobs').get().n;
    await a.repo.putFile(mk('file0011') as any); await a.repo.putFile(mk('file0012') as any); await a.sync();
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM blobs').get().n).toBe(before + 1);
  });
  it('a file whose bytes the server lost is given up on, not retried forever, and later records still arrive', async () => {
    const { a, b } = await pair(); const bytes = new Blob(['retry me'], { type: 'text/plain' });
    await a.repo.putFile({ ...fileMeta('file0021', 'note0001', bytes.size), blob: bytes } as any); await a.sync();
    store.db.prepare('DELETE FROM blobs').run(); // the server loses the bytes
    await a.repo.putNote(mkNote({ title: 'After the lost file', doc: doc('x') })); await a.sync();
    const r = await b.sync();
    expect(await b.repo.getFile('file0021')).toBeUndefined();
    expect((await b.repo.allNotes()).map((n) => n.title)).toContain('After the lost file');
    expect(r.rounds).toBeLessThan(4); expect((await readActivity(b.repo)).some((x) => x.kind === 'skipped')).toBe(true);
  });
});

describe('one refused record must not stop the rest', () => {
  let LIMITS: any; beforeAll(async () => { LIMITS = (await ((p: string) => import(/* @vite-ignore */ p))('../server/app.mjs')).LIMITS; });
  it('a file the server will not take is set aside with a message; the note beside it still syncs', async () => {
    const { a, b } = await pair(); const old = LIMITS.blob; LIMITS.blob = 10;
    try {
      const big = new Blob(['0123456789abcdef'], { type: 'text/plain' });
      await a.repo.putFile({ ...fileMeta('file0041', 'note0001', big.size), blob: big } as any);
      const n = mkNote({ title: 'Beside the big file', doc: doc('ok') }); await a.repo.putNote(n);
      await a.sync(); await b.sync();
      expect((await b.repo.getNote(n.id))?.title).toBe('Beside the big file'); expect(await b.repo.getFile('file0041')).toBeUndefined();
      expect((await readActivity(a.repo)).some((x) => x.kind === 'skipped' && x.recId === 'file0041')).toBe(true);
      const again = await a.sync(); expect(again.rounds).toBeLessThan(3); // not retried every round
      LIMITS.blob = old; await a.repo.putFile({ ...fileMeta('file0041', 'note0001', big.size, { name: 'b.txt' }), blob: big } as any); // an edit tries again
      await a.sync(); await b.sync(); expect((await b.repo.getFile('file0041'))?.name).toBe('b.txt');
    } finally { LIMITS.blob = old; }
  });
  it('a card with an id the server rejects is set aside; the note beside it still syncs', async () => {
    const { a, b } = await pair(); const badId = `note0001:${'x'.repeat(150)}`;
    await a.repo.putCardState(card(badId) as any); const n = mkNote({ title: 'Beside the bad card', doc: doc('ok') }); await a.repo.putNote(n);
    await a.sync(); await b.sync();
    expect((await b.repo.getNote(n.id))?.title).toBe('Beside the bad card'); expect(await b.repo.allCardStates()).toHaveLength(0);
    expect((await readActivity(a.repo)).some((x) => x.kind === 'skipped')).toBe(true);
  });
});

describe('blob endpoint and account deletion', () => {
  const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
  it('refuses unsigned access and bytes that do not match their fingerprint', async () => {
    const reg = await (await post('/api/register', { email: email(), password: 'correct horse battery' })).json(); const h = await sha('abc');
    expect((await fetch(`${base}/api/blob/${h}`)).status).toBe(401);
    expect((await fetch(`${base}/api/blob/${h}`, { method: 'PUT', headers: { authorization: `Bearer ${reg.token}` }, body: 'abd' })).status).toBe(400);
    expect((await fetch(`${base}/api/blob/${h}`, { method: 'PUT', headers: { authorization: `Bearer ${reg.token}` }, body: 'abc' })).status).toBe(200);
    expect(await (await fetch(`${base}/api/blob/${h}`, { headers: { authorization: `Bearer ${reg.token}` } })).text()).toBe('abc');
  });
  it("one user cannot read another user's bytes", async () => {
    const x = await (await post('/api/register', { email: email(), password: 'correct horse battery' })).json(); const y = await (await post('/api/register', { email: email(), password: 'correct horse battery' })).json(); const h = await sha('mine');
    await fetch(`${base}/api/blob/${h}`, { method: 'PUT', headers: { authorization: `Bearer ${x.token}` }, body: 'mine' });
    expect((await fetch(`${base}/api/blob/${h}`, { headers: { authorization: `Bearer ${y.token}` } })).status).toBe(404);
  });
  it('deleting the account needs the password and erases everything', async () => {
    const a = await device('A'); const e = email(); await signIn(a.deps, 'register', e, 'correct horse battery');
    await a.repo.putNote(mkNote({ title: 'Gone soon', doc: doc('x') })); await a.repo.putFile({ ...fileMeta('file0031', 'note0001', 3), blob: new Blob(['abc'], { type: 'text/plain' }) } as any); await a.sync();
    await expect(deleteAccount(a.deps, 'wrong password!!')).rejects.toBeInstanceOf(SyncError);
    expect(await a.repo.sync.get('account')).toBeTruthy(); // still signed in after a wrong password
    await deleteAccount(a.deps, 'correct horse battery');
    expect(await a.repo.sync.get('account')).toBeUndefined(); expect((await a.repo.allNotes()).length).toBe(1); // local notes kept
    expect((await post('/api/login', { email: e, password: 'correct horse battery' })).status).toBeGreaterThanOrEqual(400);
    const left = (t: string) => store.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id NOT IN (SELECT id FROM users)`).get().n;
    for (const t of ['records', 'blobs', 'sessions', 'cids']) expect(left(t)).toBe(0);
  });
});

// ---- Stage 4.4: end-to-end encryption ------------------------------------------------------
import { createBundle, unlockBundle, encryptRecord, decryptRecord, encryptBlob, decryptBlob, recoveryFromText, recoveryToText, WrongKey } from '../src/sync/crypto';
const FAST = { m: 1024, t: 1, p: 1 }; // fast parameters for tests only

describe('encryption primitives', () => {
  it('passphrase and recovery key both unlock; a wrong secret does not', async () => {
    const { bundle, key, recovery } = await createBundle('correct horse battery', FAST);
    expect((await unlockBundle(bundle, 'correct horse battery', 'passphrase'))?.kid).toBe(key.kid);
    expect((await unlockBundle(bundle, recovery, 'recovery'))?.kid).toBe(key.kid);
    expect(await unlockBundle(bundle, 'wrong passphrase!', 'passphrase')).toBeNull();
    expect(await unlockBundle(bundle, recoveryToText(new Uint8Array(32)), 'recovery')).toBeNull();
    expect(await unlockBundle(bundle, 'not a key', 'recovery')).toBeNull();
  });
  it('recovery key text round-trips', () => { const raw = crypto.getRandomValues(new Uint8Array(32)); expect([...recoveryFromText(recoveryToText(raw).toLowerCase().replace(/-/g, ' '))!]).toEqual([...raw]); });
  it('a record round-trips, differs each time, and hides its contents', async () => {
    const { key } = await createBundle('correct horse battery', FAST); const rec = { id: 'note0001', title: 'SECRETWORD', n: 1 };
    const a = await encryptRecord(key, 'notes', 'note0001', rec); const b = await encryptRecord(key, 'notes', 'note0001', rec);
    expect(a.enc.ct).not.toBe(b.enc.ct); expect(JSON.stringify(a)).not.toContain('SECRETWORD');
    expect(await decryptRecord(key, 'notes', 'note0001', a)).toEqual(rec);
  });
  it('one flipped byte, or a ciphertext moved to another record or collection, fails', async () => {
    const { key } = await createBundle('correct horse battery', FAST); const e = await encryptRecord(key, 'notes', 'note0001', { id: 'note0001' });
    const ct = e.enc.ct; const flipped = { ...e, enc: { ...e.enc, ct: (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1) } };
    expect(await decryptRecord(key, 'notes', 'note0001', flipped)).toBeNull();
    expect(await decryptRecord(key, 'notes', 'note0002', { ...e, id: 'note0002' })).toBeNull();
    expect(await decryptRecord(key, 'notebooks', 'note0001', e)).toBeNull();
  });
  it('a different key id is reported as the wrong key, not as tampering', async () => {
    const a = await createBundle('correct horse battery', FAST); const b = await createBundle('correct horse battery', FAST);
    const e = await encryptRecord(a.key, 'notes', 'note0001', { id: 'note0001' });
    await expect(decryptRecord(b.key, 'notes', 'note0001', e)).rejects.toBeInstanceOf(WrongKey);
  });
  it('attachments: same file, same ciphertext address; tampering fails; plaintext is hidden', async () => {
    const { key } = await createBundle('correct horse battery', FAST); const f = new Blob(['PLAINBYTES-12345'], { type: 'text/plain' });
    const x = await encryptBlob(key, f); const y = await encryptBlob(key, f);
    expect(x.hash).toBe(y.hash); expect(new TextDecoder().decode(x.bytes)).not.toContain('PLAINBYTES');
    expect(await (await decryptBlob(key, x.bytes, 'text/plain'))!.text()).toBe('PLAINBYTES-12345');
    const bad = x.bytes.slice(); bad[bad.length - 1] ^= 1; expect(await decryptBlob(key, bad, 'text/plain')).toBeNull();
  });
});

describe('encrypted sync between devices', () => {
  const fast = async () => { const m = await import('../src/sync/crypto'); return m; };
  void fast;
  async function encryptedPair() {
    const { a, b } = await pair(); const n = mkNote({ title: 'TITLE-MARKER-ALPHA', doc: doc('BODY-MARKER-BETA'), tags: ['TAG-MARKER-GAMMA'] });
    await a.repo.putNote(n); await a.repo.setSetting('canvas:cvs9001', cv('cvs9001', [tn('nd91', 0, 0)].map((x) => ({ ...x, text: 'CANVAS-MARKER-DELTA' })))); await a.repo.setSetting('canvasIds', ['cvs9001']);
    const bytes = new Blob(['ATTACH-MARKER-EPSILON'], { type: 'text/plain' }); await a.repo.putFile({ ...fileMeta('file0091', n.id, bytes.size), blob: bytes } as any);
    await a.sync(); await b.sync();
    return { a, b, n };
  }
  it('turning encryption on leaves no readable text on the server, in the database file or its log', async () => {
    const { mkdtempSync, readFileSync, existsSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
    const dyn = (p: string) => import(/* @vite-ignore */ p); const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'enc-')); const file = join(dir, 's.sqlite'); const st = new SqliteStore(file); const srv = createApp({ store: st, distDir: null, rate: { auth: 1000, sync: 100000 } });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      const repo = await openRepo(`E-${++counter}`); const deps: SyncDeps = { repo, fetch, base: url, newId: () => newId(Date.now() + Math.floor(Math.random() * 1e6)) };
      await signIn(deps, 'register', email(), 'correct horse battery');
      const n = mkNote({ title: 'TITLE-MARKER-ALPHA', doc: doc('BODY-MARKER-BETA'), tags: ['TAG-MARKER-GAMMA'] }); await repo.putNote(n);
      await repo.setSetting('canvas:cvs9001', cv('cvs9001', [{ ...tn('nd91', 0, 0), text: 'CANVAS-MARKER-DELTA' }])); await repo.setSetting('canvasIds', ['cvs9001']);
      const bytes = new Blob(['ATTACH-MARKER-EPSILON'], { type: 'text/plain' }); await repo.putFile({ ...fileMeta('file0091', n.id, bytes.size), blob: bytes } as any);
      await syncOnce(deps);
      st.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); const before = readFileSync(file).toString('latin1');
      expect(before).toContain('TITLE-MARKER-ALPHA'); expect(before).toContain('ATTACH-MARKER-EPSILON'); // the search method does find readable text
      await enableEncryption(deps, 'correct horse battery');
      const all = [file, `${file}-wal`].filter((f) => existsSync(f)).map((f) => readFileSync(f).toString('latin1')).join('\n');
      for (const m of ['TITLE-MARKER-ALPHA', 'BODY-MARKER-BETA', 'TAG-MARKER-GAMMA', 'CANVAS-MARKER-DELTA', 'ATTACH-MARKER-EPSILON']) expect(all.includes(m), m).toBe(false);
      expect(await syncOnce(deps)).toBeTruthy(); // and sync still works
    } finally { srv.close(); st.close(); rmSync(dir, { recursive: true, force: true }); }
  }, 60000);
  it('a second device is locked until it has the passphrase, then receives everything; a third opens with the recovery key', async () => {
    const { a, b, n } = await encryptedPair(); const rec = (await enableEncryption(a.deps, 'correct horse battery'));
    const cur0 = await b.repo.sync.get('cursor'); const base0 = await b.repo.sync.base('notes', n.id);
    await expect(b.sync()).rejects.toMatchObject({ kind: 'locked' });
    expect(await b.repo.sync.get('cursor')).toBe(cur0); expect(await b.repo.sync.base('notes', n.id)).toEqual(base0); // nothing consumed while locked
    expect(await unlockEncryption(b.deps, 'wrong passphrase!', 'passphrase')).toBe(false);
    expect(await unlockEncryption(b.deps, 'correct horse battery', 'passphrase')).toBe(true);
    await b.sync(); await a.sync(); await b.sync();
    expect((await b.repo.getNote(n.id))?.title).toBe('TITLE-MARKER-ALPHA');
    expect(await (await b.repo.getFile('file0091'))!.blob.text()).toBe('ATTACH-MARKER-EPSILON');
    expect((await setting(b, 'canvas:cvs9001')).nodes[0].text).toBe('CANVAS-MARKER-DELTA');
    await converged(a, b);
    // an edit on B reaches A, sealed
    await b.repo.putNote({ ...(await b.repo.getNote(n.id))!, title: 'Edited on B', rev: 99, updatedAt: Date.now() }); await b.sync(); await a.sync();
    expect((await a.repo.getNote(n.id))?.title).toBe('Edited on B');
    const c = await device('C'); await signIn(c.deps, 'login', (store.db.prepare('SELECT email FROM users ORDER BY created_at DESC LIMIT 1').get() as any) ? await emailOf(a) : '', 'correct horse battery');
    expect(await unlockEncryption(c.deps, rec.recovery, 'recovery')).toBe(true); await c.sync();
    expect((await c.repo.getNote(n.id))?.title).toBe('Edited on B');
  });
  it('turning encryption off sends everything readable again, and a second device follows (K01)', async () => {
    const { a, b, n } = await encryptedPair(); await enableEncryption(a.deps, 'correct horse battery');
    await unlockEncryption(b.deps, 'correct horse battery', 'passphrase'); await b.sync();
    expect(await disableEncryption(a.deps, 'wrong passphrase!', 'correct horse battery')).toBe(false);
    await expect(disableEncryption(a.deps, 'correct horse battery', 'wrong password')).rejects.toBeTruthy();
    expect(await disableEncryption(a.deps, 'correct horse battery', 'correct horse battery')).toBe(true);
    expect(await a.repo.sync.get('key')).toBeUndefined();
    const em = await emailOf(a); const row = store.db.prepare('SELECT id FROM users WHERE email = ?').get(em) as any;
    expect(store.encOf(row.id)).toBeNull();
    expect((store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE user_id = ? AND data LIKE '%TITLE-MARKER-ALPHA%'").get(row.id) as any).n).toBe(1); // readable on the server again
    await a.repo.putNote({ ...(await a.repo.getNote(n.id))!, title: 'Edited after off', rev: 50, updatedAt: Date.now() }); await a.sync();
    // B still holds the key and must pause, not send readable data on its own
    await expect(b.sync()).rejects.toMatchObject({ kind: 'server' });
    expect(await acceptEncryptionOff(b.deps)).toBe(true);
    expect((await b.repo.getNote(n.id))?.title).toBe('Edited after off');
    expect(await (await b.repo.getFile('file0091'))!.blob.text()).toBe('ATTACH-MARKER-EPSILON');
    await b.repo.putNote({ ...(await b.repo.getNote(n.id))!, title: 'Edited on B after off', rev: 99, updatedAt: Date.now() + 10 }); await b.sync(); await a.sync();
    expect((await a.repo.getNote(n.id))?.title).toBe('Edited on B after off');
    expect(await acceptEncryptionOff(a.deps)).toBe(true); // already off: harmless
  }, 90000);
  it('the server refuses readable data once the account is encrypted', async () => {
    const { a, b } = await encryptedPair(); await enableEncryption(a.deps, 'correct horse battery');
    await b.repo.putNote(mkNote({ title: 'plain from old device', doc: doc('x') }));
    await expect(b.sync()).rejects.toMatchObject({ kind: 'locked' });
    const raw = store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE data LIKE '%plain from old device%'").get(); expect((raw as any).n).toBe(0);
  });
  it('a device that has a key refuses a server that claims encryption is off', async () => {
    const { a } = await encryptedPair(); await enableEncryption(a.deps, 'correct horse battery');
    const lying: SyncDeps = { ...a.deps, fetch: async (i: any, o: any) => { const r = await fetch(i, o); if (String(i).endsWith('/api/sync')) { const j = await r.json(); return new Response(JSON.stringify({ ...j, enc: { on: false } }), { status: 200 }); } return r; } };
    await a.repo.putNote(mkNote({ title: 'must not leave readable', doc: doc('x') }));
    await expect(syncOnce(lying)).rejects.toMatchObject({ kind: 'server' });
  });
  it('a ciphertext the server swapped between records is ignored, not shown', async () => {
    const { a, b, n } = await encryptedPair(); await enableEncryption(a.deps, 'correct horse battery'); await unlockEncryption(b.deps, 'correct horse battery', 'passphrase'); await b.sync();
    const n2 = mkNote({ title: 'Second note', doc: doc('two') }); await a.repo.putNote(n2); await a.sync();
    // the server copies the first note's ciphertext over the second note's record
    const row = store.db.prepare("SELECT data FROM records WHERE coll='notes' AND id = ?").get(n.id) as any; const swapped = JSON.parse(row.data); swapped.id = n2.id;
    store.db.prepare("UPDATE records SET data = ?, rev = rev + 1, seq = (SELECT seq + 1 FROM counter) WHERE coll='notes' AND id = ?").run(JSON.stringify(swapped), n2.id); store.db.prepare('UPDATE counter SET seq = seq + 1').run();
    await b.sync();
    expect(await b.repo.getNote(n2.id)).toBeUndefined(); // the swapped record is not shown as the other note
  });
});
async function emailOf(d: Dev) { return (await d.repo.sync.get<{ email: string }>('account'))!.email; }

describe('encryption: leftovers', () => {
  async function fileServer() {
    const { mkdtempSync, rmSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
    const dyn = (p: string) => import(/* @vite-ignore */ p); const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'enc-')); const file = join(dir, 's.sqlite'); const st = new SqliteStore(file); const srv = createApp({ store: st, distDir: null, rate: { auth: 1000, sync: 100000 } });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    const readAll = async () => { const { readFileSync, existsSync } = await import('node:fs'); return [file, `${file}-wal`].filter((f) => existsSync(f)).map((f) => readFileSync(f).toString('latin1')).join('\n'); };
    const dev = async () => { const repo = await openRepo(`F-${++counter}`); return { repo, deps: { repo, fetch, base: url, newId: () => newId(Date.now() + Math.floor(Math.random() * 1e6)) } as SyncDeps }; };
    return { st, dev, readAll, close: () => { srv.close(); st.close(); rmSync(dir, { recursive: true, force: true }); } };
  }
  it('a locked device with attachments of its own cannot put readable bytes on an encrypted server', async () => {
    const f = await fileServer();
    try {
      const a = await f.dev(); const e = email(); await signIn(a.deps, 'register', e, 'correct horse battery'); await enableEncryption(a.deps, 'correct horse battery');
      const c = await f.dev(); const bytes = new Blob(['LOCKED-DEVICE-MARKER-ZETA'], { type: 'text/plain' });
      await c.repo.putFile({ ...fileMeta('file0071', 'note0001', bytes.size), blob: bytes } as any);
      await signIn(c.deps, 'login', e, 'correct horse battery');
      const before = f.st.db.prepare('SELECT COUNT(*) AS n FROM blobs').get().n;
      await expect(syncOnce(c.deps)).rejects.toMatchObject({ kind: 'locked' });
      expect(f.st.db.prepare('SELECT COUNT(*) AS n FROM blobs').get().n).toBe(before);
      f.st.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); expect((await f.readAll()).includes('LOCKED-DEVICE-MARKER-ZETA')).toBe(false);
      // and straight to the endpoint, with no key id
      const reg = await (await fetch(`${c.deps.base}/api/login`, { method: 'POST', body: JSON.stringify({ email: e, password: 'correct horse battery' }) })).json();
      const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('LOCKED-DEVICE-MARKER-ZETA')))).map((x) => x.toString(16).padStart(2, '0')).join('');
      expect((await fetch(`${c.deps.base}/api/blob/${h}`, { method: 'PUT', headers: { authorization: `Bearer ${reg.token}` }, body: 'LOCKED-DEVICE-MARKER-ZETA' })).status).toBe(409);
    } finally { f.close(); }
  }, 60000);
  it('a library larger than one sync run is fully sealed and scrubbed before enabling returns', async () => {
    const f = await fileServer();
    try {
      const a = await f.dev(); await signIn(a.deps, 'register', email(), 'correct horse battery');
      await a.repo.putNote(mkNote({ title: 'LATE-NOTE-MARKER-ETA', doc: doc('LATE-BODY-MARKER-THETA') }));
      await a.repo.putCardStates(Array.from({ length: 1900 }, (_, i) => card(`note0001:c:${String(i).padStart(5, '0')}`)) as any);
      await syncOnce(a.deps); await syncOnce(a.deps); // the readable library is on the server
      f.st.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); expect((await f.readAll()).includes('LATE-NOTE-MARKER-ETA')).toBe(true);
      await enableEncryption(a.deps, 'correct horse battery');
      const all = await f.readAll(); expect(all.includes('LATE-NOTE-MARKER-ETA')).toBe(false); expect(all.includes('LATE-BODY-MARKER-THETA')).toBe(false);
      expect(await a.repo.sync.get('reseal')).toBeUndefined();
    } finally { f.close(); }
  }, 120000);
  it('scrub is refused for an account that is not encrypted', async () => {
    const reg = await (await post('/api/register', { email: email(), password: 'correct horse battery' })).json();
    expect((await post('/api/encryption/scrub', {}, reg.token)).status).toBe(429);
  });
});

// ---- Stage 4.5: two-step sign-in ----------------------------------------------------------
import { createHmac, generateKeyPairSync, createSign, createHash as nodeHash, randomBytes } from 'node:crypto';
const mfaDyn = (p: string) => import(/* @vite-ignore */ p);
const authed = (path: string, body: unknown, token: string) => post(path, body, token).then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})) as any }));

describe('two-step sign-in', () => {
  let M: any; beforeAll(async () => { M = await mfaDyn('../server/mfa.mjs'); });
  it('TOTP matches the RFC 6238 test vector and base32 round-trips', () => {
    const secret = Buffer.from('12345678901234567890'); // RFC 6238 appendix B, SHA-1
    expect(M.totpAt(secret, 59_000, 30, 8)).toBe('94287082'); expect(M.totpAt(secret, 1111111109_000, 30, 8)).toBe('07081804');
    const r = randomBytes(20); expect(M.unbase32(M.base32(r)).equals(r)).toBe(true);
  });
  it('a code works once, one step of drift is allowed, two is not', () => {
    const secret = randomBytes(20); const now = 1_700_000_000_000; const code = M.totpAt(secret, now);
    const step = M.checkTotp(secret, code, now, -1); expect(step).toBe(Math.floor(now / 30000));
    expect(M.checkTotp(secret, code, now, step)).toBeNull(); // replay
    expect(M.checkTotp(secret, M.totpAt(secret, now - 30000), now, -1)).not.toBeNull();
    expect(M.checkTotp(secret, M.totpAt(secret, now - 90000), now, -1)).toBeNull(); expect(M.checkTotp(secret, 'abcdef', now)).toBeNull();
  });
  async function user() {
    const e = email(); const reg = await (await post('/api/register', { email: e, password: 'correct horse battery' })).json();
    return { e, token: reg.token as string };
  }
  const login = async (e: string) => (await post('/api/login', { email: e, password: 'correct horse battery' })).json() as Promise<any>;
  it('authenticator app: setup needs a right code, then login needs a second step, wrong codes fail, recovery codes work once', async () => {
    const { e, token } = await user(); expect((await login(e)).token).toBeTruthy(); // no second step yet
    const b = await authed('/api/mfa/totp/begin', {}, token); const secret = M.unbase32(b.json.secret);
    expect((await authed('/api/mfa/totp/confirm', { code: '000000' }, token)).status).toBe(400);
    const ok = await authed('/api/mfa/totp/confirm', { code: M.totpAt(secret, Date.now()) }, token); expect(ok.json.recoveryCodes).toHaveLength(10);
    const l = await login(e); expect(l.mfa).toBe(true); expect(l.token).toBeUndefined();
    expect((await post('/api/login/mfa', { ticket: l.ticket, totp: '123456' })).status).toBe(401);
    // the code used to confirm cannot be replayed to sign in
    expect((await post('/api/login/mfa', { ticket: l.ticket, totp: M.totpAt(secret, Date.now()) })).status).toBe(401);
    const l2 = await login(e); const good = await post('/api/login/mfa', { ticket: l2.ticket, totp: M.totpAt(secret, Date.now() + 30000) });
    expect(good.status).toBe(200); expect((await good.json()).token).toBeTruthy();
    const l3 = await login(e); expect((await post('/api/login/mfa', { ticket: l3.ticket, recovery: ok.json.recoveryCodes[0] })).status).toBe(200);
    const l4 = await login(e); expect((await post('/api/login/mfa', { ticket: l4.ticket, recovery: ok.json.recoveryCodes[0] })).status).toBe(401); // used already
  });
  it('a ticket stops accepting guesses after a few tries and expires', async () => {
    const { e, token } = await user(); const sec = M.unbase32((await authed('/api/mfa/totp/begin', {}, token)).json.secret); await authed('/api/mfa/totp/confirm', { code: M.totpAt(sec, Date.now()) }, token);
    const l = await login(e); for (let i = 0; i < 6; i++) await post('/api/login/mfa', { ticket: l.ticket, totp: '111111' });
    expect((await post('/api/login/mfa', { ticket: l.ticket, totp: M.totpAt(sec, Date.now() + 30000) })).status).toBeGreaterThanOrEqual(401);
  });
  it('turning it off needs the password', async () => {
    const { e, token } = await user(); const sec = M.unbase32((await authed('/api/mfa/totp/begin', {}, token)).json.secret); await authed('/api/mfa/totp/confirm', { code: M.totpAt(sec, Date.now()) }, token);
    expect((await authed('/api/mfa/totp/disable', { password: 'nope nope nope' }, token)).status).toBe(403);
    expect((await authed('/api/mfa/totp/disable', { password: 'correct horse battery' }, token)).json.totp).toBe(false);
    expect((await login(e)).token).toBeTruthy();
  });
  // a software passkey that behaves like an authenticator, to test the server's WebAuthn checks
  function cborEnc(v: any): Buffer {
    const head = (maj: number, n: number) => (n < 24 ? Buffer.from([(maj << 5) | n]) : n < 256 ? Buffer.from([(maj << 5) | 24, n]) : Buffer.from([(maj << 5) | 25, n >> 8, n & 255]));
    if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
    if (typeof v === 'string') { const b = Buffer.from(v); return Buffer.concat([head(3, b.length), b]); }
    if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
    if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cborEnc(k), cborEnc(x)])]);
    throw new Error('cbor');
  }
  function authenticator(origin: string, rpId: string) {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }); const jwk = publicKey.export({ format: 'jwk' }) as any; const credId = randomBytes(16); let counter = 0;
    const sha = (b: Buffer | string) => nodeHash('sha256').update(b).digest();
    const cd = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin }));
    return {
      credId: credId.toString('base64url'),
      create(challenge: string) {
        const coseKey = cborEnc(new Map<number, any>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
        const idLen = Buffer.alloc(2); idLen.writeUInt16BE(credId.length); const ctr = Buffer.alloc(4);
        const authData = Buffer.concat([sha(rpId), Buffer.from([0x41]), ctr, Buffer.alloc(16), idLen, credId, coseKey]);
        return { clientDataJSON: cd('webauthn.create', challenge).toString('base64url'), attestationObject: cborEnc(new Map<string, any>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]])).toString('base64url') };
      },
      get(challenge: string, o: { badSig?: boolean; sameCounter?: boolean } = {}) {
        if (!o.sameCounter) counter++; const ctr = Buffer.alloc(4); ctr.writeUInt32BE(counter);
        const authData = Buffer.concat([sha(rpId), Buffer.from([0x01]), ctr]); const client = cd('webauthn.get', challenge);
        const sig = createSign('sha256').update(Buffer.concat([authData, sha(client)])).sign(privateKey); if (o.badSig) sig[sig.length - 1] ^= 1;
        return { id: credId.toString('base64url'), clientDataJSON: client.toString('base64url'), authenticatorData: authData.toString('base64url'), signature: sig.toString('base64url') };
      },
    };
  }
  it('passkeys: register, sign in, and the server rejects a bad signature, a wrong origin and a repeated counter', async () => {
    const { e, token } = await user(); const host = new URL(base).host; const origin = `http://${host}`; const rp = new URL(base).hostname;
    const au = authenticator(origin, rp); const opt = await authed('/api/mfa/passkey/begin', {}, token);
    const bad = authenticator('http://evil.example', rp); expect((await authed('/api/mfa/passkey/finish', { name: 'x', credential: bad.create(opt.json.challenge) }, token)).status).toBe(400);
    const opt2 = await authed('/api/mfa/passkey/begin', {}, token);
    const fin = await authed('/api/mfa/passkey/finish', { name: 'Laptop', credential: au.create(opt2.json.challenge) }, token); expect(fin.status).toBe(200); expect(fin.json.passkeys).toHaveLength(1); expect(fin.json.recoveryCodes).toHaveLength(10);
    const l = await login(e); expect(l.mfa).toBe(true); expect(l.methods.passkey).toBe(true); expect(l.passkey.allowCredentials).toEqual([au.credId]);
    expect((await post('/api/login/mfa', { ticket: l.ticket, passkey: au.get(l.passkey.challenge, { badSig: true }) })).status).toBe(401);
    const ok = await post('/api/login/mfa', { ticket: l.ticket, passkey: au.get(l.passkey.challenge) }); expect(ok.status).toBe(200);
    const l2 = await login(e); expect((await post('/api/login/mfa', { ticket: l2.ticket, passkey: au.get(l2.passkey.challenge, { sameCounter: true }) })).status).toBe(401); // counter did not increase
    const l3 = await login(e); expect((await post('/api/login/mfa', { ticket: l3.ticket, passkey: au.get(l.passkey.challenge) })).status).toBe(401); // answer to a different challenge
    expect((await authed('/api/mfa/passkey/delete', { id: au.credId, password: 'wrong wrong wrong' }, token)).status).toBe(403);
    expect((await authed('/api/mfa/passkey/delete', { id: au.credId, password: 'correct horse battery' }, token)).json.passkeys).toHaveLength(0);
    expect((await login(e)).token).toBeTruthy();
  });
  it('deleting the account removes the second-step data too', async () => {
    const { e, token } = await user(); const sec = M.unbase32((await authed('/api/mfa/totp/begin', {}, token)).json.secret); await authed('/api/mfa/totp/confirm', { code: M.totpAt(sec, Date.now()) }, token);
    const l = await login(e); const r = await (await post('/api/login/mfa', { ticket: l.ticket, totp: M.totpAt(sec, Date.now() + 30000) })).json();
    expect((await authed('/api/account/delete', { password: 'correct horse battery' }, r.token)).status).toBe(200);
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM mfa WHERE user_id NOT IN (SELECT id FROM users)').get().n).toBe(0);
  });
});
void createHmac; 

// ---- Stage 4.5: locked notes ---------------------------------------------------------------
import { deriveLockKey, sealContent, openContent, newSalt, cleanLock, LOCK_KDF } from '../src/domain/lock';
describe('locked notes', () => {
  const FASTK = { m: 1024, t: 1, p: 1 };
  it('seals and opens; a wrong passcode, a moved envelope and a flipped byte fail; the plaintext is not in the envelope', async () => {
    const salt = newSalt(); const key = await deriveLockKey('my passcode', salt, FASTK); const content = { title: 'SECRET-TITLE', doc: doc('SECRET-BODY') as any };
    const env = await sealContent(key, { salt, ...FASTK }, 'note0001', content);
    expect(JSON.stringify(env)).not.toContain('SECRET'); expect(await openContent(key, env, 'note0001')).toEqual(content);
    expect(await openContent(await deriveLockKey('other passcode', salt, FASTK), env, 'note0001')).toBeNull();
    expect(await openContent(key, env, 'note0002')).toBeNull();
    expect(await openContent(key, { ...env, ct: (env.ct[0] === 'A' ? 'B' : 'A') + env.ct.slice(1) }, 'note0001')).toBeNull();
  });
  it('envelopes from outside are validated', () => {
    expect(cleanLock({ v: 1, salt: 'abc', ...LOCK_KDF, iv: 'x', ct: 'y' })).toBeTruthy();
    expect(cleanLock({ v: 1, salt: 'abc', m: 99999999, t: 2, p: 1, iv: 'x', ct: 'y' })).toBeUndefined(); // absurd memory cost
    expect(cleanLock({ v: 2 })).toBeUndefined(); expect(cleanLock(null)).toBeUndefined();
  });
  it('a locked note syncs as sealed data and the other device cannot read it', async () => {
    const { a, b } = await pair(); const salt = newSalt(); const key = await deriveLockKey('my passcode', salt, FASTK);
    const n = mkNote({ title: 'Locked note', doc: doc('') }); const lock = await sealContent(key, { salt, ...FASTK }, n.id, { title: 'REAL-TITLE', doc: doc('REAL-BODY') as any });
    await a.repo.putNote({ ...n, lock }); await a.sync(); await b.sync();
    const got = await b.repo.getNote(n.id); expect(got?.lock?.ct).toBe(lock.ct); expect(JSON.stringify(got)).not.toContain('REAL-');
    expect((await openContent(await deriveLockKey('my passcode', got!.lock!.salt, FASTK), got!.lock!, n.id))?.title).toBe('REAL-TITLE');
  });
  it('a lock changed on two devices keeps both sealed versions (conflict copy), never merges ciphertext', () => {
    const b0 = { ...mkNote({ title: 'Locked note', now: 1000 }), id: 'note0001', lock: { v: 1 as const, salt: 's', ...FASTK, iv: 'i0', ct: 'c0' } };
    const m = mergeNote(b0, { ...b0, lock: { ...b0.lock, iv: 'i1', ct: 'c1' } }, { ...b0, lock: { ...b0.lock, iv: 'i2', ct: 'c2' } }, () => 'copy0001');
    expect(m.merged.lock?.ct).toBe('c1'); expect(m.copy?.lock?.ct).toBe('c2');
  });
});
