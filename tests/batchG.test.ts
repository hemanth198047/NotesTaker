import { describe, it, expect } from 'vitest';
import { mergeBlocks } from '../src/sync/blockMerge';

const p = (t: string, marks?: unknown[]) => ({ type: 'paragraph', attrs: { bid: 'a0000' }, content: [marks ? { type: 'text', text: t, marks } : { type: 'text', text: t }] });
const doc = (...c: unknown[]) => ({ type: 'doc', content: c }) as never;
const out = (d: unknown) => ((d as { content: { content: { text: string }[] }[] }).content[0].content.map((x) => x.text).join(''));

describe('same-paragraph merge (H02)', () => {
  const base = doc(p('The quick brown fox jumps over the lazy dog'));
  it('keeps edits at two different places in one paragraph', () => {
    const m = mergeBlocks(base, doc(p('The very quick brown fox jumps over the lazy dog')), doc(p('The quick brown fox jumps over the lazy cat')));
    expect(out(m)).toBe('The very quick brown fox jumps over the lazy cat');
  });
  it('keeps a deletion and an insertion', () => {
    const m = mergeBlocks(base, doc(p('The brown fox jumps over the lazy dog')), doc(p('The quick brown fox jumps over the lazy dog!')));
    expect(out(m)).toBe('The brown fox jumps over the lazy dog!');
  });
  it('gives up when the edits touch or overlap', () => {
    expect(mergeBlocks(base, doc(p('The slow brown fox jumps over the lazy dog')), doc(p('The fast brown fox jumps over the lazy dog')))).toBeNull();
    expect(mergeBlocks(base, doc(p('The quickX brown fox jumps over the lazy dog')), doc(p('The quickY brown fox jumps over the lazy dog')))).toBeNull();
  });
  it('gives up when a block holds something other than plain text', () => {
    const withImg = { type: 'paragraph', attrs: { bid: 'a0000' }, content: [{ type: 'text', text: 'one two' }, { type: 'image', attrs: { src: 'x' } }] };
    expect(mergeBlocks(doc(withImg), doc({ ...withImg, content: [{ type: 'text', text: 'ONE two' }, withImg.content[1]] }), doc({ ...withImg, content: [{ type: 'text', text: 'one TWO' }, withImg.content[1]] }))).toBeNull();
  });
  it('keeps text styling', () => {
    const b = doc(p('hello world'));
    const m = mergeBlocks(b, doc(p('hello world, again')), doc({ type: 'paragraph', attrs: { bid: 'a0000' }, content: [{ type: 'text', text: 'hello', marks: [{ type: 'bold' }] }, { type: 'text', text: ' world' }] }));
    const c = (m as unknown as { content: { content: { text: string; marks?: unknown[] }[] }[] }).content[0].content;
    expect(c[0]).toEqual({ type: 'text', text: 'hello', marks: [{ type: 'bold' }] });
    expect(out(m)).toBe('hello world, again');
  });
});

import { distanceM, geoStep, geoRemindOf, withGeoRemind } from '../src/domain/geoRemind';
describe('reminders near a place (G05)', () => {
  const note = (id: string, g: object | null) => ({ id, state: 'active', properties: g ? { geoRemind: g } : {} });
  it('measures distance on the ground', () => {
    expect(Math.round(distanceM(51.5007, -0.1246, 51.5007, -0.1246))).toBe(0);
    const d = distanceM(51.5007, -0.1246, 51.5014, -0.1419); expect(d).toBeGreaterThan(1150); expect(d).toBeLessThan(1250);
  });
  it('fires on arriving, not again while still near, and again after going away', () => {
    const notes = [note('a', { lat: 10, lon: 10, radius: 200, label: 'Library' })]; const inside = new Set<string>();
    expect(geoStep(notes, 10.01, 10, 20, inside)).toEqual([]);
    expect(geoStep(notes, 10.0005, 10, 20, inside).map((f) => f.id)).toEqual(['a']);
    expect(geoStep(notes, 10.0004, 10, 20, inside)).toEqual([]);
    expect(geoStep(notes, 10.0025, 10, 20, inside)).toEqual([]);                  // 278 m: out of the radius but inside the slack, still counts as there
    expect(geoStep(notes, 10.0004, 10, 20, inside)).toEqual([]);
    expect(geoStep(notes, 10.01, 10, 20, inside)).toEqual([]);                    // really left
    expect(geoStep(notes, 10.0005, 10, 20, inside).map((f) => f.id)).toEqual(['a']);
  });
  it('ignores rough fixes, trashed notes and broken data', () => {
    const inside = new Set<string>();
    expect(geoStep([note('a', { lat: 10, lon: 10, radius: 200 })], 10, 10, 5000, inside)).toEqual([]);
    expect(geoStep([{ ...note('a', { lat: 10, lon: 10, radius: 200 }), state: 'trashed' }], 10, 10, 10, inside)).toEqual([]);
    expect(geoRemindOf(note('x', { lat: 'north', lon: 1, radius: 5 }))).toBeNull(); expect(geoRemindOf(note('x', { lat: 99, lon: 1, radius: 5 }))).toBeNull();
    expect(geoRemindOf(note('x', { lat: 1, lon: 1, radius: 5 }))?.radius).toBe(50);
  });
  it('adds and removes the setting without touching other properties', () => {
    const p = withGeoRemind({ properties: { keep: 1 } }, { lat: 1, lon: 2, radius: 100, label: 'x' }); expect(p).toEqual({ keep: 1, geoRemind: { lat: 1, lon: 2, radius: 100, label: 'x' } });
    expect(withGeoRemind({ properties: p }, null)).toEqual({ keep: 1 });
  });
});

