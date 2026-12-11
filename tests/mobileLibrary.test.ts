import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import type { Note, Notebook } from '../src/domain/types';
import { SearchIndex } from '../src/domain/search';
import { emptyQuery, type SavedQuery } from '../src/domain/queries';
import { withDoc, withTags, planSaveNotebook, planDeleteNotebook, planRenameTag, planRemoveTag, related, listFor, touch } from '../mobile/src/library';

const P = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const doc = (...ps: unknown[]) => ({ type: 'doc', content: ps }) as never;
const mk = (title: string, text = 'body', extra: Partial<Note> = {}): Note => ({ ...createNote({ deviceId: 'd', title, doc: doc(P(text)) }), ...extra });
const nb = (id: string, name: string, parentId: string | null = null, extra: Partial<Notebook> = {}): Notebook => ({ id, name, emoji: null, hue: 1, parentId, sort: 0, examDate: null, createdAt: 1, updatedAt: 1, state: 'active', ...extra });

describe('phone library: notes', () => {
  it('a body edit refreshes the plain text and picks up inline #tags', () => {
    const n = mk('Bio'); const out = withDoc(n, doc(P('Mitochondria #biology/cells')), 'phone');
    expect(out.text).toContain('Mitochondria'); expect(out.tags).toContain('biology/cells'); expect(out.rev).toBe(n.rev + 1); expect(out.deviceId).toBe('phone');
  });
  it('refuses a title that is too long, with the web app\'s limit', () => { expect(() => withDoc(mk('x'), doc(P('a')), 'p', 'y'.repeat(400)).title.length).not.toThrow(); expect(withDoc(mk('x'), doc(P('a')), 'p', 'y'.repeat(400)).title.length).toBe(300); });
  it('sets tags in their normal form', () => { expect(withTags(mk('t'), ['Chem Lab', ' bio/Cells '], 'p').tags).toEqual(['chem-lab', 'bio/cells']); });
});

describe('phone library: notebooks', () => {
  it('creates a notebook inside another, and refuses going too deep or into itself', () => {
    const a = nb('a', 'Science'); const b = nb('b', 'Biology', 'a'); const c = nb('c', 'Cells', 'b'); const d = nb('d', 'Organelles', 'c');
    const all = [a, b, c, d];
    const ok = planSaveNotebook(null, '  Genetics ', 3, 'a', all); expect(ok.ok && ok.notebook.name).toBe('Genetics'); expect(ok.ok && ok.notebook.parentId).toBe('a');
    const deep = planSaveNotebook(null, 'Too deep', 1, 'd', all); expect(deep.ok).toBe(false);
    const cycle = planSaveNotebook(a, 'Science', 1, 'c', all); expect(cycle.ok).toBe(false);
    expect(planSaveNotebook(null, '   ', 1, null, all).ok).toBe(false);
  });
  it('a notebook made inside a shared one is shared too', () => {
    const shared = nb('s', 'Team', null, { spaceId: 'space1' }); const r = planSaveNotebook(null, 'Week 1', 1, 's', [shared]);
    expect(r.ok && r.notebook.spaceId).toBe('space1');
  });
  it('deleting moves notes and sub-notebooks up one level and keeps everything', () => {
    const top = nb('top', 'Science'); const mid = nb('mid', 'Biology', 'top'); const kid = nb('kid', 'Cells', 'mid');
    const n1 = mk('In mid', 'x', { notebookId: 'mid' }); const n2 = mk('Elsewhere', 'x', { notebookId: 'top' });
    const r = planDeleteNotebook('mid', [top, mid, kid], [n1, n2], 'phone');
    expect(r.ok).toBe(true); if (!r.ok) return;
    expect(r.deleteId).toBe('mid'); expect(r.notes.map((n) => [n.title, n.notebookId])).toEqual([['In mid', 'top']]); expect(r.notebooks.map((b) => [b.id, b.parentId])).toEqual([['kid', 'top']]); expect(r.moved).toBe(1);
  });
  it('refuses to delete a shared notebook here', () => { expect(planDeleteNotebook('s', [nb('s', 'Team', null, { spaceId: 'x' })], [], 'p').ok).toBe(false); });
});

