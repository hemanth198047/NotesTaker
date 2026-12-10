import { describe, it, expect } from 'vitest';
import { extractInlineTags, syncInlineTags } from '../src/domain/inlineTags';
import { extractLinks, LinkIndex, findMentions, linkMention, mentionable } from '../src/domain/links';
import { cleanQuery, cleanSavedQueries, emptyQuery, runQuery, describeQuery, isEmptyQuery } from '../src/domain/queries';
import { createNote } from '../src/domain/notes';
import type { PMNode } from '../src/domain/types';

const p = (...c: PMNode[]): PMNode => ({ type: 'paragraph', content: c });
const t = (text: string, marks?: PMNode['marks']): PMNode => ({ type: 'text', text, ...(marks ? { marks } : {}) });
const doc = (...c: PMNode[]): PMNode => ({ type: 'doc', content: c });
const wl = (noteId: string, title = 'T'): PMNode => ({ type: 'wikiLink', attrs: { noteId, title } });

describe('inline tags', () => {
  it('finds tags, nested tags and unicode, lowercased and de-duplicated', () => {
    expect(extractInlineTags(doc(p(t('Study #Biology and #bio/cells, again #biology. #héllo'))))).toEqual(['biology', 'bio/cells', 'héllo']);
  });
  it('ignores headings markers, urls, numbers, entities, code and links', () => {
    const d = doc(
      p(t('see https://x.org/a#frag and #123 and a&#39;b and word#nope')),
      p(t('#incode', [{ type: 'code' }])),
      p(t('#linked', [{ type: 'link', attrs: { href: 'https://a.b' } }])),
      { type: 'codeBlock', content: [t('#alsocode')] },
    );
    expect(extractInlineTags(d)).toEqual([]);
  });
  it('syncing adds new, drops removed inline tags and keeps manual ones', () => {
    const n = { doc: doc(p(t('#a #b'))), tags: ['manual'], properties: {} };
    const s1 = syncInlineTags(n);
    expect(s1.tags.sort()).toEqual(['a', 'b', 'manual']);
    const s2 = syncInlineTags({ doc: doc(p(t('#a'))), tags: s1.tags, properties: s1.properties });
    expect(s2.tags.sort()).toEqual(['a', 'manual']);
    // a tag that is both typed by hand earlier and typed inline stays after the text is removed? it was manual first
    const s3 = syncInlineTags({ doc: doc(p(t('x'))), tags: ['a', 'manual'], properties: { inlineTags: ['a'] } });
    expect(s3.tags).toEqual(['manual']);
  });
});

describe('links', () => {
  it('extracts unique link targets, including nested', () => {
    expect(extractLinks(doc(p(wl('aaaaaaaa'), t(' '), wl('bbbbbbbb')), { type: 'blockquote', content: [p(wl('aaaaaaaa'))] }))).toEqual(['aaaaaaaa', 'bbbbbbbb']);
  });
  it('tracks backlinks as notes change, ignores self links and trashed notes', () => {
    const idx = new LinkIndex();
    idx.set({ id: 'n1', doc: doc(p(wl('n2xxxx'), wl('n1'))), state: 'active' });
    idx.set({ id: 'n3', doc: doc(p(wl('n2xxxx'))), state: 'active' });
    expect(idx.backlinks('n2xxxx').sort()).toEqual(['n1', 'n3']);
    expect(idx.backlinks('n1')).toEqual([]);
    idx.set({ id: 'n1', doc: doc(p(t('none'))), state: 'active' });
    expect(idx.backlinks('n2xxxx')).toEqual(['n3']);
    idx.set({ id: 'n3', doc: doc(p(wl('n2xxxx'))), state: 'trashed' });
    expect(idx.backlinks('n2xxxx')).toEqual([]);
  });
  it('finds unlinked mentions on word boundaries only', () => {
    const mk = (id: string, text: string, state: 'active' | 'trashed' = 'active') => ({ id, text, doc: doc(p(t(text))), state });
    const notes = [mk('a', 'I love Photosynthesis today'), mk('b', 'photosynthesised'), mk('c', 'nothing'), mk('d', 'photosynthesis', 'trashed'), mk('e', 'photosynthesis here')];
    expect(findMentions('self', 'Photosynthesis', notes, ['e'])).toEqual(['a']);
    expect(mentionable('ab')).toBe(false);
    expect(mentionable('Untitled')).toBe(false);
  });
  it('turns the first mention into a link, but not inside code', () => {
    const d = doc(p(t('use cells', [{ type: 'code' }])), p(t('The Cell Wall and cell wall')));
    const out = linkMention(d, 'cell wall', 'target01', 'Cell Wall')!;
    expect(extractLinks(out)).toEqual(['target01']);
    const para = out.content![1].content!;
    expect(para.map((x) => x.type)).toEqual(['text', 'wikiLink', 'text']);
    expect(para[0].text).toBe('The ');
    expect(para[2].text).toBe(' and cell wall');
    expect(linkMention(doc(p(t('x cells', [{ type: 'code' }]))), 'cells', 'target01', 'cells')).toBeNull();
  });
});

