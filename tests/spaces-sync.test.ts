import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { openRepo } from '../src/data/repo';
import { createNote } from '../src/domain/notes';
import { newId } from '../src/domain/ids';
import type { Note, Notebook } from '../src/domain/types';
import { signIn, syncOnce, readActivity, spaceCreate, spaceInvite, spaceJoin, spacesList, spaceLeave, spaceDelete, spaceRemove, spaceMembers, reconcileSpaces, type SyncDeps } from '../src/sync/engine';

const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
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
async function device(account: string) {
  const repo = await openRepo(`sp-${++counter}`);
  const deps: SyncDeps = { repo, fetch, base, newId: () => newId(Date.now() + Math.floor(Math.random() * 1e6)) };
  await signIn(deps, 'login', account, 'correct horse battery').catch(async () => { await signIn(deps, 'register', account, 'correct horse battery'); });
  return { repo, deps, sync: () => syncOnce(deps) };
}
type Dev = Awaited<ReturnType<typeof device>>;
const em = () => `sp${++counter}-${Math.random().toString(36).slice(2)}@example.com`;
const mkNb = (name: string): Notebook => ({ id: newId(), name, emoji: null, hue: 1, parentId: null, sort: 0, examDate: null, createdAt: 1, updatedAt: 1, state: 'active' });
const mkNote = (title: string, notebookId: string | null, text = 'body'): Note => createNote({ deviceId: 'dev', title, notebookId, doc: doc(text) as never });
const titles = async (d: Dev) => (await d.repo.allNotes()).map((n) => n.title).sort();

/** The owner shares a notebook with one note in it; returns what the others need. */
async function shared() {
  const owner = await device(em()); const nb = mkNb('Biology'); const n1 = mkNote('Cells', nb.id, 'cell wall');
  await owner.repo.putNotebook(nb); await owner.repo.putNote(n1); await owner.sync();
  const space = await spaceCreate(owner.deps, 'Biology');
  await owner.repo.putNotebook({ ...nb, spaceId: space, updatedAt: 5 });
  await owner.repo.sync.dirtyForce('notes', n1.id); await owner.sync();
  return { owner, nb, n1, space };
}
async function join(space: string, owner: Dev, role: 'view' | 'edit') {
  const d = await device(em()); const tok = await spaceInvite(owner.deps, space, role);
  await spaceJoin(d.deps, tok); await d.sync(); return d;
}

describe('pictures and files in shared notebooks (H05)', () => {
  const fileMeta = (id: string, noteId: string, size: number) => ({ id, noteId, name: 'fig.png', mime: 'image/png', size, kind: 'image', createdAt: 1000 });
  it('a picture in a shared note reaches members, is kept under the space, and outsiders and readers cannot change it', async () => {
    const { owner, n1, space } = await shared();
    const bytes = new Blob(['SHARED-PICTURE-BYTES'], { type: 'image/png' });
    await owner.repo.putFile({ ...fileMeta('fileSHR1', n1.id, bytes.size), blob: bytes } as any); await owner.sync();
    const rec = store.db.prepare("SELECT user_id FROM records WHERE coll = 'files' AND id = 'fileSHR1' AND deleted = 0").get() as any; expect(rec.user_id).toBe(space); // under the space, not the uploader
    const friend = await join(space, owner, 'edit'); await friend.sync();
    expect(await (await friend.repo.getFile('fileSHR1'))!.blob.text()).toBe('SHARED-PICTURE-BYTES');
    // an editor can add a picture too, and the owner receives it
    const more = new Blob(['EDITOR-PICTURE'], { type: 'image/png' });
    await friend.repo.putFile({ ...fileMeta('fileSHR2', n1.id, more.size), blob: more } as any); await friend.sync(); await owner.sync();
    expect(await (await owner.repo.getFile('fileSHR2'))!.blob.text()).toBe('EDITOR-PICTURE');
    // a reader gets the picture but cannot upload one
    const reader = await join(space, owner, 'view'); await reader.sync();
    expect(await (await reader.repo.getFile('fileSHR1'))!.blob.text()).toBe('SHARED-PICTURE-BYTES');
    const hash = [...store.db.prepare("SELECT hash FROM blobs WHERE user_id = ?").all(space)].map((r: any) => r.hash)[0];
    const tok = (await reader.repo.sync.get<{ token: string }>('account'))!.token;
    expect((await fetch(`${base}/api/blob/${'ab'.repeat(32)}?space=${space}`, { method: 'PUT', headers: { authorization: `Bearer ${tok}` }, body: 'x' })).status).toBe(403);
    // someone who is not a member gets nothing
    const out = await device(em()); const otok = (await out.repo.sync.get<{ token: string }>('account'))!.token;
    expect((await fetch(`${base}/api/blob/${hash}?space=${space}`, { headers: { authorization: `Bearer ${otok}` } })).status).toBe(404);
    expect((await fetch(`${base}/api/blob/${hash}`, { headers: { authorization: `Bearer ${otok}` } })).status).toBe(404);
  });
});

