import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import WebSocket from 'ws';
import { LiveProvider } from '../src/live/provider';

let server: Server; let store: any; let base = ''; let wsUrl = '';
beforeAll(async () => {
  const dyn = (p: string) => import(/* @vite-ignore */ p);
  const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
  store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port; base = `http://127.0.0.1:${port}`; wsUrl = `ws://127.0.0.1:${port}/api/live`;
});
afterAll(() => { server.close(); store.close(); });
const post = async (path: string, body: unknown, token?: string) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }); return { status: r.status, json: (await r.json().catch(() => ({}))) as any }; };
let n = 0;
const user = async () => (await post('/api/register', { email: `live${++n}-${Math.random().toString(36).slice(2, 6)}@example.com`, password: 'correct horse battery' })).json.token as string;
const factory = (u: string) => new WebSocket(u) as never;
const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };
async function setup() {
  const owner = await user(); const id = (await post('/api/spaces/create', { name: 'Bio' }, owner)).json.id as string;
  const mk = async (role: 'edit' | 'view') => { const t = await user(); const inv = (await post('/api/spaces/invite', { id, role, uses: 1 }, owner)).json.token; await post('/api/spaces/join', { token: inv }, t); return t; };
  return { owner, id, friend: await mk('edit'), reader: await mk('view') };
}
const open = (token: string, space: string, note = 'note-abc123', retry = false) => new LiveProvider({ url: wsUrl, token, space, note, factory, retry });
const text = (p: LiveProvider) => p.doc.getText('t');

describe('live co-editing server (H02)', () => {
  it('refuses people who are not signed in or may only read', async () => {
    const s = await setup(); const bad = open('nope', s.id); const view = open(s.reader, s.id);
    await until(() => bad.status === 'refused' && view.status === 'refused'); expect(bad.closeCode).toBe(4401); expect(view.closeCode).toBe(4403); bad.destroy(); view.destroy();
  });
  it('refuses someone who is not in the shared notebook', async () => {
    const s = await setup(); const stranger = await user(); const p = open(stranger, s.id); await until(() => p.status === 'refused'); expect(p.closeCode).toBe(4403); p.destroy();
  });
  it('relays edits both ways and the two copies end up identical, even when typed at the same moment', async () => {
    const s = await setup(); const a = open(s.owner, s.id); const b = open(s.friend, s.id); await until(() => a.ready && b.ready);
    text(a).insert(0, 'Hello'); await until(() => text(b).toString() === 'Hello');
    text(a).insert(5, ' from A'); text(b).insert(0, 'B says: '); // at the same moment
    await until(() => text(a).toString() === text(b).toString() && text(a).toString().length === 'B says: Hello from A'.length);
    expect(text(a).toString()).toBe('B says: Hello from A'); a.destroy(); b.destroy();
  });
  it('shows who else is here, by name, and removes them when they leave', async () => {
    const s = await setup(); const a = open(s.owner, s.id); const b = open(s.friend, s.id); await until(() => a.ready && b.ready);
    await until(() => a.others().length === 1 && b.others().length === 1); expect(a.others()[0].name).toMatch(/^live\d+/); expect(a.others()[0].color).toMatch(/^#/);
    b.destroy(); await until(() => a.others().length === 0); a.destroy();
  });
  it('picks one person to save the note, and hands over when they leave', async () => {
    const s = await setup(); const a = open(s.owner, s.id); await until(() => a.ready); const b = open(s.friend, s.id); await until(() => b.ready);
    expect(a.writer).toBe(true); expect(b.writer).toBe(false); a.destroy(); await until(() => b.writer); b.destroy();
  });
  it('asks exactly one person to put the saved note into an empty room', async () => {
    const s = await setup(); const a = open(s.owner, s.id); await until(() => a.ready); const b = open(s.friend, s.id); await until(() => b.ready);
    expect(a.seed).toBe(true); expect(b.seed).toBe(false); a.destroy(); b.destroy();
  });
  it('keeps a note\'s live copy for a while after the last person leaves, so a dropped connection can come back', async () => {
    const s = await setup(); const a = open(s.owner, s.id); await until(() => a.ready); text(a).insert(0, 'kept'); await new Promise((r) => setTimeout(r, 80)); a.destroy();
    const b = open(s.friend, s.id); await until(() => b.ready); expect(text(b).toString()).toBe('kept'); b.destroy();
  });
  it('different notes do not share a room', async () => {
    const s = await setup(); const a = open(s.owner, s.id, 'note-one-11'); const b = open(s.friend, s.id, 'note-two-22'); await until(() => a.ready && b.ready);
    text(a).insert(0, 'only A'); await new Promise((r) => setTimeout(r, 150)); expect(text(b).toString()).toBe(''); a.destroy(); b.destroy();
  });
  it('drops a connection that sends rubbish', async () => {
    const s = await setup(); const ws = new WebSocket(wsUrl); const code = await new Promise<number>((res) => { ws.on('open', () => ws.send(Buffer.from([9, 9]))); ws.on('close', (c: number) => res(c)); }); expect(code).toBe(4400);
    expect(s.id).toBeTruthy();
  });
});
