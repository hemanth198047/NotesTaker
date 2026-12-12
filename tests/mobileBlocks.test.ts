import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import { blocksOf, embedFor, embedNode, candidates } from '../mobile/src/blocks';
import { fileTextByNote } from '../mobile/src/fileText';
import { SearchIndex } from '../src/domain/search';
import { resolveEmbed } from '../src/domain/embeds';
const P = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const note = (title: string, texts: string[]) => createNote({ deviceId: 'd', title, doc: { type: 'doc', content: texts.map(P) } as never });
describe('block links on the phone', () => {
  it('gives ids to a note that never had any, and the embed resolves', () => {
    const src = note('Source', ['Mitochondria make ATP', 'Second']); const r = blocksOf(src); expect(r.added).toBe(true); expect(r.blocks.map((b) => b.text)).toEqual(['Mitochondria make ATP', 'Second']);
    const a = embedFor(r.note, r.blocks[0])!; expect(embedNode(a).attrs?.noteId).toBe(src.id);
    const res = resolveEmbed({ [src.id]: r.note }, a); expect(res.state).toBe('ok');
    expect(blocksOf(r.note).added).toBe(false);
  });
  it('lists other active unlocked notes only, filtered by title', () => {
    const a = note('Alpha', ['x']), b = note('Beta', ['y']), l = { ...note('Alpine', ['z']), lock: { v: 1 } as never }, t = { ...note('Alto', ['w']), state: 'trashed' as const };
    expect(candidates([a, b, l, t], a.id, '').map((n) => n.title)).toEqual(['Beta']); expect(candidates([a, b, l, t], 'zzz', 'al').map((n) => n.title)).toEqual(['Alpha']);
  });
});
describe('search inside attachments', () => {
  it('finds a note by text read from its picture or recording', () => {
    const n = note('Field trip', ['Went to the lake']); const m = note('Other', ['nothing']);
    const ft = fileTextByNote([{ noteId: n.id, name: 'board.jpg', text: 'photosynthesis diagram', highlights: [] }, { noteId: n.id, name: 'x.m4a', text: undefined, highlights: [] }]);
    const ix = new SearchIndex(); ix.rebuild([n, m], ft); expect(ix.search('photosynthesis').map((h) => h.id)).toEqual([n.id]);
  });
});
import { chunksOf } from '../mobile/src/pdfBridge';
import { laterChange } from '../mobile/src/liveSync';
describe('pdf hand-over and live refresh', () => {
  it('splits a PDF into pieces that join back', () => { const s = 'abc'.repeat(300_000); const p = chunksOf(s); expect(p.length).toBe(3); expect(p.join('')).toBe(s); expect(chunksOf('')).toEqual(['']); });
  it('only refreshes for a real later change by someone else', () => {
    const a = { updatedAt: 10, text: 'a', title: 't', rev: 1 };
    expect(laterChange(a, { ...a, updatedAt: 20, text: 'b' })).toBe(true); expect(laterChange(a, { ...a, updatedAt: 5, text: 'b' })).toBe(false); expect(laterChange(a, { ...a, updatedAt: 20 })).toBe(false); expect(laterChange(a, { ...a, updatedAt: 20, rev: 2 })).toBe(true);
  });
});
