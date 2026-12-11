import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { commentsOf, mentionsIn, mentionsMe, myHandles, withComment, withCommentPatch } from '../src/domain/comments';
import { mergeBlocks } from '../src/sync/blockMerge';
import { mergeNote } from '../src/sync/merge';
import { createNote } from '../src/domain/notes';

const p = (id: string, t: string) => ({ type: 'paragraph', attrs: { bid: id + '0000' }, content: [{ type: 'text', text: t }] });
const doc = (...c: unknown[]) => ({ type: 'doc', content: c }) as never;
const txt = (d: { content?: { content?: { text?: string }[] }[] }) => (d.content ?? []).map((b) => b.content?.[0]?.text).join('|');

describe('block-level merge (H02)', () => {
  const base = doc(p('a', 'one'), p('b', 'two'), p('c', 'three'));
  it('keeps edits to different paragraphs from both sides', () => {
    const m = mergeBlocks(base, doc(p('a', 'ONE'), p('b', 'two'), p('c', 'three')), doc(p('a', 'one'), p('b', 'two'), p('c', 'THREE')));
    expect(txt(m as never)).toBe('ONE|two|THREE');
  });
  it('keeps paragraphs added on both sides, in place', () => {
    const m = mergeBlocks(base, doc(p('a', 'one'), p('x', 'mine'), p('b', 'two'), p('c', 'three')), doc(p('a', 'one'), p('b', 'two'), p('c', 'three'), p('y', 'theirs')));
    expect(txt(m as never)).toBe('one|mine|two|three|theirs');
  });
  it('a delete on one side and an untouched block on the other is a delete', () => {
    expect(txt(mergeBlocks(base, doc(p('a', 'one'), p('c', 'three')), base) as never)).toBe('one|three');
  });
  it('refuses when the same paragraph changed on both sides, or one deleted what the other edited', () => {
    expect(mergeBlocks(base, doc(p('a', 'L'), p('b', 'two'), p('c', 'three')), doc(p('a', 'R'), p('b', 'two'), p('c', 'three')))).toBeNull();
    expect(mergeBlocks(base, doc(p('b', 'two'), p('c', 'three')), doc(p('a', 'edited'), p('b', 'two'), p('c', 'three')))).toBeNull();
  });
  it('refuses without a base, or when a block has no id, or when both reordered differently', () => {
    expect(mergeBlocks(null, base, base)).toBeNull();
    expect(mergeBlocks(base, doc({ type: 'paragraph' }), base)).toBeNull();
    expect(mergeBlocks(base, doc(p('b', 'two'), p('a', 'one'), p('c', 'three')), doc(p('c', 'three'), p('a', 'one'), p('b', 'two')))).toBeNull();
  });
  it('follows a reorder made on one side', () => {
    expect(txt(mergeBlocks(base, doc(p('c', 'three'), p('a', 'one'), p('b', 'two')), doc(p('a', 'ONE'), p('b', 'two'), p('c', 'three'))) as never)).toBe('three|ONE|two');
  });
  it('mergeNote combines instead of making a conflict copy', () => {
    const b = createNote({ title: 'T', doc: base, deviceId: 'd1' });
    const l = { ...b, doc: doc(p('a', 'ONE'), p('b', 'two'), p('c', 'three')), text: 'ONE two three', rev: 2, updatedAt: b.updatedAt + 1 };
    const r = { ...b, deviceId: 'd2', doc: doc(p('a', 'one'), p('b', 'two'), p('c', 'THREE')), text: 'one two THREE', rev: 2, updatedAt: b.updatedAt + 2 };
    const m = mergeNote(b, l, r, () => 'newid');
    expect(m.copy).toBeNull(); expect(m.merged.text).toContain('ONE'); expect(m.merged.text).toContain('THREE');
    const same = mergeNote(b, { ...l, doc: doc(p('a', 'L'), p('b', 'two'), p('c', 'three')) }, { ...r, doc: doc(p('a', 'R'), p('b', 'two'), p('c', 'three')) }, () => 'newid');
    expect(same.copy).not.toBeNull();
  });
});

