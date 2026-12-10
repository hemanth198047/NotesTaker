import { describe, it, expect } from 'vitest';
import { extractOutline } from '../src/domain/outline';
import { findInText, stepIndex } from '../src/domain/find';
import { sanitizeDoc, MAX_LATEX } from '../src/domain/sanitize';
import { markdownToDoc, docToMarkdown } from '../src/domain/markdown';
import { docToText } from '../src/domain/notes';
import type { PMNode } from '../src/domain/types';

const p = (t: string): PMNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const h = (level: number, t: string): PMNode => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: t }] });
const doc = (...c: PMNode[]): PMNode => ({ type: 'doc', content: c });

describe('outline', () => {
  it('lists headings in order, including nested ones', () => {
    const d = doc(h(1, 'A'), p('x'), { type: 'details', content: [{ type: 'detailsSummary' }, { type: 'detailsContent', content: [h(2, 'Inside')] }] }, h(3, ' C '));
    expect(extractOutline(d)).toEqual([{ level: 1, text: 'A', index: 0 }, { level: 2, text: 'Inside', index: 1 }, { level: 3, text: 'C', index: 2 }]);
  });
  it('is empty without headings', () => expect(extractOutline(doc(p('x')))).toEqual([]));
});

describe('find in text', () => {
  it('finds all matches, ignoring case by default', () => {
    expect(findInText('Abc abc ABC', 'abc')).toHaveLength(3);
    expect(findInText('Abc abc ABC', 'abc', true)).toEqual([{ from: 4, to: 7 }]);
  });
  it('does not overlap and ignores empty queries', () => {
    expect(findInText('aaaa', 'aa')).toHaveLength(2);
    expect(findInText('abc', '')).toEqual([]);
  });
  it('steps with wrap-around', () => {
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(-1);
  });
});

describe('sanitiser with new nodes', () => {
  it('keeps valid tables and clamps odd attributes', () => {
    const t: PMNode = { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 9999, rowspan: 'x', onclick: 'evil()' }, content: [p('a')] }] }] };
    const out = sanitizeDoc(doc(t));
    const cell = out.content![0].content![0].content![0];
    expect(cell.attrs).toEqual({ colspan: 1, rowspan: 1, colwidth: null });
  });
  it('drops empty tables and rows', () => {
    expect(JSON.stringify(sanitizeDoc(doc({ type: 'table' }, p('x'))))).not.toContain('table');
  });
  it('limits LaTeX length and removes other math attributes', () => {
    const out = sanitizeDoc(doc({ type: 'mathBlock', attrs: { latex: 'x'.repeat(MAX_LATEX + 50), onload: 'x' } }));
    expect(out.content![0].attrs).toEqual({ latex: 'x'.repeat(MAX_LATEX) });
  });
  it('repairs a collapsible section missing its parts', () => {
    const out = sanitizeDoc(doc({ type: 'details', attrs: { open: 'yes', x: 1 }, content: [] }));
    const d = out.content![0];
    expect(d.attrs).toEqual({ open: false });
    expect(d.content!.map((c) => c.type)).toEqual(['detailsSummary', 'detailsContent']);
  });
});

describe('markdown for tables, math and sections', () => {
  const table = '| Name | Mass |\n| --- | --- |\n| H | 1 |\n| He | 4 |';
  it('imports a GFM table with a header row', () => {
    const { doc: d } = markdownToDoc(table);
    const t = d.content![0];
    expect(t.type).toBe('table');
    expect(t.content).toHaveLength(3);
    expect(t.content![0].content![0].type).toBe('tableHeader');
    expect(t.content![2].content![1].content![0].content![0].text).toBe('4');
  });
  it('round-trips a table', () => {
    expect(docToMarkdown(markdownToDoc(table).doc).trim()).toBe(table);
  });
  it('imports and exports block and inline math', () => {
    const { doc: d } = markdownToDoc('Energy $E=mc^2$ is famous.\n\n$$\n\\int_0^1 x\\,dx\n$$\n');
    expect(d.content![0].content!.find((c) => c.type === 'mathInline')!.attrs!.latex).toBe('E=mc^2');
    expect(d.content![1]).toEqual({ type: 'mathBlock', attrs: { latex: '\\int_0^1 x\\,dx' } });
    const md = docToMarkdown(d);
    expect(md).toContain('$E=mc^2$');
    expect(md).toContain('$$\n\\int_0^1 x\\,dx\n$$');
  });
  it('does not mistake prices for math', () => {
    const { doc: d } = markdownToDoc('It costs $5 and then $10 more.');
    expect(JSON.stringify(d)).not.toContain('mathInline');
  });
  it('escapes dollar signs on export so they survive a round trip', () => {
    const d = doc(p('Costs $5 and $10'));
    const back = markdownToDoc(docToMarkdown(d)).doc;
    expect(docToText(back)).toBe('Costs $5 and $10');
  });
  it('exports collapsible sections as HTML details', () => {
    const d = doc({ type: 'details', attrs: { open: true }, content: [{ type: 'detailsSummary', content: [{ type: 'text', text: 'Hint' }] }, { type: 'detailsContent', content: [p('Secret')] }] });
    const md = docToMarkdown(d);
    expect(md).toContain('<details open>');
    expect(md).toContain('<summary>Hint</summary>');
    expect(md).toContain('Secret');
  });
  it('indexes math and collapsible text for search', () => {
    const d = doc({ type: 'details', content: [{ type: 'detailsSummary', content: [{ type: 'text', text: 'Hint' }] }, { type: 'detailsContent', content: [p('Secret')] }] }, { type: 'mathBlock', attrs: { latex: 'x^2' } });
    expect(docToText(d)).toBe('Hint\nSecret\nx^2');
  });
});
