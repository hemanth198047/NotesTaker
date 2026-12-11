import { describe, expect, it } from 'vitest';
import { sanitizeDoc } from '../src/domain/sanitize';
import { docToMarkdown, markdownToDoc } from '../src/domain/markdown';
import { lowlight, isKnownLanguage } from '../src/editor/code';

const code = (language: unknown, text = 'x = 1') => ({ type: 'doc', content: [{ type: 'codeBlock', attrs: { language, bid: 'abcdefgh' }, content: [{ type: 'text', text }] }] });

describe('code blocks (B05)', () => {
  it('keeps a plain language name and drops anything odd', () => {
    expect(sanitizeDoc(code('python') as never).content?.[0].attrs?.language).toBe('python');
    expect(sanitizeDoc(code('Python') as never).content?.[0].attrs?.language).toBe('python');
    expect(sanitizeDoc(code('"><script>alert(1)</script>') as never).content?.[0].attrs?.language).toBeUndefined();
    expect(sanitizeDoc(code(42) as never).content?.[0].attrs?.language).toBeUndefined();
  });
  it('highlights known languages and knows aliases', () => {
    const tree = lowlight.highlight('python', 'def f(x):\n  return "a"');
    expect(JSON.stringify(tree)).toContain('hljs-keyword');
    expect(isKnownLanguage('js')).toBe(true);
    expect(isKnownLanguage('klingon')).toBe(false);
  });
  it('round-trips the language through Markdown', () => {
    const md = docToMarkdown(sanitizeDoc(code('sql', 'select 1') as never));
    expect(md).toContain('```sql\nselect 1\n```');
    const back = markdownToDoc(md).doc.content?.[0];
    expect(back?.type).toBe('codeBlock');
    expect(back?.attrs?.language).toBe('sql');
  });
});

import { sharedNote } from '../src/domain/share';
describe('share target (A09)', () => {
  it('turns shared title, text and link into a note', () => {
    const s = sharedNote(new URLSearchParams({ title: 'Paper', text: 'line one\nline two\n\nsecond para', url: 'https://example.com/a' }))!;
    expect(s.title).toBe('Paper');
    expect(s.doc.content).toHaveLength(3);
    expect(JSON.stringify(s.doc)).toContain('"href":"https://example.com/a"');
  });
  it('does not make a link from an unsafe address and ignores empty shares', () => {
    const s = sharedNote(new URLSearchParams({ url: 'javascript:alert(1)' }))!;
    expect(JSON.stringify(s.doc)).not.toContain('href');
    expect(sharedNote(new URLSearchParams({ title: '  ' }))).toBeNull();
  });
  it('caps huge shares', () => {
    const s = sharedNote(new URLSearchParams({ text: 'x'.repeat(100000) }))!;
    expect(JSON.stringify(s.doc).length).toBeLessThan(21000);
  });
});

import { markdownLoss } from '../src/domain/markdown';
describe('markdown source mode (B02)', () => {
  it('reports what Markdown cannot hold', () => {
    const plain = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] };
    expect(markdownLoss(plain as never)).toEqual([]);
    const withFile = { type: 'doc', content: [{ type: 'attachment', attrs: { fileId: 'abcdefghij', name: 'a.pdf', size: 1 } }] };
    expect(markdownLoss(withFile as never)).toContain('attachments');
  });
});

import { applyFilter, NO_FILTER } from '../src/domain/listFilter';
describe('list filters (D02)', () => {
  const mk = (id: string, over: object, content: object[] = []) => ({ id, color: null, updatedAt: Date.now(), lock: undefined, doc: { type: 'doc', content }, ...over }) as never;
  const list = [
    mk('a', { color: 'red' }, [{ type: 'taskList', content: [] }]),
    mk('b', { updatedAt: Date.now() - 40 * 864e5 }, [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'https://a.b' } }] }] }]),
    mk('c', {}, [{ type: 'codeBlock' }]),
  ];
  const ids = (f: object) => applyFilter(list, { ...NO_FILTER, ...f }).map((n: { id: string }) => n.id);
  it('filters by colour, age and content', () => {
    expect(ids({})).toEqual(['a', 'b', 'c']);
    expect(ids({ color: 'red' })).toEqual(['a']);
    expect(ids({ age: 'month' })).toEqual(['a', 'c']);
    expect(ids({ kind: 'tasks' })).toEqual(['a']);
    expect(ids({ kind: 'links' })).toEqual(['b']);
    expect(ids({ kind: 'code' })).toEqual(['c']);
    expect(ids({ kind: 'links', age: 'week' })).toEqual([]);
  });
});

import { carryBlockIds, findBlock } from '../src/domain/blockIds';
import { getSchema } from '@tiptap/core';
import { buildExtensions } from '../src/editor/extensions';
describe('source mode keeps block ids', () => {
  const para = (text: string, bid?: string) => ({ type: 'paragraph', ...(bid ? { attrs: { bid } } : {}), content: [{ type: 'text', text }] });
  it('a block embed in another note still resolves after editing a different paragraph', () => {
    const old = { type: 'doc', content: [para('keep me', 'blockAAA1'), para('edit me', 'blockBBB2'), para('keep me too', 'blockCCC3')] };
    const edited = sanitizeDoc(markdownToDoc('keep me\n\nedited!\n\nkeep me too').doc);
    const next = carryBlockIds(old, edited as never);
    expect(findBlock(next as never, 'blockAAA1')).not.toBeNull();
    expect(findBlock(next as never, 'blockCCC3')).not.toBeNull();
    expect(findBlock(next as never, 'blockBBB2')).toBeNull();
  });
  it('uses each old id once when text repeats', () => {
    const old = { type: 'doc', content: [para('same', 'idOne111'), para('same', 'idTwo222')] };
    const next = carryBlockIds(old, { type: 'doc', content: [para('same'), para('same'), para('same')] } as never) as never as { content: { attrs?: { bid?: string } }[] };
    expect(next.content.map((c) => c.attrs?.bid)).toEqual(['idOne111', 'idTwo222', undefined]);
  });
});

describe('Markdown loss warning covers every node Markdown cannot hold', () => {
  it('names each non-Markdown node of the editor schema', () => {
    const md = new Set(['doc', 'text', 'paragraph', 'heading', 'blockquote', 'codeBlock', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'horizontalRule', 'hardBreak', 'table', 'tableRow', 'tableHeader', 'tableCell']);
    const nodes = Object.keys(getSchema(buildExtensions()).nodes).filter((n) => !md.has(n));
    // every remaining node must either be covered by the warning or be listed here as plain structure inside a covered node
    const structural = new Set(['detailsSummary', 'detailsContent']);
    const names = markdownLossKinds();
    const missing = nodes.filter((n) => !structural.has(n) && !names.includes(n));
    expect(missing).toEqual([]);
  });
});
import { LOSSY_NODE_TYPES } from '../src/domain/markdown';
function markdownLossKinds() { return LOSSY_NODE_TYPES; }