describe('comments and mentions (H03)', () => {
  it('adds, resolves and deletes; a deleted one stays a marker so a merge cannot bring it back', () => {
    const a = withComment({}, { by: 'Asha', text: 'Check this @Ben', blockId: 'abc123', quote: 'Cells' })!;
    expect(commentsOf({ properties: a.properties })).toHaveLength(1);
    const r = withCommentPatch(a.properties, a.comment.id, { resolved: true })!; expect(commentsOf({ properties: r })[0].resolved).toBe(true);
    const d = withCommentPatch(r, a.comment.id, { deleted: true })!; expect(commentsOf({ properties: d })).toHaveLength(0);
    expect((d.comments as Record<string, unknown>)[a.comment.id]).toBeTruthy();
    expect(withComment({}, { by: 'x', text: '   ' })).toBeNull();
  });
  it('finds @mentions (not e-mail addresses) and matches the people they name', () => {
    expect(mentionsIn('hi @Ben and @asha.k, mail me at x@example.com')).toEqual(['ben', 'asha.k']);
    expect(mentionsMe({ id: '1', by: 'x', at: 1, text: 'ping @ben' }, myHandles('', 'Ben@school.org'))).toBe(true);
    expect(mentionsMe({ id: '1', by: 'x', at: 1, text: 'ping @carl' }, myHandles('Ben K', 'ben@school.org'))).toBe(false);
  });
  it('two people commenting at once both keep their comment', () => {
    const base = createNote({ title: 'T', doc: doc(p('a', 'one')), deviceId: 'd1' });
    const c1 = withComment({}, { by: 'A', text: 'mine' })!; const c2 = withComment({}, { by: 'B', text: 'theirs' })!;
    const m = mergeNote(base, { ...base, properties: c1.properties, rev: 2 }, { ...base, deviceId: 'd2', properties: c2.properties, rev: 2 }, () => 'n');
    expect(commentsOf(m.merged).map((c) => c.text).sort()).toEqual(['mine', 'theirs']);
  });
});

describe('server: presence, class invitations, publishing domain (H02, H07, H08)', () => {
  let server: Server; let store: any; let base = ''; const dyn = (q: string) => import(/* @vite-ignore */ q);
  beforeAll(async () => {
    const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 }, publishHosts: ['notes.example.org'] });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); store.close(); });
  const post = async (path: string, body: unknown, token?: string, host?: string) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(host ? { host } : {}) }, body: JSON.stringify(body) }); return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> }; };
  let n = 0; const user = async () => (await post('/api/register', { email: `d${++n}-${Math.random().toString(36).slice(2)}@example.com`, password: 'correct horse battery' })).json.token as string;
  it('counts the other people who have a note open, and forgets them after a while', async () => {
    const owner = await user(); const id = (await post('/api/spaces/create', { name: 'Class' }, owner)).json.id as string;
    const tok = (await post('/api/spaces/invite', { id, role: 'edit', uses: 1 }, owner)).json.token; const pal = await user(); await post('/api/spaces/join', { token: tok }, pal);
    expect((await post('/api/spaces/presence', { id, note: 'note1234' }, owner)).json.here).toBe(0);
    expect((await post('/api/spaces/presence', { id, note: 'note1234' }, pal)).json.here).toBe(1);
    expect((await post('/api/spaces/presence', { id, note: 'other5678' }, pal)).json.here).toBe(0);
    const stranger = await user(); expect((await post('/api/spaces/presence', { id, note: 'note1234' }, stranger)).status).toBe(404);
  });
  it('makes one single-use invitation per student, capped at 60', async () => {
    const owner = await user(); const id = (await post('/api/spaces/create', { name: 'Class' }, owner)).json.id as string;
    const r = await post('/api/spaces/invite', { id, role: 'view', count: 5 }, owner); expect(r.json.tokens).toHaveLength(5); expect(new Set(r.json.tokens).size).toBe(5);
    const s1 = await user(); const s2 = await user();
    expect((await post('/api/spaces/join', { token: r.json.tokens[0] }, s1)).json).toMatchObject({ id, role: 'view' });
    expect((await post('/api/spaces/join', { token: r.json.tokens[0] }, s2)).status).toBe(404); // used once
    expect((await post('/api/spaces/invite', { id, role: 'view', count: 500 }, owner)).json.tokens).toHaveLength(60);
  });
  it('a publishing domain serves only the read-only viewer', async () => {
    const h = await (await fetch(`${base}/api/health`)).json() as Record<string, unknown>; expect(h.publish).toBe('https://notes.example.org');
    // fetch cannot set Host, so use a raw request
    const { request } = await import('node:http'); const ask = (path: string, method = 'GET', body = '') => new Promise<{ status: number; text: string }>((res, rej) => { const q = request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method, headers: { host: 'notes.example.org' } }, (r) => { let t = ''; r.on('data', (d) => (t += d)); r.on('end', () => res({ status: r.statusCode ?? 0, text: t })); }); q.on('error', rej); q.end(body); });
    expect((await ask('/api/register', 'POST', '{}')).status).toBe(404);
    expect((await ask('/api/sync', 'POST', '{}')).status).toBe(404);
    expect((await ask('/api/spaces/list', 'POST', '{}')).status).toBe(404);
    expect((await ask('/api/share/open', 'POST', JSON.stringify({ id: 'a'.repeat(32) }))).status).toBe(404); // reaches the share API: no such link
    expect((await ask('/anything-else')).status).toBe(404);
  });
});
