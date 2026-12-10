import { describe, it, expect } from 'vitest';
import type { Notebook, Note } from '../src/domain/types';
import { buildNotebookTree, canMoveNotebook, depthOf, descendantIds, subtreeIds, MAX_NOTEBOOK_DEPTH } from '../src/domain/notebooks';
import { cleanTagStyles, isSwatchId, SWATCHES } from '../src/domain/colors';
import { notesForView, rolledNotebookCounts, countNotes } from '../src/state/selectors';
import { createNote, validateNote } from '../src/domain/notes';
import { parseBackup, makeBackup } from '../src/domain/backup';

const nb = (id: string, parentId: string | null = null, sort = 0, state: Notebook['state'] = 'active'): Notebook =>
  ({ id, name: id, emoji: null, hue: 0, parentId, sort, examDate: null, createdAt: 1, updatedAt: 1, state });
const note = (notebookId: string | null, color: string | null = null): Note => ({ ...createNote({ title: 't', notebookId, tags: [], deviceId: 'd' }), color });

describe('notebook tree', () => {
  const all = [nb('sci'), nb('chem', 'sci'), nb('org', 'chem'), nb('bio', 'sci', 1), nb('art')];
  it('nests children under parents with depth and sort order', () => {
    const t = buildNotebookTree(all);
    expect(t.map((n) => n.notebook.id)).toEqual(['art', 'sci'].sort((a, b) => all.find((x) => x.id === a)!.sort - all.find((x) => x.id === b)!.sort || a.localeCompare(b)));
    const sci = t.find((n) => n.notebook.id === 'sci')!;
    expect(sci.children.map((c) => c.notebook.id)).toEqual(['chem', 'bio']);
    expect(sci.children[0].children[0]).toMatchObject({ depth: 2 });
  });
  it('shows orphans and trashed parents at top level instead of losing them', () => {
    const t = buildNotebookTree([nb('a', 'gone'), nb('b', 'c', 0, 'trashed'), nb('c', null, 0, 'trashed'), nb('d', 'c')]);
    expect(t.map((n) => n.notebook.id).sort()).toEqual(['a', 'd']);
  });
  it('survives a corrupt cycle', () => {
    const t = buildNotebookTree([nb('a', 'b'), nb('b', 'a')]);
    expect(t.map((n) => n.notebook.id).sort()).toEqual(['a', 'b']);
  });
  it('computes descendants, depth and subtree', () => {
    expect(descendantIds('sci', all).sort()).toEqual(['bio', 'chem', 'org']);
    expect(depthOf('org', all)).toBe(3);
    expect([...subtreeIds('chem', all)].sort()).toEqual(['chem', 'org']);
  });
  it('stops rendering below the maximum depth', () => {
    const deep = [nb('1'), nb('2', '1'), nb('3', '2'), nb('4', '3'), nb('5', '4')];
    let node = buildNotebookTree(deep)[0]; let levels = 1;
    while (node.children.length) { node = node.children[0]; levels++; }
    expect(levels).toBe(MAX_NOTEBOOK_DEPTH);
  });
});

describe('moving notebooks', () => {
  const all = [nb('1'), nb('2', '1'), nb('3', '2'), nb('x'), nb('y', 'x')];
  it('allows top level and sibling moves', () => {
    expect(canMoveNotebook('3', null, all).ok).toBe(true);
    expect(canMoveNotebook('y', '1', all).ok).toBe(true);
  });
  it('rejects self and own descendants', () => {
    expect(canMoveNotebook('1', '1', all).ok).toBe(false);
    expect(canMoveNotebook('1', '3', all).ok).toBe(false);
  });
  it('rejects a move that would exceed the depth limit', () => {
    // 1 > 2 > 3 is depth 3; moving x (with child y, height 2) under 3 gives depth 5
    const r = canMoveNotebook('x', '3', all);
    expect(r.ok).toBe(false);
    expect(canMoveNotebook('y', '3', all).ok).toBe(true); // depth 4
  });
});

describe('notebook views and counts', () => {
  const books = [nb('sci'), nb('chem', 'sci'), nb('art')];
  const notes = [note('sci'), note('chem'), note('chem'), note('art'), note(null)];
  it('a notebook view includes sub-notebook notes', () => {
    expect(notesForView(notes, { kind: 'notebook', id: 'sci' }, books)).toHaveLength(3);
    expect(notesForView(notes, { kind: 'notebook', id: 'chem' }, books)).toHaveLength(2);
    expect(notesForView(notes, { kind: 'notebook', id: 'art' }, books)).toHaveLength(1);
  });
  it('rolls counts up the tree', () => {
    const rolled = rolledNotebookCounts(countNotes(notes).byNotebook, books);
    expect(rolled).toEqual({ sci: 3, chem: 2, art: 1 });
  });
});

describe('colours', () => {
  it('only accepts known swatches', () => {
    expect(SWATCHES.every((s) => isSwatchId(s.id))).toBe(true);
    expect(isSwatchId('pink')).toBe(false);
    expect(isSwatchId(5)).toBe(false);
  });
  it('validateNote rejects unknown colours', () => {
    expect(() => validateNote({ ...note(null), color: 'blue' })).not.toThrow();
    expect(() => validateNote({ ...note(null), color: 'chartreuse' })).toThrow();
  });
  it('backups drop unknown colours instead of keeping them', () => {
    const b = JSON.parse(JSON.stringify(makeBackup([{ ...note(null), color: 'blue' }, { ...note(null), color: 'blue' }], [])));
    b.notes[1].color = '<script>';
    const parsed = parseBackup(JSON.stringify(b));
    expect(parsed.notes.map((n) => n.color)).toEqual(['blue', null]);
  });
  it('cleans tag styles from untrusted storage', () => {
    const out = cleanTagStyles({ exam: { color: 'red', icon: 'star' }, bad: { color: 'nope', icon: 'nope' }, half: { color: 'blue', icon: 'x' }, junk: 5 });
    expect(out).toEqual({ exam: { color: 'red', icon: 'star' }, half: { color: 'blue', icon: null } });
  });
});