describe('queries', () => {
  const books = [{ id: 'b1', name: 'Bio', parentId: null, hue: 0, sort: 0 }, { id: 'b2', name: 'Cells', parentId: 'b1', hue: 0, sort: 0 }] as never[];
  const mk = (o: Record<string, unknown>) => createNote(o as never);
  const day = 86_400_000;
  const now = 100 * day;
  const notes = [
    { ...mk({ title: 'one', tags: ['bio/cells'], notebookId: 'b2' }), updatedAt: now - day },
    { ...mk({ title: 'two', tags: ['bio'], notebookId: 'b1' }), pinned: true, updatedAt: now - 10 * day },
    { ...mk({ title: 'three', tags: [] }), updatedAt: now },
    { ...mk({ title: 'four' }), state: 'archived' as const, updatedAt: now },
    { ...mk({ title: 'five' }), state: 'trashed' as const, updatedAt: now },
  ];
  it('empty query returns active notes, never trashed', () => {
    expect(runQuery(notes, books, emptyQuery(), null, now).map((n) => n.title).sort()).toEqual(['one', 'three', 'two']);
    expect(runQuery(notes, books, { ...emptyQuery(), state: 'any' }, null, now)).toHaveLength(4);
  });
  it('combines tag (with nesting), notebook subtree, pinned and recency', () => {
    expect(runQuery(notes, books, { ...emptyQuery(), tags: ['bio'] }, null, now)).toHaveLength(2);
    expect(runQuery(notes, books, { ...emptyQuery(), notebookId: 'b1' }, null, now)).toHaveLength(2);
    expect(runQuery(notes, books, { ...emptyQuery(), pinned: true }, null, now).map((n) => n.title)).toEqual(['two']);
    expect(runQuery(notes, books, { ...emptyQuery(), updatedWithinDays: 5 }, null, now).map((n) => n.title).sort()).toEqual(['one', 'three']);
    expect(runQuery(notes, books, { ...emptyQuery(), state: 'archived' }, null, now).map((n) => n.title)).toEqual(['four']);
  });
  it('applies text hits from the search index', () => {
    expect(runQuery(notes, books, { ...emptyQuery(), text: 'x' }, new Set([notes[2].id]), now).map((n) => n.title)).toEqual(['three']);
  });
  it('cleans untrusted input and saved lists', () => {
    expect(cleanQuery({ text: 5, tags: ['A B', 3], state: 'weird', color: 'nope', updatedWithinDays: -4, pinned: 'yes' })).toEqual({ ...emptyQuery(), tags: ['a-b'] });
    const list = cleanSavedQueries([{ id: 'x', name: ' Hi ', query: {} }, { id: 'x', name: 'dup' }, { id: '', name: 'bad' }, null, { id: 'y', name: '' }]);
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('Hi');
    expect(isEmptyQuery(emptyQuery())).toBe(true);
    expect(describeQuery({ ...emptyQuery(), tags: ['a'], pinned: true }, books)).toBe('Notes tagged #a, pinned');
  });
});