import { afterAll, beforeAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { buildIcs } from '../src/domain/ics';
describe('server: calendar feed (J09)', () => {
  let server: Server; let store: any; let base = ''; const dyn = (q: string) => import(/* @vite-ignore */ q);
  beforeAll(async () => {
    const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); store.close(); });
  const post = async (path: string, body: unknown, token?: string) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) as any }; };
  let n = 0; const user = async () => (await post('/api/register', { email: `g${++n}-${Math.random().toString(36).slice(2)}@example.com`, password: 'correct horse battery' })).json.token as string;
  const ics = buildIcs([], [{ id: 'nb1', name: 'Biology', emoji: null, hue: 0, parentId: null, sort: 0, examDate: Date.UTC(2027, 0, 15), createdAt: 1, updatedAt: 1, state: 'active' }] as never, 0).text;
  it('is off until asked, then serves exactly the uploaded calendar at a secret address', async () => {
    const u = await user();
    expect((await post('/api/calendar/get', {}, u)).json).toEqual({ on: false });
    expect((await post('/api/calendar/put', { text: ics }, u)).status).toBe(409);
    const on = (await post('/api/calendar/new', {}, u)).json; expect(on.on).toBe(true); expect(on.token).toMatch(/^[\w-]{30,}$/);
    expect((await fetch(`${base}/api/calendar/feed/${on.token}.ics`)).status).toBe(404); // nothing uploaded yet
    expect((await post('/api/calendar/put', { text: 'not a calendar' }, u)).status).toBe(400);
    expect((await post('/api/calendar/put', { text: ics }, u)).json.updatedAt).toBeGreaterThan(0);
    const r = await fetch(`${base}/api/calendar/feed/${on.token}.ics`); expect(r.status).toBe(200); expect(r.headers.get('content-type')).toContain('text/calendar');
    const body = await r.text(); expect(body).toBe(ics); expect(body).toContain('SUMMARY:Exam: Biology');
    expect((await fetch(`${base}/api/calendar/feed/${'a'.repeat(32)}.ics`)).status).toBe(404);
  });
  it('a new address replaces the old one, and turning it off removes it', async () => {
    const u = await user(); const a = (await post('/api/calendar/new', {}, u)).json.token; await post('/api/calendar/put', { text: ics }, u);
    const b = (await post('/api/calendar/new', {}, u)).json.token; expect(b).not.toBe(a);
    expect((await fetch(`${base}/api/calendar/feed/${a}.ics`)).status).toBe(404);
    await post('/api/calendar/put', { text: ics }, u); expect((await fetch(`${base}/api/calendar/feed/${b}.ics`)).status).toBe(200);
    await post('/api/calendar/off', {}, u); expect((await fetch(`${base}/api/calendar/feed/${b}.ics`)).status).toBe(404);
  });
  it('needs sign-in to manage it, keeps accounts apart, and is refused on an encrypted account', async () => {
    expect((await post('/api/calendar/new', {})).status).toBe(401);
    const u1 = await user(); const u2 = await user(); const t1 = (await post('/api/calendar/new', {}, u1)).json.token;
    expect((await post('/api/calendar/get', {}, u2)).json.on).toBe(false);
    await post('/api/calendar/put', { text: ics }, u1); await post('/api/calendar/off', {}, u2); expect((await fetch(`${base}/api/calendar/feed/${t1}.ics`)).status).toBe(200);
    const u3 = await user(); expect((await post('/api/encryption/enable', { kid: 'a'.repeat(16), bundle: { x: 1 } }, u3)).status).toBe(200);
    expect((await post('/api/calendar/new', {}, u3)).status).toBe(409);
  });
});

import { inWorkspace, scopeNotes, scopeNotebooks } from '../src/state/selectors';
describe('workspace switcher (H05)', () => {
  const nb = (id: string, spaceId?: string) => ({ id, name: id, emoji: null, hue: 0, parentId: null, sort: 0, examDate: null, createdAt: 1, updatedAt: 1, state: 'active', ...(spaceId ? { spaceId } : {}) }) as never;
  const books = [nb('mine1'), nb('class1', 's' + 'a'.repeat(24)), nb('class2', 's' + 'b'.repeat(24))];
  const note = (id: string, notebookId: string | null) => ({ id, notebookId }) as never;
  const notes = [note('n1', 'mine1'), note('n2', 'class1'), note('n3', 'class2'), note('n4', null)];
  const ids = (l: { id: string }[]) => l.map((x) => x.id);
  it('everything shows all', () => { expect(ids(scopeNotes(notes, 'all', books))).toEqual(['n1', 'n2', 'n3', 'n4']); expect(ids(scopeNotes(notes, undefined, books))).toHaveLength(4); });
  it('my notebooks leaves out shared ones but keeps the inbox', () => { expect(ids(scopeNotes(notes, 'mine', books))).toEqual(['n1', 'n4']); expect(ids(scopeNotebooks(books, 'mine'))).toEqual(['mine1']); });
  it('a shared workspace shows only its own notes and notebooks', () => {
    const w = 's' + 'a'.repeat(24); expect(ids(scopeNotes(notes, w, books))).toEqual(['n2']); expect(ids(scopeNotebooks(books, w))).toEqual(['class1']);
    expect(inWorkspace(w, null, {})).toBe(false);
  });
});
