import { describe, it, expect } from 'vitest';
import { evaluate, formatResult, calcAtEnd, CalcError } from '../src/domain/calc';
import { dailyCounts, streak, retentionRate, breakdown, forecast, cleanReviewLog, cleanFocusLog, focusMinutes, type ReviewLog } from '../src/domain/stats';
import { studyPlan, daysUntil } from '../src/domain/exam';
import { buildGraph, layout, MAX_GRAPH_NODES } from '../src/domain/graph';
import { LinkIndex } from '../src/domain/links';
import { ankiExport } from '../src/domain/anki';
import { splitSlides } from '../src/domain/slides';
import { monthGrid } from '../src/domain/calendar';
import { noteToHtml } from '../src/domain/html';
import { sanitizeDoc } from '../src/domain/sanitize';
import { docToText } from '../src/domain/notes';
import { noteToMarkdown } from '../src/domain/markdown';
import type { PMNode, Note } from '../src/domain/types';
import type { CardState, Grade } from '../src/domain/srs';

const p = (t: string): PMNode => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const h = (level: number, t: string): PMNode => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: t }] });
const doc = (...c: PMNode[]): PMNode => ({ type: 'doc', content: c });
const at = (key: string, hour = 10) => new Date(`${key}T${String(hour).padStart(2, '0')}:00:00`).getTime();

describe('calculator', () => {
  it('follows operator precedence, brackets and powers', () => {
    expect(evaluate('2+3*4')).toBe(14);
    expect(evaluate('(2+3)*4')).toBe(20);
    expect(evaluate('2^3^2')).toBe(512);
    expect(evaluate('-2^2')).toBe(-4);
    expect(evaluate('2^-1')).toBe(0.5);
    expect(evaluate('10/4')).toBe(2.5);
    expect(evaluate('7 % 4')).toBe(3);
    expect(evaluate('50%')).toBe(0.5);
  });
  it('knows functions, constants and the typed symbols × ÷ π √', () => {
    expect(evaluate('sqrt(16)')).toBe(4);
    expect(evaluate('sqrt 9 + 1')).toBe(4);
    expect(evaluate('2×3÷6')).toBe(1);
    expect(evaluate('√16')).toBe(4);
    expect(evaluate('pi')).toBeCloseTo(Math.PI, 10);
    expect(evaluate('log(1000)')).toBeCloseTo(3, 10);
  });
  it('refuses anything that is not plain arithmetic', () => {
    for (const bad of ['alert(1)', 'process.exit()', '1/0', '2+', '(1', 'constructor', '2 3', '', '1;2', '0/0', 'sqrt(-1)']) {
      expect(() => evaluate(bad), bad).toThrow(CalcError);
    }
    expect(() => evaluate('9'.repeat(300))).toThrow(CalcError);
  });
  it('rounds away floating point noise', () => {
    expect(formatResult(0.1 + 0.2)).toBe('0.3');
    expect(formatResult(1 / 3)).toBe('0.3333333333');
    expect(formatResult(1e21)).toBe('1e21');
    expect(formatResult(-0)).toBe('0');
  });
  it('finds the calculation at the end of typed text', () => {
    expect(calcAtEnd('2+3')?.result).toBe('5');
    expect(calcAtEnd('Total: 12*(3+4)')).toMatchObject({ expr: '12*(3+4)', result: '84' });
    expect(calcAtEnd('I paid 5 and 3*4')?.expr).toBe('3*4');
    expect(calcAtEnd('the sqrt(81)')?.result).toBe('9');
    expect(calcAtEnd('2024')).toBeNull();
    expect(calcAtEnd('hello')).toBeNull();
    expect(calcAtEnd('Chapter 3')).toBeNull();
    expect(calcAtEnd('1/0')).toBeNull();
  });
});

const state = (id: string, over: Partial<CardState> = {}): CardState => ({ id, algo: 'fsrs', due: 0, last: 0, reps: 1, lapses: 0, interval: 5, stability: 5, difficulty: 5, ease: 2.5, ...over });
const log = (day: string, n = 1, grade: Grade = 3): ReviewLog[] => Array.from({ length: n }, (_, i) => ({ id: `${day}-${i}`, cardId: `c${i}`, at: at(day, 9 + i % 8), grade }));

