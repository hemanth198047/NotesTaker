import { describe, it, expect } from 'vitest';
import { schedule, retrievability, previewLabels, formatInterval, convertState, cleanCardStates, DAY, AGAIN_DELAY, W } from '../src/domain/srs';
import { extractCards, nextClozeNumber } from '../src/domain/cards';
import type { PMNode } from '../src/domain/types';

const p = (t: string): PMNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const doc = (...c: PMNode[]): PMNode => ({ type: 'doc', content: c });
const T0 = 1_700_000_000_000;

describe('FSRS', () => {
  it('first review seeds stability from the weights and schedules in days', () => {
    const s = schedule('fsrs', null, 3, T0, 'c');
    expect(s.stability).toBeCloseTo(W[2], 4);
    expect(s.interval).toBe(4);
    expect(s.due).toBe(T0 + 4 * DAY);
    expect(schedule('fsrs', null, 1, T0, 'c').due).toBe(T0 + AGAIN_DELAY);
    expect(schedule('fsrs', null, 4, T0, 'c').interval).toBeGreaterThan(s.interval);
  });
  it('recall is 90% when a card is reviewed exactly one stability later', () => {
    expect(retrievability(5, 5)).toBeCloseTo(0.9, 2);
    expect(retrievability(0, 5)).toBe(1);
  });
  it('a later grade never gives a shorter interval, and good growth is real', () => {
    const first = schedule('fsrs', null, 3, T0, 'c');
    const now = first.due;
    const iv = ([1, 2, 3, 4] as const).map((g) => schedule('fsrs', first, g, now, 'c').interval);
    expect(iv[0]).toBe(0);
    expect(iv[1]).toBeLessThanOrEqual(iv[2]);
    expect(iv[2]).toBeLessThanOrEqual(iv[3]);
    expect(iv[2]).toBeGreaterThan(first.interval);
  });
  it('forgetting lowers stability and counts a lapse; difficulty stays within 1 to 10', () => {
    let s = schedule('fsrs', null, 3, T0, 'c');
    const failed = schedule('fsrs', s, 1, s.due, 'c');
    expect(failed.stability).toBeLessThan(s.stability);
    expect(failed.lapses).toBe(1);
    for (let i = 0; i < 40; i++) s = schedule('fsrs', s, 1, s.due, 'c');
    expect(s.difficulty).toBeLessThanOrEqual(10);
    expect(s.difficulty).toBeGreaterThanOrEqual(1);
  });
  it('a higher desired retention gives shorter intervals', () => {
    expect(schedule('fsrs', null, 3, T0, 'c', 0.97).interval).toBeLessThan(schedule('fsrs', null, 3, T0, 'c', 0.8).interval);
  });
  it('is deterministic and does not modify its input', () => {
    const s = schedule('fsrs', null, 3, T0, 'c');
    const copy = JSON.stringify(s);
    expect(schedule('fsrs', s, 3, s.due, 'c')).toEqual(schedule('fsrs', s, 3, s.due, 'c'));
    expect(JSON.stringify(s)).toBe(copy);
  });
});

describe('SM-2', () => {
  it('follows 1 day, 6 days, then multiplies by the ease', () => {
    let s = schedule('sm2', null, 3, T0, 'c');
    expect(s.interval).toBe(1);
    s = schedule('sm2', s, 3, s.due, 'c'); expect(s.interval).toBe(6);
    s = schedule('sm2', s, 3, s.due, 'c'); expect(s.interval).toBe(15);
  });
  it('again resets and lowers ease (never below 1.3); easy raises it', () => {
    let s = schedule('sm2', null, 3, T0, 'c');
    s = schedule('sm2', s, 3, s.due, 'c');
    const easy = schedule('sm2', s, 4, s.due, 'c');
    expect(easy.ease).toBeGreaterThan(s.ease);
    let f = s;
    for (let i = 0; i < 20; i++) f = schedule('sm2', f, 1, f.due, 'c');
    expect(f.interval).toBe(0);
    expect(f.ease).toBe(1.3);
  });
});

describe('scheduler helpers', () => {
  it('switching algorithm keeps progress', () => {
    const f = schedule('fsrs', null, 3, T0, 'c');
    const asSm2 = convertState(f, 'sm2');
    expect(asSm2.interval).toBe(f.interval);
    const next = schedule('sm2', f, 3, f.due, 'c');
    expect(next.algo).toBe('sm2');
    expect(next.interval).toBeGreaterThanOrEqual(f.interval);
  });
  it('formats and previews intervals', () => {
    expect(formatInterval(10 * 60_000)).toBe('10m');
    expect(formatInterval(3 * 3_600_000)).toBe('3h');
    expect(formatInterval(5 * DAY)).toBe('5d');
    expect(formatInterval(90 * DAY)).toBe('3mo');
    expect(formatInterval(730 * DAY)).toBe('2y');
    expect(previewLabels('fsrs', null, T0, 'c')[1]).toBe('10m');
  });
  it('cleans untrusted stored states', () => {
    const out = cleanCardStates([{ id: 'a', due: 5, difficulty: 99, ease: 0, algo: 'x' }, { id: 'a' }, { id: '' }, null, { id: 'b', due: 'bad' }]);
    expect(out.map((s) => s.id)).toEqual(['a', 'b']);
    expect(out[0]).toMatchObject({ difficulty: 10, ease: 1.3, algo: 'fsrs', due: 5 });
    expect(out[1].due).toBe(0);
  });
});

