import { describe, it, expect } from 'vitest';
import { folderFiles, planPull, FOLDER_ID_KEY } from '../src/domain/folderSync';

const note = (id: string, title: string, md: string, over: object = {}) => ({ id, title, text: md, tags: [], notebookId: null, createdAt: 1000, updatedAt: 2000, md, ...over });

describe('notes folder (I06)', () => {
  it('names files after notebooks and titles, and keeps names unique', () => {
    const f = folderFiles([note('aaaaaa1', 'Plan', 'x', { notebookId: 'n1' }), note('aaaaaa2', 'Plan', 'y', { notebookId: 'n1' }), note('aaaaaa3', 'a/b:c', 'z')], (id) => (id === 'n1' ? ['Work'] : []));
    expect(f.map((x) => x.path).sort()).toEqual(['Work/Plan 2.md', 'Work/Plan.md', 'a b c.md']);
    expect(f[0].text).toContain(`${FOLDER_ID_KEY}: aaaaaa1`);
  });
  const W = (f: { id: string; text: string }) => ({ [f.id]: { text: f.text } });
  it('an edited file updates its note; an unchanged one does nothing', () => {
    const [f] = folderFiles([note('aaaaaa1', 'T', 'hello')], () => []); const notes = { aaaaaa1: { id: 'aaaaaa1', state: 'active' } };
    expect(planPull([{ path: f.path, text: f.text, lastModified: 5000 }], notes, W(f), () => 'hello').unchanged).toBe(1);
    const p = planPull([{ path: f.path, text: f.text.replace('hello', 'hello world'), lastModified: 5000 }], notes, W(f), () => 'hello');
    expect(p.updates).toEqual([{ id: 'aaaaaa1', md: 'hello world', path: f.path }]); expect(p.conflicts).toEqual([]);
  });
  it('a note changed in both places keeps both', () => {
    const [f] = folderFiles([note('aaaaaa1', 'T', 'hello')], () => []);
    const p = planPull([{ path: f.path, text: f.text.replace('hello', 'from folder'), lastModified: 5000 }], { aaaaaa1: { id: 'aaaaaa1', state: 'active' } }, W(f), () => 'changed in app');
    expect(p.updates).toEqual([]); expect(p.conflicts).toHaveLength(1);
  });
  it('a note changed only in the app is not overwritten by the older file, and a trashed note is not revived', () => {
    const [f] = folderFiles([note('aaaaaa1', 'T', 'old')], () => []);
    const stale = planPull([{ path: f.path, text: f.text, lastModified: 3000 }], { aaaaaa1: { id: 'aaaaaa1', state: 'active' } }, W(f), () => 'new text');
    expect(stale.updates).toEqual([]); expect(stale.conflicts).toEqual([]); expect(stale.unchanged).toBe(1);
    const trashed = planPull([{ path: f.path, text: f.text.replace('old', 'edited'), lastModified: 9000 }], { aaaaaa1: { id: 'aaaaaa1', state: 'trashed' } }, W(f), () => 'new text');
    expect(trashed.updates).toEqual([]); expect(trashed.adds).toEqual([]);
  });
  it('a file never written by us that differs is kept as a copy, not applied', () => {
    const [f] = folderFiles([note('aaaaaa1', 'T', 'a')], () => []);
    expect(planPull([{ path: f.path, text: f.text.replace('a\n', 'b\n'), lastModified: 1 }], { aaaaaa1: { id: 'aaaaaa1', state: 'active' } }, {}, () => 'a').conflicts).toHaveLength(1);
  });
  it('files without an id become new notes, hidden folders and other types are skipped', () => {
    const p = planPull([{ path: 'School/Maths.md', text: '# Hi\nbody', lastModified: 1 }, { path: '.obsidian/x.md', text: 'x', lastModified: 1 }, { path: 'pic.png', text: 'x', lastModified: 1 }], {}, {}, () => '');
    expect(p.adds).toEqual([{ path: 'School/Maths.md', md: '# Hi\nbody', folder: ['School'], title: 'Maths' }]); expect(p.skipped).toBe(2);
  });
  it('two copies of one note: the newer file wins', () => {
    const [f] = folderFiles([note('aaaaaa1', 'T', 'a')], () => []);
    const p = planPull([{ path: 'T.md', text: f.text.replace('a\n', 'b\n'), lastModified: 6000 }, { path: 'T copy.md', text: f.text.replace('a\n', 'c\n'), lastModified: 7000 }], { aaaaaa1: { id: 'aaaaaa1', state: 'active' } }, { aaaaaa1: { text: f.text } }, () => 'a');
    expect(p.updates[0].md).toBe('c');
  });
});
