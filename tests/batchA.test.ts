import { describe, expect, it } from 'vitest';
import { renameTagIn, removeTagIn } from '../src/domain/tags';
import { formatCitation, parseBibtex } from '../src/domain/citation';
import { cleanDefs, cleanValue, rollupValue, type PropDef } from '../src/domain/props';
import { isEmbedUrl, toEmbed } from '../src/domain/webEmbed';
import { sanitizeDoc } from '../src/domain/sanitize';
import type { Note } from '../src/domain/types';

const dyn = (p: string) => import(/* @vite-ignore */ p);
const c = { authors: [{ given: 'Ada', family: 'Lovelace' }, { given: 'Charles', family: 'Babbage' }], year: 1843, title: 'Notes on the engine.', journal: 'Taylor', url: 'https://doi.org/10.1/x' };

describe('tags (C03)', () => {
  it('renames a tag and everything under it, and merges into an existing one', () => {
    expect(renameTagIn(['chem', 'chem/organic', 'bio'], 'chem', 'science/chem')).toEqual(['science/chem', 'science/chem/organic', 'bio']);
    expect(renameTagIn(['a', 'b'], 'a', 'b')).toEqual(['b']);
    expect(renameTagIn(['chemistry'], 'chem', 'x')).toEqual(['chemistry']); // not a prefix of a different word
    expect(renameTagIn(['a'], 'a', '  ')).toEqual(['a']);
  });
  it('removes a tag with its children only', () => { expect(removeTagIn(['a', 'a/b', 'ab'], 'a')).toEqual(['ab']); });
});

describe('citation styles and BibTeX (G14)', () => {
  it('writes four styles without inventing anything', () => {
    expect(formatCitation(c, 'apa')).toContain('Lovelace, A., & Babbage, C.');
    expect(formatCitation(c, 'apa')).toContain('(1843)');
    expect(formatCitation(c, 'mla')).toMatch(/^Lovelace, Ada, and Charles Babbage\./);
    expect(formatCitation(c, 'ieee')).toMatch(/^A\. Lovelace, C\. Babbage, "Notes on the engine,"/);
    expect(formatCitation(c, 'harvard')).toContain('Lovelace, A. and Babbage, C. (1843)');
    expect(formatCitation({ ...c, authors: [], year: null, journal: '', url: '' }, 'apa')).toBe('(n.d.). Notes on the engine.');
  });
  it('reads BibTeX entries, braces and quotes, and skips what it cannot read', () => {
    const bib = `@comment{ignored}\n@article{lov43,\n  author = {Lovelace, Ada and Charles Babbage},\n  title = {Notes on the {Analytical} Engine},\n  journal = "Taylor's Magazine",\n  year = 1843,\n  doi = {10.1/x}\n}\n@misc{empty, note = {no title or author}}`;
    const r = parseBibtex(bib);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ key: 'lov43', kind: 'article', year: '1843', title: 'Notes on the Analytical Engine', journal: "Taylor's Magazine", url: 'https://doi.org/10.1/x' });
    expect(r[0].authors).toEqual([{ family: 'Lovelace', given: 'Ada' }, { family: 'Babbage', given: 'Charles' }]);
  });
});

describe('relations and rollups (C11)', () => {
  const defs: PropDef[] = [
    { id: 'rel', name: 'Tasks', type: 'relation', options: [], updatedAt: 0 },
    { id: 'pts', name: 'Points', type: 'number', options: [], updatedAt: 0 },
    { id: 'sum', name: 'Total', type: 'rollup', options: ['rel', 'pts', 'sum'], updatedAt: 0 },
  ];
  const note = (id: string, fields: Record<string, unknown>, state = 'active') => ({ id, state, properties: { fields } }) as unknown as Note;
  const notes = { p: note('p', { rel: ['aaa', 'bbb', 'ccc', 'gone'] }), aaa: note('aaa', { pts: 3 }), bbb: note('bbb', { pts: 4.5 }), ccc: note('ccc', { pts: 100 }, 'trashed') };
  it('keeps definitions that make sense and drops rollups without a function', () => {
    expect(cleanDefs(defs)).toHaveLength(3);
    expect(cleanDefs([{ ...defs[2], options: ['rel', 'pts', 'median'] }])).toHaveLength(0);
    expect(cleanDefs([{ ...defs[2], options: ['rel'] }])).toHaveLength(0);
  });
  it('stores relations as note ids only and never stores a rollup', () => {
    expect(cleanValue(defs[0], ['aaa', 'x', 5, 'aaa'])).toEqual(['aaa']);
    expect(cleanValue(defs[2], 7)).toBeUndefined();
  });
  it('calculates over related notes, skipping missing and trashed ones', () => {
    expect(rollupValue(defs[2], notes.p, notes, defs)).toBe(7.5);
    expect(rollupValue({ ...defs[2], options: ['rel', 'pts', 'count'] }, notes.p, notes, defs)).toBe(2);
    expect(rollupValue({ ...defs[2], options: ['rel', 'pts', 'avg'] }, notes.p, notes, defs)).toBe(3.75);
    expect(rollupValue({ ...defs[2], options: ['rel', 'pts', 'max'] }, notes.p, notes, defs)).toBe(4.5);
    expect(rollupValue(defs[2], notes.aaa, notes, defs)).toBeUndefined();
    expect(rollupValue({ ...defs[2], options: ['rel', 'pts', 'count'] }, notes.aaa, notes, defs)).toBe(0);
  });
});

