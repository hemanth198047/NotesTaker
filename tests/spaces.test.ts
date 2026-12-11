import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

let server: Server; let store: any; let base = '';
beforeAll(async () => {
  const dyn = (p: string) => import(/* @vite-ignore */ p);
  const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
  store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); store.close(); });
const post = async (path: string, body: unknown, token?: string) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }); return { status: r.status, json: (await r.json().catch(() => ({}))) as any }; };
let n = 0;
async function user() { const r = await post('/api/register', { email: `p${++n}-${Math.random().toString(36).slice(2)}@example.com`, password: 'correct horse battery' }); return r.json.token as string; }
let c = 0;
const note = (id: string, notebookId: string | null, text = 'hello') => ({ id, title: text, notebookId, doc: { type: 'doc', content: [] }, text, tags: [], rev: 1 });
const push = (token: string, changes: unknown[], cursor = 0) => post('/api/sync', { cursor, changes }, token);
const ch = (coll: string, id: string, data: any, extra: object = {}) => ({ cid: `c${++c}-${Math.random().toString(36).slice(2)}`, coll, id, baseRev: 0, deleted: false, data: { id, ...data }, ...extra });

async function space() {
  const owner = await user(); const { json } = await post('/api/spaces/create', { name: 'Biology 101' }, owner); const id = json.id as string;
  const nb = 'nb' + Math.random().toString(36).slice(2, 10);
  const r = await push(owner, [ch('notebooks', nb, { name: 'Bio' }, { space: id })]);
  expect(r.json.results[0].status).toBe('ok');
  return { owner, id, nb };
}
const invite = async (owner: string, id: string, role: 'view' | 'edit', uses = 1) => (await post('/api/spaces/invite', { id, role, uses }, owner)).json.token as string;