describe('review statistics', () => {
  it('counts answers per day for a window ending today', () => {
    const d = dailyCounts([...log('2026-12-08', 2), ...log('2026-12-10', 3)], '2026-12-10', 4);
    expect(d.map((x) => x.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
    expect(d.map((x) => x.count)).toEqual([0, 2, 0, 3]);
  });
  it('streaks: today may be empty, a gap resets, best is remembered', () => {
    const l = [...log('2026-12-05'), ...log('2026-12-06'), ...log('2026-12-07'), ...log('2026-12-09'), ...log('2026-12-08')];
    expect(streak(l, '2026-12-10')).toEqual({ current: 5, best: 5 });
    expect(streak([...l, ...log('2026-12-10')], '2026-12-10').current).toBe(6);
    expect(streak(log('2026-12-01'), '2026-12-10')).toEqual({ current: 0, best: 1 });
    expect(streak([], '2026-12-10')).toEqual({ current: 0, best: 0 });
  });
  it('retention is the share of answers that were not Again', () => {
    expect(retentionRate([])).toBeNull();
    expect(retentionRate([...log('2026-12-10', 3, 3), ...log('2026-12-10', 1, 1)])).toBe(0.75);
    expect(retentionRate(log('2026-12-10', 2), at('2026-12-11'))).toBeNull();
  });
  it('groups cards as new, learning, young and mature', () => {
    const states = { a: state('a', { interval: 0 }), b: state('b', { interval: 10 }), c: state('c', { interval: 30 }), d: state('d', { reps: 0 }) };
    expect(breakdown(['a', 'b', 'c', 'd', 'e'], states)).toEqual({ total: 5, fresh: 2, learning: 1, young: 1, mature: 1 });
  });
  it('forecasts due cards, with overdue ones counted today', () => {
    const today = '2026-12-10';
    const states = { a: state('a', { due: at('2026-12-01') }), b: state('b', { due: at('2026-12-10', 20) }), c: state('c', { due: at('2026-12-12', 8) }), d: state('d', { due: at('2027-02-01') }), e: state('e', { reps: 0 }) };
    expect(forecast(['a', 'b', 'c', 'd', 'e'], states, today, 5).map((x) => x.count)).toEqual([2, 0, 1, 0, 0]);
  });
  it('drops malformed saved records', () => {
    expect(cleanReviewLog([{ id: 'x', cardId: 'c', at: 5, grade: 3 }, { id: 'y', cardId: 'c', at: 'no', grade: 3 }, { id: 'z', cardId: 'c', at: 5, grade: 9 }, null, 4])).toHaveLength(1);
    expect(cleanReviewLog('nope')).toEqual([]);
    expect(cleanFocusLog([{ at: 1, minutes: 25 }, { at: 2, minutes: -4 }, { at: 3, minutes: 9999 }])).toEqual([{ at: 1, minutes: 25 }]);
    expect(focusMinutes([{ at: at('2026-12-10'), minutes: 25 }, { at: at('2026-12-10', 15), minutes: 10 }, { at: at('2026-12-09'), minutes: 50 }], '2026-12-10')).toBe(35);
  });
});

describe('exam plan', () => {
  const today = '2026-12-10';
  const ids = Array.from({ length: 30 }, (_, i) => `c${i}`);
  it('has nothing to plan without a date, and says when the exam has passed', () => {
    expect(studyPlan(ids, {}, null, today).status).toBe('none');
    expect(studyPlan(ids, {}, at('2026-12-01'), today).status).toBe('past');
    expect(daysUntil(at('2026-12-15'), today)).toBe(5);
    expect(daysUntil(at('2026-12-10', 23), today)).toBe(0);
  });
  it('spreads unseen cards over the days before the exam', () => {
    const plan = studyPlan(ids, {}, at('2026-12-15'), today);
    expect(plan).toMatchObject({ status: 'active', daysLeft: 5, unseen: 30, perDay: 6 });
    expect(plan.days).toHaveLength(6);
    expect(plan.days.reduce((a, d) => a + d.newCards, 0)).toBe(30);
    expect(plan.days[5].newCards).toBe(0); // the exam day itself
  });
  it('shrinks the load as cards are learned, and counts what is due', () => {
    const states: Record<string, CardState> = {};
    ids.slice(0, 20).forEach((id, i) => { states[id] = state(id, { due: i < 5 ? at('2026-12-09') : at('2026-12-12', 9) }); });
    const plan = studyPlan(ids, states, at('2026-12-15'), today);
    expect(plan.unseen).toBe(10);
    expect(plan.perDay).toBe(2);
    expect(plan.dueToday).toBe(5);
    expect(plan.days[2].due).toBe(15);
  });
  it('exam today: everything unseen is one day of work', () => {
    const plan = studyPlan(ids, {}, at('2026-12-10', 18), today);
    expect(plan.daysLeft).toBe(0);
    expect(plan.perDay).toBe(30);
    expect(plan.days).toHaveLength(1);
    expect(plan.days[0].newCards).toBe(30);
  });
});

const note = (id: string, title: string, links: string[] = [], state: Note['state'] = 'active') => ({
  id, title, text: title, state, doc: doc({ type: 'paragraph', content: links.map((l) => ({ type: 'wikiLink', attrs: { noteId: l, title: l } })) }),
});
describe('graph', () => {
  const ns = [note('aaaaaa', 'A', ['bbbbbb', 'cccccc']), note('bbbbbb', 'B', ['dddddd']), note('cccccc', 'C'), note('dddddd', 'D'), note('eeeeee', 'Loose'), note('ffffff', 'Gone', ['aaaaaa'], 'trashed')];
  const idx = new LinkIndex(); idx.rebuild(ns);
  it('global graph holds only notes that take part in links, and ignores trashed ones', () => {
    const g = buildGraph(ns, idx, null);
    expect(g.nodes.map((n) => n.id).sort()).toEqual(['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd']);
    expect(g.edges).toHaveLength(3);
    expect(g.nodes.find((n) => n.id === 'aaaaaa')!.degree).toBe(2);
  });
  it('local graph respects depth and counts links in both directions', () => {
    expect(buildGraph(ns, idx, 'bbbbbb', 1).nodes.map((n) => n.id).sort()).toEqual(['aaaaaa', 'bbbbbb', 'dddddd']);
    expect(buildGraph(ns, idx, 'bbbbbb', 2).nodes).toHaveLength(4);
    expect(buildGraph(ns, idx, 'eeeeee', 1).nodes).toHaveLength(1);
  });
  it('layout is deterministic, finite, in bounds, and keeps nodes apart', () => {
    const g = buildGraph(ns, idx, null);
    const a = layout(g, 600, 400); const b = layout(g, 600, 400);
    expect(a).toEqual(b);
    for (const n of a.nodes) { expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true); expect(n.x).toBeGreaterThanOrEqual(0); expect(n.x).toBeLessThanOrEqual(600); expect(n.y).toBeLessThanOrEqual(400); }
    for (let i = 0; i < a.nodes.length; i++) for (let j = i + 1; j < a.nodes.length; j++) expect(Math.hypot(a.nodes[i].x - a.nodes[j].x, a.nodes[i].y - a.nodes[j].y)).toBeGreaterThan(20);
    expect(layout(buildGraph(ns, idx, 'bbbbbb'), 600, 400).nodes.find((n) => n.center)).toMatchObject({ x: 300, y: 200 });
  });
  it('caps a huge graph and says so', () => {
    const many = Array.from({ length: 400 }, (_, i) => note(`n${String(i).padStart(6, '0')}`, `N${i}`, i ? [`n${String(i - 1).padStart(6, '0')}`] : []));
    const i2 = new LinkIndex(); i2.rebuild(many);
    const g = buildGraph(many, i2, null);
    expect(g.nodes).toHaveLength(MAX_GRAPH_NODES);
    expect(g.truncated).toBe(true);
    expect(layout(g, 800, 600, 30).nodes.every((n) => Number.isFinite(n.x))).toBe(true);
  });
});

describe('Anki export', () => {
  const n = (tags: string[], ...lines: string[]) => ({ doc: doc(...lines.map(p)), tags, state: 'active' as const });
  it('writes basic and cloze files with the header Anki reads', () => {
    const r = ankiExport([n(['bio', 'unit 1/cells'], 'Powerhouse:: Mitochondria', 'Water is {{c1::H2O}} and {{c2::liquid::state}}', 'plain line'), n([], 'A<b>:: "x" & y')]);
    expect(r.basicCount).toBe(2); expect(r.clozeCount).toBe(1);
    expect(r.basic!.split('\n').slice(0, 4)).toEqual(['#separator:tab', '#html:true', '#notetype:Basic', '#tags column:3']);
    expect(r.basic).toContain('Powerhouse\tMitochondria\tbio unit_1::cells');
    expect(r.basic).toContain('A&lt;b&gt;\t&quot;x&quot; &amp; y\t\n');
    expect(r.cloze).toContain('#notetype:Cloze');
    expect(r.cloze).toContain('Water is {{c1::H2O}} and {{c2::liquid::state}}\t\tbio unit_1::cells');
  });
  it('skips trashed notes and returns null when there is nothing to export', () => {
    expect(ankiExport([{ doc: doc(p('Q:: A')), tags: [], state: 'trashed' }])).toMatchObject({ basic: null, cloze: null });
  });
  it('keeps one note per line however many fields contain tabs or newlines', () => {
    const r = ankiExport([{ doc: doc({ type: 'paragraph', content: [{ type: 'text', text: 'Q\twith tab:: A\nline' }] }), tags: [], state: 'active' }]);
    const rows = r.basic!.split('\n').slice(4).filter(Boolean);
    expect(rows).toHaveLength(1); // the text after the line break has no "::", so it is not a card
    expect(rows[0].split('\t')).toEqual(['Q with tab', 'A', '']); // a tab inside a field never adds a column
  });
});

describe('slides', () => {
  it('starts a slide at each level 1 or 2 heading and at each rule', () => {
    const s = splitSlides(doc(p('intro text'), h(1, 'One'), p('a'), h(3, 'sub'), p('b'), { type: 'horizontalRule' }, p('after rule'), h(2, 'Two'), p('c')), 'My note');
    expect(s.map((x) => x.title)).toEqual(['My note', 'One', null, 'Two']);
    expect(s[1].nodes.map((x) => x.type)).toEqual(['heading', 'paragraph', 'heading', 'paragraph']);
    expect(s[2].nodes).toHaveLength(1);
  });
  it('a note that opens with a heading still gets a title slide, and an empty note one slide', () => {
    expect(splitSlides(doc(h(1, 'Start'), p('x')), 'T').map((x) => x.title)).toEqual(['T', 'Start']);
    expect(splitSlides(doc({ type: 'paragraph' }), 'Empty')).toHaveLength(1);
    expect(splitSlides(doc({ type: 'paragraph' }), '')).toHaveLength(1);
  });
});

describe('calendar', () => {
  it('builds Monday-first weeks that cover the month', () => {
    const g = monthGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(g[0][0]).toBe('2026-11-30');
    expect(g[0][1]).toBe('2026-12-01');
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g.flat()).toContain('2026-12-31');
    expect(g.flat()).not.toContain('2027-01-08');
    expect(monthGrid(2026, 1).length).toBe(5); // February 2026 starts on a Sunday
  });
});

