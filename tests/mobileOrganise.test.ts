import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import { snapshotOf, neighbours, switcher, applyBulk, orphans, cleanReading, cleanDensity, graphLayout } from '../mobile/src/organise';

const P = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const link = (id: string, title: string) => ({ type: 'paragraph', content: [{ type: 'wikiLink', attrs: { noteId: id, title } }] });
const mk = (title: string, text = 'body', ...extra: unknown[]) => ({ ...createNote({ deviceId: 'd', title, doc: { type: 'doc', content: [P(text), ...extra] } as never }), text });
const a = mk('Alpha', 'first'); const b = mk('Beta', 'second'); const c = mk('Gamma', 'third');
const linked = { ...a, doc: { type: 'doc', content: [link(b.id, 'Beta')] } as never };

describe('phone organising rules', () => {
  it('takes a history snapshot at most once per five minutes and never for empty, locked or trashed notes', () => {
    expect(snapshotOf(a, null, 1000)?.noteId).toBe(a.id); expect(snapshotOf(a, 1000, 2000)).toBeNull(); expect(snapshotOf(a, 1000, 1000 + 5 * 60_000)).not.toBeNull();
    expect(snapshotOf({ ...a, text: ' ' }, null)).toBeNull(); expect(snapshotOf({ ...a, state: 'trashed' }, null)).toBeNull(); expect(snapshotOf(a, 1000, 2000, true)).not.toBeNull();
  });
  it('finds links out and backlinks, and notes with no links', () => {
    expect(neighbours([linked, b, c], a.id).out.map((x) => x.title)).toEqual(['Beta']); expect(neighbours([linked, b, c], b.id).into.map((x) => x.title)).toEqual(['Alpha']);
    expect(orphans([linked, b, c]).map((n) => n.title)).toEqual(['Gamma']); expect(graphLayout([linked, b, c], a.id, 300, 300).nodes.length).toBe(2);
  });
  it('quick switcher ranks prefix over word start over substring and lists recent notes with no query', () => {
    const ns = [mk('Chemistry notes'), mk('Organic chem'), mk('Archem'), mk('Maths')]; expect(switcher(ns, 'chem').map((h) => h.title)).toEqual(['Chemistry notes', 'Organic chem', 'Archem']); expect(switcher(ns, '').length).toBe(4); expect(switcher(ns, 'zzz')).toEqual([]);
  });
  it('bulk actions touch only notes that change', () => {
    const r = applyBulk([a, { ...b, favorite: true }, c], new Set([a.id, b.id]), { kind: 'favorite', on: true }, 'phone'); expect(r.map((n) => n.id)).toEqual([a.id]);
    expect(applyBulk([a], new Set([a.id]), { kind: 'tag', tag: 'x' }, 'p')[0].tags).toContain('x'); expect(applyBulk([a], new Set([a.id]), { kind: 'trash' }, 'p', 5)[0].state).toBe('trashed');
    expect(applyBulk([a], new Set(), { kind: 'trash' }, 'p')).toEqual([]);
  });
  it('cleans reading and density settings', () => { expect(cleanReading({ size: 99, font: 'x', width: -4 })).toEqual({ font: 'system-ui, sans-serif', size: 28, width: 0 }); expect(cleanDensity('cards')).toBe('cards'); expect(cleanDensity('zz')).toBe('comfortable'); });
});
