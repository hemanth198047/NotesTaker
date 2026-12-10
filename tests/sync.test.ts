import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openRepo } from '../src/data/repo';
import { createNote } from '../src/domain/notes';
import { newId } from '../src/domain/ids';
import type { Note, Notebook } from '../src/domain/types';
import { canon, mergeNote, mergeNotebook, pick3 } from '../src/sync/merge';
import { signIn, signOut, syncOnce, readActivity, SyncError, type SyncDeps } from '../src/sync/engine';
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
  const post = (path: string, body: unknown, token?: string) => fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });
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