describe('cards in notes', () => {
  it('finds Question:: Answer lines', () => {
    const c = extractCards('n1', doc(p('Capital of France:: Paris'), p('no card here'), p('a ::: b'), p(':: nothing before')));
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'basic', front: [{ text: 'Capital of France' }], back: [{ text: 'Paris' }] });
  });
  it('makes one card per cloze number, hiding only that one', () => {
    const c = extractCards('n1', doc(p('The {{c1::mitochondria}} makes {{c2::ATP::product}} for the cell')));
    expect(c).toHaveLength(2);
    expect(c[0].front.map((x) => x.text).join('')).toBe('The […] makes ATP for the cell');
    expect(c[1].front.map((x) => x.text).join('')).toBe('The mitochondria makes [product] for the cell');
    expect(c[0].back.find((x) => x.kind === 'answer')?.text).toBe('mitochondria');
  });
  it('same cloze number twice hides both on one card', () => {
    const c = extractCards('n', doc(p('{{c1::A}} and {{c1::B}}')));
    expect(c).toHaveLength(1);
    expect(c[0].front.filter((x) => x.kind === 'hidden')).toHaveLength(2);
  });
  it('ignores code, keeps ids stable and unique per note', () => {
    const code: PMNode = { type: 'codeBlock', content: [{ type: 'text', text: 'a:: b' }] };
    expect(extractCards('n', doc(code))).toHaveLength(0);
    const a = extractCards('n', doc(p('Q:: A'), p('Q:: A')));
    expect(a).toHaveLength(1);
    expect(extractCards('n', doc(p('Q:: A')))[0].id).toBe(a[0].id);
    expect(extractCards('m', doc(p('Q:: A')))[0].id).not.toBe(a[0].id);
  });
  it('numbers the next cloze', () => {
    expect(nextClozeNumber('plain')).toBe(1);
    expect(nextClozeNumber('{{c1::a}} {{c3::b}}')).toBe(4);
  });
});

import { noteToHtml } from '../src/domain/html';
describe('HTML export', () => {
  const html = (d: PMNode, title = 'T') => noteToHtml({ title, doc: d }, { titleOf: (id) => (id === 'abcdefgh' ? 'Live title' : null) }, new Date('2026-12-10T00:00:00Z'));
  it('escapes text, title and attributes so a note cannot inject markup', () => {
    const out = html(doc({ type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script> & "q"' }, { type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }), '<img src=x onerror=alert(1)>');
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;script&gt;');
    expect(out).not.toContain('javascript:');
    expect(out).not.toMatch(/<script/i);
  });
  it('writes structure: headings, formatting, safe links, lists, tasks, tables, quotes, code, details', () => {
    const d = doc(
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Head' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'b', marks: [{ type: 'bold' }, { type: 'italic' }] }, { type: 'text', text: 'l', marks: [{ type: 'link', attrs: { href: 'https://a.b/c?d=1&e=2' } }] }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('done')] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 2 }, content: [p('h')] }] }] },
      { type: 'codeBlock', content: [{ type: 'text', text: 'a<b' }] },
      { type: 'details', attrs: { open: true }, content: [{ type: 'detailsSummary', content: [{ type: 'text', text: 'S' }] }, { type: 'detailsContent', content: [p('body')] }] },
      { type: 'mathBlock', attrs: { latex: 'x^2' } },
    );
    const out = html(d);
    for (const piece of ['<h2>Head</h2>', '<em><strong>b</strong></em>', 'href="https://a.b/c?d=1&amp;e=2"', 'class="task done"', 'colspan="2"', '<pre><code>a&lt;b</code></pre>', '<details open>', '<summary>S</summary>', 'x^2', 'Exported from Marginalia on 2026-12-10']) expect(out).toContain(piece);
  });
  it('shows a linked note by its current title', () => {
    expect(html(doc({ type: 'paragraph', content: [{ type: 'wikiLink', attrs: { noteId: 'abcdefgh', title: 'Old' } }] }))).toContain('Live title');
  });
  it('an empty title becomes Untitled', () => expect(html(doc(p('x')), '  ')).toContain('<title>Untitled</title>'));
});

import { buildQueue } from '../src/domain/srs';
describe('review queue', () => {
  it('puts due cards first (oldest due first), caps new cards, skips cards not yet due', () => {
    const st = (id: string, due: number) => ({ ...schedule('fsrs', null, 3, T0, id), due });
    const cards = ['a', 'b', 'c', 'n1', 'n2', 'n3'].map((id) => ({ id }));
    const q = buildQueue(cards, { a: st('a', T0 + 5), b: st('b', T0 + 1), c: st('c', T0 + 999) }, T0 + 10, 2);
    expect(q.due.map((c) => c.id)).toEqual(['b', 'a']);
    expect(q.fresh.map((c) => c.id)).toEqual(['n1', 'n2']);
    expect(buildQueue(cards, {}, T0, 0).fresh).toEqual([]);
  });
});