describe('shared notebooks on the server', () => {
  it('an invited editor can write, and the owner receives it', async () => {
    const { owner, id, nb } = await space(); const friend = await user();
    const tok = await invite(owner, id, 'edit');
    expect((await post('/api/spaces/join', { token: tok }, friend)).json).toMatchObject({ id, role: 'edit' });
    const w = await push(friend, [ch('notes', 'note-from-friend', note('note-from-friend', nb, 'friend wrote this'), { space: id })]);
    expect(w.json.results[0].status).toBe('ok');
    const got = await push(owner, [], 0);
    const mine = got.json.changes.find((x: any) => x.id === 'note-from-friend');
    expect(mine).toMatchObject({ space: id, coll: 'notes' });
    expect(mine.data.text).toBe('friend wrote this');
  });

  it('a viewer reads everything but the server refuses every write, whatever the app does', async () => {
    const { owner, id, nb } = await space(); const reader = await user();
    await push(owner, [ch('notes', 'note01', note('note01', nb, 'for readers'), { space: id })]);
    await post('/api/spaces/join', { token: await invite(owner, id, 'view') }, reader);
    const first = await push(reader, [], 0);
    expect(first.json.changes.map((x: any) => x.id).sort()).toEqual([nb, 'note01'].sort());
    for (const attempt of [ch('notes', 'note02', note('note02', nb), { space: id }), ch('notes', 'note01', note('note01', nb, 'defaced'), { space: id, baseRev: 1 }), { cid: 'del1x', coll: 'notes', id: 'note01', baseRev: 1, deleted: true, space: id }, ch('notebooks', nb, { name: 'renamed' }, { space: id, baseRev: 1 })]) {
      const r = await push(reader, [attempt]);
      expect(r.json.results[0].status).toBe('forbidden');
    }
    const after = await push(owner, [], 0);
    expect(after.json.changes.find((x: any) => x.id === 'note01').data.text).toBe('for readers');
    expect(after.json.changes.find((x: any) => x.id === 'note02')).toBeUndefined();
  });

  it('a stranger, a removed member and a demoted member cannot write; their own notes still sync', async () => {
    const { owner, id, nb } = await space(); const stranger = await user(); const m = await user();
    expect((await push(stranger, [ch('notes', 'xnote1', note('xnote1', nb), { space: id })])).json.results[0].status).toBe('forbidden');
    await post('/api/spaces/join', { token: await invite(owner, id, 'edit') }, m);
    expect((await push(m, [ch('notes', 'xnote2', note('xnote2', nb), { space: id })])).json.results[0].status).toBe('ok');
    const members = (await post('/api/spaces/members', { id }, owner)).json.members as any[];
    const memberId = members.find((x) => x.role === 'edit').user;
    await post('/api/spaces/role', { id, user: memberId, role: 'view' }, owner);
    expect((await push(m, [ch('notes', 'xnote3', note('xnote3', nb), { space: id })])).json.results[0].status).toBe('forbidden');
    await post('/api/spaces/remove', { id, user: memberId }, owner);
    expect((await push(m, [ch('notes', 'xnote4', note('xnote4', nb), { space: id })])).json.results[0].status).toBe('forbidden');
    expect((await push(m, [ch('notes', 'mine', note('mine', null, 'private'))])).json.results[0].status).toBe('ok');
    expect((await push(m, [], 0)).json.changes.some((x: any) => x.space)).toBe(false);
    expect((await push(owner, [], 0)).json.changes.some((x: any) => x.id === 'mine')).toBe(false);
  });

  it('a note must belong to a notebook of that same space, and only notes and notebooks can be shared', async () => {
    const { owner, id } = await space();
    expect((await push(owner, [ch('notes', 'orphan', note('orphan', 'nb-elsewhere'), { space: id })])).json.results[0].status).toBe('forbidden');
    expect((await push(owner, [ch('notes', 'orphan2', note('orphan2', null), { space: id })])).json.results[0].status).toBe('forbidden');
    expect((await push(owner, [ch('cards', 'card01', { x: 1 }, { space: id })])).status).toBe(400);
    expect((await push(owner, [ch('notes', 'bad', note('bad', 'x'), { space: 'not-a-space' })])).status).toBe(400);
  });

  it('invitations are single use by default, expire, and only the owner can make them', async () => {
    const { owner, id } = await space(); const a = await user(); const b = await user();
    const tok = await invite(owner, id, 'view');
    expect((await post('/api/spaces/join', { token: tok }, a)).status).toBe(200);
    expect((await post('/api/spaces/join', { token: tok }, b)).status).toBe(404);
    expect((await post('/api/spaces/invite', { id, role: 'edit' }, a)).status).toBe(403);
    const old = await invite(owner, id, 'view'); store.db.prepare('UPDATE invites SET expires_at = 1').run();
    expect((await post('/api/spaces/join', { token: old }, b)).status).toBe(404);
    expect((await post('/api/spaces/join', { token: 'nonsense' }, b)).status).toBe(404);
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM invites WHERE hash = ?').get(tok).n).toBe(0); // the token itself is never stored
  });

  it('someone who joins later still receives what was written before', async () => {
    const { owner, id, nb } = await space();
    await push(owner, [ch('notes', 'old1', note('old1', nb, 'written long ago'), { space: id })]);
    const late = await user();
    const before = await push(late, [], 0); const cursor = before.json.cursor; // the newcomer is up to date with everything they can see
    await push(owner, [ch('notes', 'old2', note('old2', nb), { space: id })]);
    await post('/api/spaces/join', { token: await invite(owner, id, 'view') }, late);
    const r = await push(late, [], cursor);
    expect(r.json.changes.map((x: any) => x.id)).toEqual(expect.arrayContaining(['old1', 'old2', nb]));
  });

  it('leaving, and deleting a space, remove access and the records', async () => {
    const { owner, id, nb } = await space(); const m = await user();
    await post('/api/spaces/join', { token: await invite(owner, id, 'edit') }, m);
    expect((await post('/api/spaces/leave', { id }, owner)).status).toBe(409);
    expect((await post('/api/spaces/leave', { id }, m)).status).toBe(200);
    expect((await post('/api/spaces/list', {}, m)).json.spaces).toEqual([]);
    expect((await push(m, [ch('notes', 'znote1', note('znote1', nb), { space: id })])).json.results[0].status).toBe('forbidden');
    expect((await post('/api/spaces/delete', { id }, m)).status).toBe(404);
    expect((await post('/api/spaces/delete', { id }, owner)).status).toBe(200);
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ?').get(id).n).toBe(0);
    expect((await post('/api/spaces/list', {}, owner)).json.spaces).toEqual([]);
  });

  it('an encrypted account cannot use shared notebooks', async () => {
    const t = await user();
    await post('/api/encryption/enable', { kid: 'a'.repeat(16), bundle: { x: 1 } }, t);
    const r = await post('/api/spaces/create', { name: 'nope' }, t);
    expect(r.status).toBe(409); expect(r.json.error).toMatch(/end-to-end/);
  });

  it('end-to-end encryption cannot be turned on while in a shared notebook, as owner or as member', async () => {
    const { owner, id } = await space(); const m = await user();
    await post('/api/spaces/join', { token: await invite(owner, id, 'view') }, m);
    for (const t of [owner, m]) {
      const r = await post('/api/encryption/enable', { kid: 'b'.repeat(16), bundle: { x: 1 } }, t);
      expect(r.status).toBe(409); expect(r.json.error).toMatch(/shared notebooks/);
    }
    expect((await post('/api/encryption/get', {}, m)).json.enc).toBeFalsy();
    // after leaving, it is allowed
    await post('/api/spaces/leave', { id }, m);
    expect((await post('/api/encryption/enable', { kid: 'b'.repeat(16), bundle: { x: 1 } }, m)).status).toBe(200);
  });

  it('removing an account removes its memberships and the spaces it owned', async () => {
    const { owner, id } = await space(); const m = await user();
    await post('/api/spaces/join', { token: await invite(owner, id, 'view') }, m);
    expect((await post('/api/account/delete', { password: 'correct horse battery' }, owner)).status).toBe(200);
    expect((await post('/api/spaces/list', {}, m)).json.spaces).toEqual([]);
  });
});
