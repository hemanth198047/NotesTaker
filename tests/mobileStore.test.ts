import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRepo, openRepo } from '../src/data/repo';
import { createNote } from '../src/domain/notes';
import { newId } from '../src/domain/ids';
import type { Note, Notebook } from '../src/domain/types';
import { signIn, syncOnce, type SyncDeps } from '../src/sync/engine';
import { openSqlStore, type SqlDb } from '../mobile/src/data/idbShim';

/** SQLite from Node, standing in for the phone's expo-sqlite: same SQL, same adapter. */
const nodeSql = (): SqlDb => { const db = new DatabaseSync(':memory:'); return { run: (s, p = []) => { db.prepare(s).run(...(p as never[])); }, all: (s, p = []) => db.prepare(s).all(...(p as never[])) as Record<string, unknown>[] }; };
const phoneRepo = async () => createRepo((await openSqlStore(nodeSql())) as never);
const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const mkNote = (title: string, text = 'body', nb: string | null = null): Note => createNote({ deviceId: 'phone', title, notebookId: nb, doc: doc(text) as never });
const mkNb = (name: string): Notebook => ({ id: newId(), name, emoji: null, hue: 1, parentId: null, sort: 0, examDate: null, createdAt: 1, updatedAt: 1, state: 'active' });

describe('the phone storage layer runs the web repo unchanged', () => {
  it('stores notes, notebooks, settings and files and reads them back', async () => {
    const repo = await phoneRepo(); const nb = mkNb('Biology'); const n = mkNote('Cells', 'cell wall', nb.id);
    await repo.putNotebook(nb); await repo.putNote(n);
    expect((await repo.allNotes()).map((x) => x.title)).toEqual(['Cells']); expect((await repo.allNotebooks())[0].name).toBe('Biology');
    await repo.setSetting('prefs', { a: 1 }); expect(await repo.getSetting('prefs', null)).toEqual({ a: 1 });
    const blob = new Blob(['PIC-BYTES'], { type: 'image/png' });
    await repo.putFile({ id: 'file0001', noteId: n.id, name: 'a.png', mime: 'image/png', size: blob.size, kind: 'image', createdAt: 1, blob } as never);
    expect(await (await repo.getFile('file0001'))!.blob.text()).toBe('PIC-BYTES'); expect((await repo.allFileMetas())[0].name).toBe('a.png');
    expect(await repo.fileIdsOfNote(n.id)).toEqual(['file0001']);
    await repo.deleteNotes([n.id]); expect(await repo.allNotes()).toEqual([]);
  });
  it('marks changes dirty only while signed in, and lists them', async () => {
    const repo = await phoneRepo(); await repo.putNote(mkNote('Before')); expect(await repo.sync.dirty()).toEqual([]);
    repo.setSyncOn(true); const n = mkNote('After'); await repo.putNote(n);
    expect((await repo.sync.dirty()).map((d) => `${d.coll}/${d.id}`)).toEqual([`notes/${n.id}`]);
  });
});

describe('sync between the web app and the phone', () => {
  let server: Server; let store: any; let base = '';
  beforeAll(async () => {
    const dyn = (p: string) => import(/* @vite-ignore */ p);
    const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); store.close(); });
  const deps = (repo: SyncDeps['repo']): SyncDeps => ({ repo, fetch, base, newId: () => newId(Date.now() + Math.floor(Math.random() * 1e6)) });

  it('a note written on the web appears on the phone, an edit on the phone returns to the web, and a picture follows', async () => {
    const email = `phone${Date.now()}@example.com`; const pw = 'correct horse battery';
    const web = deps(await openRepo('mob-web')); const phone = deps(await phoneRepo());
    await signIn(web, 'register', email, pw); await signIn(phone, 'login', email, pw);
    const nb = mkNb('Chemistry'); const n = mkNote('Bonds', 'ionic bond', nb.id);
    await web.repo.putNotebook(nb); await web.repo.putNote(n);
    const pic = new Blob(['WEB-PICTURE'], { type: 'image/png' });
    await web.repo.putFile({ id: 'filePIC1', noteId: n.id, name: 'p.png', mime: 'image/png', size: pic.size, kind: 'image', createdAt: 1, blob: pic } as never);
    await syncOnce(web); await syncOnce(phone);
    expect((await phone.repo.allNotes()).map((x) => x.title)).toEqual(['Bonds']); expect((await phone.repo.allNotebooks())[0].name).toBe('Chemistry');
    expect(await (await phone.repo.getFile('filePIC1'))!.blob.text()).toBe('WEB-PICTURE');
    // edit on the phone, and make a new note there
    const onPhone = (await phone.repo.allNotes())[0]; await phone.repo.putNote({ ...onPhone, title: 'Bonds (edited on phone)', updatedAt: onPhone.updatedAt + 10 });
    const fresh = mkNote('Made on the phone', 'hello from mobile'); await phone.repo.putNote(fresh);
    await syncOnce(phone); await syncOnce(web);
    expect((await web.repo.allNotes()).map((x) => x.title).sort()).toEqual(['Bonds (edited on phone)', 'Made on the phone']);
  });
  it('edits to different paragraphs on web and phone are merged, not lost', async () => {
    const email = `phone2${Date.now()}@example.com`; const pw = 'correct horse battery';
    const web = deps(await openRepo('mob-web2')); const phone = deps(await phoneRepo());
    await signIn(web, 'register', email, pw); await signIn(phone, 'login', email, pw);
    const two = { type: 'doc', content: [{ type: 'paragraph', attrs: { id: 'bA' }, content: [{ type: 'text', text: 'first' }] }, { type: 'paragraph', attrs: { id: 'bB' }, content: [{ type: 'text', text: 'second' }] }] };
    const n = createNote({ deviceId: 'w', title: 'Two', notebookId: null, doc: two as never }); await web.repo.putNote(n); await syncOnce(web); await syncOnce(phone);
    const p = (await phone.repo.allNotes())[0]; const w = (await web.repo.allNotes())[0];
    const edit = (nn: Note, idx: number, text: string, at: number): Note => { const d = JSON.parse(JSON.stringify(nn.doc)); d.content[idx].content[0].text = text; return { ...nn, doc: d, text: d.content.map((c: any) => c.content[0].text).join('\n'), updatedAt: at }; };
    await web.repo.putNote(edit(w, 0, 'first (web)', w.updatedAt + 5)); await phone.repo.putNote(edit(p, 1, 'second (phone)', p.updatedAt + 6));
    await syncOnce(web); await syncOnce(phone); await syncOnce(web);
    for (const d of [web, phone]) { const t = (await d.repo.allNotes()).map((x) => x.text).join('|'); expect(t).toContain('first (web)'); expect(t).toContain('second (phone)'); }
  });
});
