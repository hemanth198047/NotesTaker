import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import { Node as PMNode } from '@tiptap/pm/model';
import { ensureBlockIds, findBlock, listBlocks } from '../src/domain/blockIds';
import { buildExtensions } from '../src/editor/extensions';

const p = (text: string, bid?: string) => ({ type: 'paragraph', ...(bid ? { attrs: { bid } } : {}), content: [{ type: 'text', text }] });
let n = 0; const gen = () => `gen${String(++n).padStart(6, '0')}`;

describe('block ids (JSON)', () => {
  it('gives every block an id and leaves existing ones alone', () => {
    const d = ensureBlockIds({ type: 'doc', content: [p('a'), p('b', 'keep_me_1')] }, gen);
    expect(d.content![0].attrs!.bid).toMatch(/^gen/); expect(d.content![1].attrs!.bid).toBe('keep_me_1');
  });
  it('returns the same object when nothing needs an id', () => {
    const d = { type: 'doc', content: [p('a', 'abcdef1')] };
    expect(ensureBlockIds(d)).toBe(d);
  });
  it('re-ids the later holder of a repeated id (copy, paste, split)', () => {
    const d = ensureBlockIds({ type: 'doc', content: [p('a', 'same_id_1'), p('a copy', 'same_id_1')] }, gen);
    expect(d.content![0].attrs!.bid).toBe('same_id_1'); expect(d.content![1].attrs!.bid).not.toBe('same_id_1');
  });
  it('reaches list items and nested paragraphs, and ignores invalid ids', () => {
    const d = ensureBlockIds({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', attrs: { bid: '!!' }, content: [p('x')] }] }] }, gen);
    const li = d.content![0].content![0];
    expect(li.attrs!.bid).toMatch(/^gen/); expect(li.content![0].attrs!.bid).toMatch(/^gen/);
  });
  it('finds a block and lists previews', () => {
    const d = ensureBlockIds({ type: 'doc', content: [p('first'), p('second')] }, gen);
    const id = d.content![1].attrs!.bid as string;
    expect(findBlock(d, id)!.content![0].text).toBe('second');
    expect(findBlock(d, 'nope1234')).toBeNull();
    expect(listBlocks(d).map((b) => b.text)).toEqual(['first', 'second']);
  });
});

describe('block ids (editor schema)', () => {
  const schema = getSchema(buildExtensions());
  it('the schema carries a bid attribute on paragraphs, headings and list items', () => {
    for (const t of ['paragraph', 'heading', 'listItem', 'taskItem', 'blockquote', 'codeBlock']) expect(schema.nodes[t].spec.attrs ? 'bid' in (schema.nodes[t].spec.attrs as object) : false).toBe(true);
  });
  it('round-trips a bid through JSON', () => {
    const doc = PMNode.fromJSON(schema, { type: 'doc', content: [p('hi', 'roundtrip1')] });
    expect(doc.toJSON().content[0].attrs.bid).toBe('roundtrip1');
    expect(EditorState.create({ doc }).doc.child(0).attrs.bid).toBe('roundtrip1');
  });
});

import { cleanDefs, cleanValue, cleanFields, withField, parseFilterText, matchFilter, runTable, compareValues, type PropDef } from '../src/domain/props';
import type { Note } from '../src/domain/types';

const D = (o: Partial<PropDef> & { id: string; name: string }): PropDef => ({ type: 'text', options: [], updatedAt: 0, ...o });
const status = D({ id: 'pstatus', name: 'Status', type: 'select', options: ['To do', 'Doing', 'Done'] });
const due = D({ id: 'pdue', name: 'Due', type: 'date' });
const pts = D({ id: 'ppts', name: 'Points', type: 'number' });
const tags = D({ id: 'ptags', name: 'Topics', type: 'multi', options: ['bio', 'chem'] });
const defs = [status, due, pts, tags];
const note = (id: string, title: string, fields: Record<string, unknown>, extra: Partial<Note> = {}): Note => ({ id, title, text: '', properties: Object.keys(fields).length ? { fields } : {}, updatedAt: 1, createdAt: 1, ...extra } as unknown as Note);

describe('typed properties', () => {
  it('definitions drop bad ids, duplicate names, unknown types and extra options', () => {
    const out = cleanDefs([{ id: 'ok1', name: 'A', type: 'select', options: ['x', 'x', ' y '] }, { id: 'ok1', name: 'B' }, { id: '!', name: 'C' }, { id: 'ok2', name: 'a' }, { id: 'ok3', name: 'D', type: 'weird' }, { id: 'ok4', name: 'E', type: 'text', options: ['z'] }]);
    expect(out.map((d) => d.id)).toEqual(['ok1', 'ok3', 'ok4']);
    expect(out[0].options).toEqual(['x', 'y']); expect(out[1].type).toBe('text'); expect(out[2].options).toEqual([]);
  });
  it('values are checked against their type', () => {
    expect(cleanValue(pts, '4.5')).toBe(4.5); expect(cleanValue(pts, 'abc')).toBeUndefined(); expect(cleanValue(pts, '')).toBeUndefined();
    expect(cleanValue(due, '2026-12-31')).toBe('2026-12-31'); expect(cleanValue(due, '31/12/2026')).toBeUndefined(); expect(cleanValue(due, '2026-13-40')).toBeUndefined();
    expect(cleanValue(status, 'Done')).toBe('Done'); expect(cleanValue(status, 'Nope')).toBeUndefined();
    expect(cleanValue(tags, ['bio', 'bio', 'x'])).toEqual(['bio']); expect(cleanValue(tags, [])).toBeUndefined();
    expect(cleanValue(D({ id: 'purl', name: 'Link', type: 'url' }), 'javascript:alert(1)')).toBeUndefined();
    expect(cleanValue(D({ id: 'purl', name: 'Link', type: 'url' }), 'https://example.com/a')).toBe('https://example.com/a');
    expect(cleanValue(D({ id: 'pck', name: 'Ok', type: 'checkbox' }), true)).toBe(true);
  });
  it('a note keeps only values of known properties, and clearing the last value removes the key', () => {
    expect(cleanFields(defs, { pstatus: 'Doing', gone: 'x', pdue: 'bad' })).toEqual({ pstatus: 'Doing' });
    const n = note('n1', 'A', { pstatus: 'Doing' }, { properties: { fields: { pstatus: 'Doing' }, outliner: true } } as Partial<Note>);
    const cleared = withField(n, status, undefined);
    expect(cleared.fields).toBeUndefined(); expect(cleared.outliner).toBe(true); // system keys are untouched
  });
  it('filters: equals, not equals, number comparison, contains, has a value, quotes', () => {
    const { filters, words } = parseFilterText('Status="To do" Points>3 Topics~bi Due exam', defs);
    expect(filters.map((f) => f.def.name + f.op)).toEqual(['Status=', 'Points>', 'Topics~', 'Due']); expect(words).toEqual(['exam']);
    const [s, p] = filters; expect(matchFilter(s, 'To do')).toBe(true); expect(matchFilter(s, 'Done')).toBe(false); expect(matchFilter(p, 5)).toBe(true); expect(matchFilter(p, 2)).toBe(false);
    expect(matchFilter({ def: status, op: '!=', value: 'Done' }, undefined)).toBe(true);
    expect(parseFilterText('nosuch=1', defs).words).toEqual(['nosuch=1']); // an unknown name stays a word
  });
  it('table: filters, then sorts with empty values last in either direction', () => {
    const list = [note('a', 'Alpha', { pstatus: 'Done', ppts: 5 }), note('b', 'Beta', { pstatus: 'To do' }), note('c', 'Gamma', { pstatus: 'Done', ppts: 2 })];
    expect(runTable(list, defs, { filter: 'Status=Done', sortBy: 'ppts', sortDir: 'asc' }).map((n) => n.id)).toEqual(['c', 'a']);
    expect(runTable(list, defs, { filter: '', sortBy: 'ppts', sortDir: 'desc' }).map((n) => n.id)).toEqual(['a', 'c', 'b']);
    expect(runTable(list, defs, { filter: '', sortBy: 'ppts', sortDir: 'asc' }).map((n) => n.id)).toEqual(['c', 'a', 'b']);
    expect(runTable(list, defs, { filter: '', sortBy: 'title', sortDir: 'desc' }).map((n) => n.title)).toEqual(['Gamma', 'Beta', 'Alpha']);
    expect(compareValues(pts, 2, 10)).toBeLessThan(0);
  });
});

import { resolveEmbed, runEmbedQuery, cleanEmbedAttrs } from '../src/domain/embeds';
import { sanitizeDoc } from '../src/domain/sanitize';
import { blocksToHtml } from '../src/domain/html';
import { docToMarkdown } from '../src/domain/markdown';

const mk = (id: string, title: string, content: unknown[], extra: Record<string, unknown> = {}): Note => ({ id, title, text: '', doc: { type: 'doc', content }, notebookId: null, tags: [], state: 'active', properties: {}, updatedAt: 1, createdAt: 1, ...extra }) as unknown as Note;
const para = (t: string, bid: string) => ({ type: 'paragraph', attrs: { bid }, content: [{ type: 'text', text: t }] });

describe('embedded blocks', () => {
  const src = mk('note_src_01', 'Source', [para('Mitochondria make ATP', 'blk_mito_01'), para('<b>unsafe</b> & text', 'blk_html_01')]);
  const notes = { note_src_01: src } as Record<string, Note>;
  const at = (noteId: string, blockId: string) => ({ noteId, blockId, title: 'Source', text: 'old text' });
  it('shows the block, escaping its text', () => {
    const r = resolveEmbed(notes, at('note_src_01', 'blk_html_01'));
    expect(r.state).toBe('ok'); expect((r as { html: string }).html).toContain('&lt;b&gt;unsafe&lt;/b&gt; &amp; text'); expect((r as { html: string }).html).not.toContain('<b>');
  });
  it('says why when the note or block is missing, and keeps the last text', () => {
    expect(resolveEmbed(notes, at('note_gone_1', 'blk_mito_01'))).toMatchObject({ state: 'note-missing', text: 'old text' });
    expect(resolveEmbed(notes, at('note_src_01', 'blk_nope_01'))).toMatchObject({ state: 'block-missing', text: 'old text' });
    expect(resolveEmbed({ note_src_01: { ...src, state: 'trashed' } as Note }, at('note_src_01', 'blk_mito_01')).state).toBe('note-trashed');
  });
  it('a block that contains the embed itself is not repeated (self reference)', () => {
    const loop = mk('note_loop_1', 'Loop', [{ type: 'bulletList', content: [{ type: 'listItem', attrs: { bid: 'blk_item_01' }, content: [para('x', 'blk_in_0001'), { type: 'blockEmbed', attrs: { noteId: 'note_loop_1', blockId: 'blk_item_01', title: '', text: '' } }] }] }]);
    expect(resolveEmbed({ note_loop_1: loop } as Record<string, Note>, { noteId: 'note_loop_1', blockId: 'blk_item_01', title: '', text: '' }, 'note_loop_1').state).toBe('self');
  });
  it('A embedding B embedding A cannot recurse: nested embeds are shown as plain text, not expanded', () => {
    const a = mk('note_aaaaa_1', 'A', [{ type: 'blockquote', attrs: { bid: 'blk_a_00001' }, content: [{ type: 'blockEmbed', attrs: { noteId: 'note_bbbbb_1', blockId: 'blk_b_00001', title: 'B', text: 'b' } }] }]);
    const b = mk('note_bbbbb_1', 'B', [{ type: 'blockquote', attrs: { bid: 'blk_b_00001' }, content: [{ type: 'blockEmbed', attrs: { noteId: 'note_aaaaa_1', blockId: 'blk_a_00001', title: 'A', text: 'a' } }] }]);
    const r = resolveEmbed({ note_aaaaa_1: a, note_bbbbb_1: b } as Record<string, Note>, { noteId: 'note_bbbbb_1', blockId: 'blk_b_00001', title: 'B', text: '' }, 'note_aaaaa_1');
    expect(r.state).toBe('ok'); expect((r as { html: string }).html).toContain('(embedded block)');
  });
  it('attributes are validated', () => {
    expect(cleanEmbedAttrs({ noteId: 'note_src_01', blockId: 'blk_mito_01' })).toMatchObject({ title: '', text: '' });
    expect(cleanEmbedAttrs({ noteId: '<x>', blockId: 'blk_mito_01' })).toBeNull(); expect(cleanEmbedAttrs({ noteId: 'note_src_01', blockId: 'x' })).toBeNull();
  });
  it('sanitize keeps good ids and embeds, drops bad ones', () => {
    const d = sanitizeDoc({ type: 'doc', content: [para('a', 'good_id_01'), { type: 'paragraph', attrs: { bid: '<script>' }, content: [{ type: 'text', text: 'b' }] }, { type: 'blockEmbed', attrs: { noteId: 'bad id', blockId: 'x' } }, { type: 'blockEmbed', attrs: { noteId: 'note_src_01', blockId: 'blk_mito_01', title: 'S', text: 't' } }, { type: 'bulletList', content: [{ type: 'listItem', attrs: { bid: 'item_id_01', collapsed: true }, content: [para('c', 'inner_id_1')] }] }, { type: 'queryBlock', attrs: { q: '  Status=Done ' } }] });
    const c = d.content!;
    expect(c[0].attrs).toEqual({ bid: 'good_id_01' }); expect(c[1].attrs).toBeUndefined();
    expect(c.filter((x) => x.type === 'blockEmbed')).toHaveLength(1);
    const li = c.find((x) => x.type === 'bulletList')!.content![0]; expect(li.attrs).toEqual({ collapsed: true, bid: 'item_id_01' });
    expect(c.find((x) => x.type === 'queryBlock')!.attrs).toEqual({ q: 'Status=Done' });
  });
  it('html and markdown exports keep a readable copy of an embed and a query', () => {
    const doc = { type: 'doc', content: [{ type: 'blockEmbed', attrs: { noteId: 'note_src_01', blockId: 'blk_mito_01', title: 'Source', text: 'Mitochondria make ATP' } }, { type: 'queryBlock', attrs: { q: 'Status=Done' } }] };
    const html = blocksToHtml(doc.content as never); expect(html).toContain('Mitochondria make ATP'); expect(html).toContain('Embedded from Source'); expect(html).toContain('Status=Done');
    const md = docToMarkdown(doc as never); expect(md).toContain('> Mitochondria make ATP'); expect(md).toContain('Embedded from Source'); expect(md).toContain('Query: Status=Done');
  });
});

describe('embedded queries', () => {
  const books = [{ id: 'bk_bio_0001', name: 'Biology', parentId: null, state: 'active' }, { id: 'bk_cell_001', name: 'Cells', parentId: 'bk_bio_0001', state: 'active' }] as never[];
  const n1 = mk('note_n1_0001', 'Photosynthesis', [], { text: 'light reaction', tags: ['biology/plants'], notebookId: 'bk_cell_001', properties: { fields: { pstatus: 'Doing' } }, updatedAt: 5 });
  const n2 = mk('note_n2_0001', 'Cell walls', [], { text: 'cellulose', tags: ['chem'], notebookId: 'bk_bio_0001', properties: { fields: { pstatus: 'Done' } }, updatedAt: 9 });
  const n3 = mk('note_n3_0001', 'Trashed', [], { state: 'trashed' });
  const all = [n1, n2, n3];
  const q = (s: string, host?: string) => runEmbedQuery(all, books, defs, s, host).map((n) => n.id);
  it('matches words, properties, tags and notebooks (with sub-notebooks)', () => {
    expect(q('Status=Done')).toEqual(['note_n2_0001']); expect(q('tag:biology')).toEqual(['note_n1_0001']); expect(q('notebook:Biology')).toEqual(['note_n2_0001', 'note_n1_0001']);
    expect(q('cellulose Status')).toEqual(['note_n2_0001']); expect(q('notebook:"Cells" Status=Doing')).toEqual(['note_n1_0001']);
  });
  it('never lists trashed notes or the note holding the query, newest first', () => {
    expect(q('')).toEqual(['note_n2_0001', 'note_n1_0001']); expect(q('', 'note_n2_0001')).toEqual(['note_n1_0001']);
  });
  it('an unknown property name is treated as a word, not an error', () => { expect(q('Nosuch=1')).toEqual([]); });
});

import { frontMatter, splitFrontMatter, noteToMarkdown } from '../src/domain/markdown';
describe('properties as front matter', () => {
  it('round-trips text, numbers, checkboxes and lists, including awkward text', () => {
    const fm = frontMatter([['Status', 'Doing'], ['Points', 5], ['Done', true], ['Topics', ['bio', 'a, b']], ['Note', 'has: colon # and "quotes"']]);
    const { pairs, rest } = splitFrontMatter(`${fm}\n\n# Title\n\nBody`);
    expect(pairs).toEqual([['Status', 'Doing'], ['Points', '5'], ['Done', 'true'], ['Topics', ['bio', 'a, b']], ['Note', 'has: colon # and "quotes"']]);
    expect(rest.trim().startsWith('# Title')).toBe(true);
  });
  it('a divider at the top of a note is not front matter', () => {
    const md = '---\n\nSome text\n\n---\n';
    expect(splitFrontMatter(md)).toEqual({ pairs: [], rest: md });
    expect(splitFrontMatter('---\nnot a pair\n---\nx').pairs).toEqual([]);
  });
  it('export puts the properties first, and none when there are none', () => {
    const n = { title: 'T', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] } };
    expect(noteToMarkdown(n as never, [['Status', 'Done']]).startsWith('---\nStatus: "Done"\n---')).toBe(true);
    expect(noteToMarkdown(n as never).trim()).toBe('# T\n\nb');
  });
});