describe('web embeds (B07)', () => {
  it('accepts only a few sites and turns them into their embed address', () => {
    expect(toEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.url).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(toEmbed('https://youtu.be/dQw4w9WgXcQ')?.provider).toBe('YouTube');
    expect(toEmbed('https://vimeo.com/123456789')?.url).toBe('https://player.vimeo.com/video/123456789');
    expect(toEmbed('https://www.loom.com/share/' + 'a'.repeat(32))?.provider).toBe('Loom');
    expect(toEmbed('https://www.google.com/maps/embed?pb=!1m18')?.provider).toBe('Google Maps');
    for (const bad of ['http://youtu.be/dQw4w9WgXcQ', 'https://evil.example/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short', 'javascript:alert(1)', 'https://www.google.com/search?q=x', 'not a url']) expect(toEmbed(bad)).toBeNull();
  });
  it('re-checks the address read from a saved or synced note', () => {
    expect(isEmbedUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toBe(true);
    expect(isEmbedUrl('https://player.vimeo.com/video/123456789')).toBe(true);
    expect(isEmbedUrl('https://www.youtube-nocookie.com.evil.example/embed/dQw4w9WgXcQ')).toBe(false);
    expect(isEmbedUrl('https://www.google.com/maps/embed?x" onload="y')).toBe(false);
  });
  it('keeps a valid embed and a block link through sanitising, and drops a bad embed', () => {
    const good = sanitizeDoc({ type: 'doc', content: [{ type: 'webEmbed', attrs: { url: 'https://player.vimeo.com/video/123456789', provider: 'Vimeo', link: 'https://vimeo.com/123456789' } }, { type: 'paragraph', content: [{ type: 'wikiLink', attrs: { noteId: 'abcdef12', title: 'T', blockId: 'blk12345' } }, { type: 'wikiLink', attrs: { noteId: 'abcdef12', title: 'T', blockId: '<x>' } }] }] });
    expect(good.content?.[0]).toMatchObject({ type: 'webEmbed', attrs: { url: 'https://player.vimeo.com/video/123456789' } });
    expect(good.content?.[1].content?.[0].attrs?.blockId).toBe('blk12345');
    expect(good.content?.[1].content?.[1].attrs?.blockId).toBeUndefined();
    const bad = sanitizeDoc({ type: 'doc', content: [{ type: 'webEmbed', attrs: { url: 'https://evil.example/x' } }, { type: 'paragraph' }] });
    expect(bad.content?.map((n) => n.type)).toEqual(['paragraph']);
  });
});

describe('AI property suggestions (M05)', () => {
  it('asks for values only for the listed properties and clips the names', async () => {
    const ai = await dyn('../server/ai.mjs');
    const p = ai.buildPrompt({ task: 'tags', text: 'Mitosis lecture', vocab: ['bio'], fields: [{ name: 'Status', type: 'select', options: ['To do', 'Done'] }, { name: 'Link', type: 'relation', options: [] }, { name: 'x'.repeat(200), type: 'text' }] });
    expect(p.system).toContain('"Status"'); expect(p.system).toContain('To do'); expect(p.system).not.toContain('relation'); expect(p.system).not.toContain('x'.repeat(61));
    expect(ai.buildPrompt({ task: 'tags', text: 'Hi', vocab: [] }).system).not.toContain('props');
  });
});
