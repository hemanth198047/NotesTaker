import { describe, it, expect } from 'vitest';
import { mergeBlocks } from '../src/sync/blockMerge';

const p = (t: string, marks?: unknown[]) => ({ type: 'paragraph', attrs: { bid: 'a0000' }, content: [marks ? { type: 'text', text: t, marks } : { type: 'text', text: t }] });
const doc = (...c: unknown[]) => ({ type: 'doc', content: c }) as never;
const out = (d: unknown) => ((d as { content: { content: { text: string }[] }[] }).content[0].content.map((x) => x.text).join(''));

describe('same-paragraph merge (H02)', () => {
  const base = doc(p('The quick brown fox jumps over the lazy dog'));
  it('keeps edits at two different places in one paragraph', () => {
    const m = mergeBlocks(base, doc(p('The very quick brown fox jumps over the lazy dog')), doc(p('The quick brown fox jumps over the lazy cat')));
    expect(out(m)).toBe('The very quick brown fox jumps over the lazy cat');
  });
  it('keeps a deletion and an insertion', () => {
    const m = mergeBlocks(base, doc(p('The brown fox jumps over the lazy dog')), doc(p('The quick brown fox jumps over the lazy dog!')));
    expect(out(m)).toBe('The brown fox jumps over the lazy dog!');
  });
  it('gives up when the edits touch or overlap', () => {
    expect(mergeBlocks(base, doc(p('The slow brown fox jumps over the lazy dog')), doc(p('The fast brown fox jumps over the lazy dog')))).toBeNull();
    expect(mergeBlocks(base, doc(p('The quickX brown fox jumps over the lazy dog')), doc(p('The quickY brown fox jumps over the lazy dog')))).toBeNull();
  });
  it('gives up when a block holds something other than plain text', () => {
    const withImg = { type: 'paragraph', attrs: { bid: 'a0000' }, content: [{ type: 'text', text: 'one two' }, { type: 'image', attrs: { src: 'x' } }] };
    expect(mergeBlocks(doc(withImg), doc({ ...withImg, content: [{ type: 'text', text: 'ONE two' }, withImg.content[1]] }), doc({ ...withImg, content: [{ type: 'text', text: 'one TWO' }, withImg.content[1]] }))).toBeNull();
  });
  it('keeps text styling', () => {
    const b = doc(p('hello world'));
    const m = mergeBlocks(b, doc(p('hello world, again')), doc({ type: 'paragraph', attrs: { bid: 'a0000' }, content: [{ type: 'text', text: 'hello', marks: [{ type: 'bold' }] }, { type: 'text', text: ' world' }] }));
    const c = (m as unknown as { content: { content: { text: string; marks?: unknown[] }[] }[] }).content[0].content;
    expect(c[0]).toEqual({ type: 'text', text: 'hello', marks: [{ type: 'bold' }] });
    expect(out(m)).toBe('hello world, again');
  });
});