describe('pictures that existed before sharing (H05)', () => {
  it('move into the space with their note', async () => {
    const owner = await device(em()); const nb = mkNb('Chem'); const n = mkNote('Bonds', nb.id, 'ionic');
    await owner.repo.putNotebook(nb); await owner.repo.putNote(n);
    const bytes = new Blob(['BEFORE-SHARING'], { type: 'image/png' });
    await owner.repo.putFile({ id: 'fileOLD1', noteId: n.id, name: 'a.png', mime: 'image/png', size: bytes.size, kind: 'image', createdAt: 1, blob: bytes } as any); await owner.sync();
    const space = await spaceCreate(owner.deps, 'Chem'); await owner.repo.putNotebook({ ...nb, spaceId: space, updatedAt: 9 });
    await owner.repo.sync.dirtyForce('notes', n.id); await owner.repo.sync.dirtyForce('files', 'fileOLD1'); await owner.sync();
    expect((store.db.prepare("SELECT user_id FROM records WHERE coll = 'files' AND id = 'fileOLD1' AND deleted = 0").get() as any).user_id).toBe(space);
    const friend = await join(space, owner, 'view'); await friend.sync();
    expect(await (await friend.repo.getFile('fileOLD1'))!.blob.text()).toBe('BEFORE-SHARING');
  });
});