describe('phone library: tags', () => {
  it('renames a tag and everything under it, and removes one', () => {
    const a = mk('A', 'x', { tags: ['chem', 'chem/organic'] }); const b = mk('B', 'x', { tags: ['bio'] });
    const renamed = planRenameTag([a, b], 'chem', 'science/chem', 'p'); expect(renamed).toHaveLength(1); expect(renamed[0].tags).toEqual(['science/chem', 'science/chem/organic']);
    const removed = planRemoveTag([a, b], 'chem', 'p'); expect(removed).toHaveLength(1); expect(removed[0].tags).toEqual([]);
  });
});

describe('phone library: links, lists and search', () => {
  const link = (id: string, title: string) => ({ type: 'paragraph', content: [{ type: 'wikiLink', attrs: { noteId: id, title } }] });
  it('finds backlinks, outgoing links and unlinked mentions', () => {
    const target = { ...mk('Mitochondria Notes'), id: 'target01' }; const linker = { ...createNote({ deviceId: 'd', title: 'Linker', doc: doc(link('target01', 'Mitochondria Notes')) }), id: 'linker01' };
    const mentioner = { ...mk('Mentioner', 'See also Mitochondria Notes for details'), id: 'mention1' };
    const r = related('target01', [target, linker, mentioner]);
    expect(r.backlinks.map((n) => n.id)).toEqual(['linker01']); expect(r.mentions.map((n) => n.id)).toEqual(['mention1']); expect(related('linker01', [target, linker, mentioner]).outgoing.map((n) => n.id)).toEqual(['target01']);
  });
  it('lists by notebook (with sub-notebooks), tag, favourites, archive, trash and smart folder, and searches', () => {
    const top = nb('top', 'Science'); const sub = nb('sub', 'Bio', 'top');
    const a = mk('Cells', 'cell wall membrane', { notebookId: 'sub', tags: ['bio/cells'], favorite: true }); const b = mk('Atoms', 'proton neutron', { notebookId: 'top', tags: ['chem'] });
    const c = mk('Old', 'old', { state: 'archived' }); const d = mk('Gone', 'gone', { state: 'trashed', trashedAt: 5 });
    const notes = [a, b, c, d]; const idx = new SearchIndex(); idx.rebuild(notes);
    const saved: SavedQuery[] = [{ id: 'q1', name: 'Chem', kind: 'smart', createdAt: 1, query: { ...emptyQuery(), tags: ['chem'] } }];
    const titles = (f: Parameters<typeof listFor>[0]) => listFor(f, notes, [top, sub], saved, idx).map((n) => n.title).sort();
    expect(titles({ kind: 'all' })).toEqual(['Atoms', 'Cells']); expect(titles({ kind: 'notebook', id: 'top' })).toEqual(['Atoms', 'Cells']); expect(titles({ kind: 'notebook', id: 'sub' })).toEqual(['Cells']);
    expect(titles({ kind: 'tag', path: 'bio' })).toEqual(['Cells']); expect(titles({ kind: 'favorites' })).toEqual(['Cells']); expect(titles({ kind: 'archive' })).toEqual(['Old']); expect(titles({ kind: 'trash' })).toEqual(['Gone']);
    expect(titles({ kind: 'smart', id: 'q1' })).toEqual(['Atoms']); expect(titles({ kind: 'search', q: 'membran' })).toEqual(['Cells']); expect(titles({ kind: 'search', q: 'protn' })).toEqual(['Atoms']); // typo tolerance
  });
  it('touch bumps the revision and stamps the device', () => { const n = mk('t'); const t = touch(n, { pinned: true }, 'phone', 99); expect([t.rev, t.updatedAt, t.deviceId, t.pinned]).toEqual([n.rev + 1, 99, 'phone', true]); });
});
