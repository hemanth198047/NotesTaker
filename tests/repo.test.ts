import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { openRepo } from '../src/data/repo';
import { openMarginalia } from '../src/data/db';
import { createNote } from '../src/domain/notes';
import { markdownToDoc } from '../src/domain/markdown';
import { buildSample } from '../src/domain/sample';

let n = 0;
const fresh = () => openRepo(`test-${n++}`);
const note = (md: string) => { const { title, doc } = markdownToDoc(md); return createNote({ title, doc, deviceId: 'd' }); };

describe('repo', () => {
  let repo: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { repo = await fresh(); });

  it('saves, reads back and updates notes', async () => {
    const a = note('# A\n\nbody');
    await repo.putNote(a);
    expect((await repo.allNotes())[0]).toEqual(a);
    await repo.putNote({ ...a, title: 'B', rev: 2 });
    const all = await repo.allNotes();
    expect(all).toHaveLength(1);
    expect(all[0].title).toBe('B');
  });
  it('refuses invalid notes and leaves storage untouched', async () => {
    const a = note('x');
    await expect(repo.putNote({ ...a, title: 'x'.repeat(400) })).rejects.toThrow();
    expect(await repo.allNotes()).toHaveLength(0);
  });
  it('bulk writes are all-or-nothing on validation', async () => {
    const good = note('ok');
    await expect(repo.putNotes([good, { ...good, id: 'x', state: 'weird' as never }])).rejects.toThrow();
    expect(await repo.allNotes()).toHaveLength(0);
  });
  it('deletes one or many', async () => {
    const [a, b, c] = [note('a'), note('b'), note('c')];
    await repo.putNotes([a, b, c]);
    await repo.deleteNote(a.id);
    await repo.deleteNotes([b.id, c.id]);
    expect(await repo.allNotes()).toEqual([]);
  });
  it('stores notebooks sorted, and settings/meta with defaults', async () => {
    const s = buildSample('d');
    await repo.putNotebooks([...s.notebooks].reverse());
    expect((await repo.allNotebooks()).map((b) => b.name)).toEqual(s.notebooks.map((b) => b.name));
    expect(await repo.getSetting('theme', 'system')).toBe('system');
    await repo.setSetting('theme', 'dark');
    expect(await repo.getSetting('theme', 'system')).toBe('dark');
    expect(await repo.getMeta('x')).toBeUndefined();
    await repo.setMeta('x', 1);
    expect(await repo.getMeta('x')).toBe(1);
  });
  it('persists across reopen of the same database', async () => {
    const name = `persist-${n++}`;
    const r1 = await openRepo(name);
    await r1.putNote(note('# kept'));
    r1.close();
    const r2 = await openRepo(name);
    expect((await r2.allNotes())[0].title).toBe('kept');
  });
  it('creates the expected stores and indexes', async () => {
    const db = await openMarginalia(`schema-${n++}`);
    expect([...db.objectStoreNames].sort()).toEqual(['cards', 'files', 'meta', 'notebooks', 'notes', 'revlog', 'settings', 'sync', 'versions']);
    expect([...db.transaction('notes').store.indexNames].sort()).toEqual(['notebookId', 'state', 'updatedAt']);
  });
});