describe('shared notebooks, end to end', () => {
  it('moves a notebook and its notes into the shared space and out of the personal one', async () => {
    const { space, n1 } = await shared();
    const recs = store.db.prepare('SELECT user_id, coll, id, deleted FROM records WHERE id = ?').all(n1.id);
    expect(recs.find((r: any) => r.user_id === space)?.deleted).toBe(0);
    expect(recs.find((r: any) => r.user_id !== space)?.deleted).toBe(1); // the personal copy was removed
  });

  it('an invited editor sees the notebook and its notes, edits them, and the owner sees the edit', async () => {
    const { owner, nb, n1, space } = await shared(); const friend = await join(space, owner, 'edit');
    expect(await titles(friend)).toEqual(['Cells']);
    expect((await friend.repo.allNotebooks()).find((b) => b.id === nb.id)?.spaceId).toBe(space);
    const mine = (await friend.repo.allNotes())[0];
    await friend.repo.putNote({ ...mine, doc: doc('cell wall and membrane') as never, text: 'cell wall and membrane', rev: mine.rev + 1, updatedAt: mine.updatedAt + 10 });
    await friend.sync(); await owner.sync();
    expect((await owner.repo.allNotes()).find((n) => n.id === n1.id)?.text).toBe('cell wall and membrane');
    const added = mkNote('Friend note', nb.id, 'new from friend'); await friend.repo.putNote(added); await friend.sync(); await owner.sync();
    expect(await titles(owner)).toEqual(['Cells', 'Friend note']);
  });

  it('a viewer can read, but an edit stays on their device and is reported, never sent', async () => {
    const { owner, n1, space } = await shared(); const viewer = await join(space, owner, 'view');
    const mine = (await viewer.repo.allNotes())[0];
    await viewer.repo.putNote({ ...mine, doc: doc('vandalised') as never, text: 'vandalised', rev: mine.rev + 1, updatedAt: mine.updatedAt + 10 });
    await viewer.sync(); await owner.sync();
    expect((await owner.repo.allNotes()).find((n) => n.id === n1.id)?.text).toBe('cell wall');
    expect((await readActivity(viewer.repo)).some((a) => /only read/.test(a.message))).toBe(true);
  });

  it('two people editing different parts of the same shared note are merged', async () => {
    const { owner, n1, space } = await shared(); const friend = await join(space, owner, 'edit');
    const a = (await owner.repo.allNotes()).find((n) => n.id === n1.id)!; const b = (await friend.repo.allNotes())[0];
    await owner.repo.putNote({ ...a, title: 'Cells (owner)', rev: a.rev + 1, updatedAt: a.updatedAt + 10 });
    await friend.repo.putNote({ ...b, tags: ['exam'], rev: b.rev + 1, updatedAt: b.updatedAt + 20 });
    await owner.sync(); await friend.sync(); await owner.sync();
    const o = (await owner.repo.allNotes()).find((n) => n.id === n1.id)!; const f = (await friend.repo.allNotes())[0];
    expect(o.title).toBe('Cells (owner)'); expect(o.tags).toEqual(['exam']);
    expect(f.title).toBe('Cells (owner)'); expect(f.tags).toEqual(['exam']);
  });

  it('moving a note out of the shared notebook removes it for everyone else', async () => {
    const { owner, n1, space } = await shared(); const friend = await join(space, owner, 'edit');
    const a = (await owner.repo.allNotes()).find((n) => n.id === n1.id)!;
    await owner.repo.putNote({ ...a, notebookId: null, rev: a.rev + 1, updatedAt: a.updatedAt + 10 });
    await owner.sync(); await friend.sync();
    expect(await titles(friend)).toEqual([]); expect(await titles(owner)).toEqual(['Cells']);
  });

  it('moving a note into the shared notebook, out, and in again works without a false conflict', async () => {
    const { owner, nb, space } = await shared(); const friend = await join(space, owner, 'edit');
    const priv = mkNote('Roamer', null, 'one'); await owner.repo.putNote(priv); await owner.sync();
    let cur = priv;
    for (const dest of [nb.id, null, nb.id]) {
      cur = { ...cur, notebookId: dest, rev: cur.rev + 1, updatedAt: cur.updatedAt + 10 };
      await owner.repo.putNote(cur); await owner.sync(); await friend.sync();
    }
    expect(await titles(friend)).toEqual(['Cells', 'Roamer']);
    expect(await titles(owner)).toEqual(['Cells', 'Roamer']);
    const log = (await readActivity(owner.repo)).map((a: { text?: string; message?: string }) => a.text ?? a.message ?? '').join('\n');
    expect(log).not.toMatch(/deleted on another device|conflict/i);
  });

  it('a note moved into the shared notebook reaches the others', async () => {
    const { owner, nb, space } = await shared(); const friend = await join(space, owner, 'view');
    const priv = mkNote('Private', null, 'mine'); await owner.repo.putNote(priv); await owner.sync();
    await owner.repo.putNote({ ...priv, notebookId: nb.id, rev: priv.rev + 1, updatedAt: priv.updatedAt + 10 });
    await owner.sync(); await friend.sync();
    expect(await titles(friend)).toEqual(['Cells', 'Private']);
    // and private notes stay private
    const secret = mkNote('Secret', null, 'nobody else'); await owner.repo.putNote(secret); await owner.sync(); await friend.sync();
    expect(await titles(friend)).not.toContain('Secret');
  });

  it('a member who is removed, or a deleted space, leaves them with their own copy', async () => {
    const { owner, space } = await shared(); const friend = await join(space, owner, 'edit');
    const members = await spaceMembers(owner.deps, space);
    await spaceRemove(owner.deps, space, members.find((m) => m.role === 'edit')!.user);
    const list = await spacesList(friend.deps); expect(list).toEqual([]);
    expect(await reconcileSpaces(friend.deps, list)).toHaveLength(1);
    expect((await friend.repo.allNotebooks())[0].spaceId).toBeUndefined();
    await friend.sync();
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM records WHERE user_id = ? AND coll = 'notes' AND deleted = 0").get(space).n).toBe(1); // the owner's copy is untouched
    await spaceDelete(owner.deps, space);
    expect(await spacesList(owner.deps)).toEqual([]);
    expect(await reconcileSpaces(owner.deps, [])).toHaveLength(1);
    await owner.sync();
    expect(await titles(owner)).toEqual(['Cells']);
  });

  it('leaving a space keeps a personal copy and stops updates', async () => {
    const { owner, nb, space } = await shared(); const friend = await join(space, owner, 'edit');
    await spaceLeave(friend.deps, space); await reconcileSpaces(friend.deps, await spacesList(friend.deps)); await friend.sync();
    await owner.repo.putNote(mkNote('After leaving', nb.id)); await owner.sync(); await friend.sync();
    expect(await titles(friend)).toEqual(['Cells']);
  });
});