const fn = (text: string): PMNode => ({ type: 'footnote', attrs: { text } });
describe('footnotes', () => {
  const d = doc({ type: 'paragraph', content: [{ type: 'text', text: 'Claim' }, fn('Source: Smith 2020'), { type: 'text', text: ' and more' }, fn('Second <b>')] });
  it('survive sanitising, with text limited in length and nothing else kept', () => {
    const s = sanitizeDoc(doc({ type: 'paragraph', content: [{ type: 'footnote', attrs: { text: 'x'.repeat(5000), onclick: 'bad' } }] }));
    const f = s.content![0].content![0];
    expect(f.type).toBe('footnote');
    expect(Object.keys(f.attrs!)).toEqual(['text']);
    expect((f.attrs!.text as string).length).toBeLessThanOrEqual(2000);
  });
  it('are searchable text and appear numbered in HTML and Markdown exports', () => {
    expect(docToText(d)).toContain('Smith 2020');
    const html = noteToHtml({ title: 'T', doc: d });
    expect(html).toContain('<sup class="fnref"><a href="#fn1" id="fnref1">1</a></sup>');
    expect(html).toContain('<li id="fn1">Source: Smith 2020');
    expect(html).toContain('Second &lt;b&gt;');
    const md = noteToMarkdown({ title: 'T', doc: d });
    expect(md).toContain('Claim[^1] and more[^2]');
    expect(md).toContain('[^1]: Source: Smith 2020');
    expect(md).toContain('[^2]: Second <b>');
  });
});
