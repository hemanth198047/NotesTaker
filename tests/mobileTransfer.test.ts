import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import { writeZip } from '../src/domain/zip';
import { planFromFiles, applyPlan, markdownBundle, makeBackup, parseBackup, planRestore, ankiExport, noteHtml } from '../mobile/src/transfer';
import { readCards, cardLines, readTags, requestFor, passages } from '../mobile/src/aiTasks';
import { SearchIndex } from '../src/domain/search';
import { readZip } from '../src/domain/zip';

const enc = (s: string) => new TextEncoder().encode(s);
const P = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
describe('phone import and export', () => {
  it('imports Markdown files and an Obsidian-style zip into notebooks and notes', async () => {
    const zip = writeZip([{ name: 'Vault/Biology/Cells.md', data: enc('---\ntags: [bio]\n---\n# Cells\nThe cell.') }, { name: 'Vault/Intro.md', data: enc('Hello') }]);
    const plan = await planFromFiles('obsidian', [{ name: 'vault.zip', bytes: zip }, { name: 'plain.md', bytes: enc('# Plain\ntext') }, { name: 'x.exe', bytes: enc('?') }]);
    expect(plan.notes.length).toBe(3); expect(plan.skipped.some((s) => s.includes('x.exe'))).toBe(true);
    const r = applyPlan(plan, [], 'phone'); expect(r.notes.length).toBe(3); expect(r.notebooks.map((b) => b.name)).toContain('Biology'); expect(r.notes.every((n) => n.text.length > 0)).toBe(true);
  });
  it('imports an Evernote export', async () => {
    const enex = `<?xml version="1.0"?><en-export><note><title>Shopping</title><content><![CDATA[<en-note><div>milk</div></en-note>]]></content></note></en-export>`;
    const plan = await planFromFiles('enex', [{ name: 'x.enex', bytes: enc(enex) }]); expect(plan.notes.map((n) => n.title)).toEqual(['Shopping']);
  });
  it('exports Markdown in folders, skipping locked and trashed notes, and the zip reads back', async () => {
    const a = createNote({ deviceId: 'd', title: 'Alpha', doc: { type: 'doc', content: [P('one')] } as never }); const b = { ...createNote({ deviceId: 'd', title: 'Secret' }), lock: { v: 1, salt: 's', m: 1, t: 1, p: 1, iv: 'i', ct: 'c' } as never }; const c = { ...createNote({ deviceId: 'd', title: 'Gone' }), state: 'trashed' as const };
    const r = markdownBundle([a, b, c], []); expect(r.count).toBe(1); expect(r.lockedLeftOut).toBe(1); const z = await readZip(r.bytes); expect(z.files.map((f) => f.name)).toEqual(['Alpha.md']);
  });
  it('backs up and restores without overwriting newer notes', () => {
    const a = { ...createNote({ deviceId: 'd', title: 'A' }), updatedAt: 10 }; const json = JSON.stringify(makeBackup([a], [])); const back = parseBackup(json);
    expect(planRestore([{ ...a, updatedAt: 99 }], [], back).notes).toHaveLength(0); expect(planRestore([], [], back).notes).toHaveLength(1); expect(() => parseBackup('{"x":1}')).toThrow();
  });
  it('writes Anki files and HTML with a linked note title', () => {
    const n = createNote({ deviceId: 'd', title: 'Cards', doc: { type: 'doc', content: [P('Capital of France:: Paris'), P('The {{c1::heart}} pumps')] } as never }); const r = ankiExport([n]); expect(r.basicCount).toBe(1); expect(r.clozeCount).toBe(1);
    expect(noteHtml(n, [n])).toContain('Capital of France');
  });
});
describe('phone AI helpers', () => {
  it('reads cards and drops unusable ones', () => {
    const cards = readCards({ cards: [{ q: 'A?', a: 'B' }, { q: 'bad::q', a: 'x' }, { q: '', a: 'x' }, 5] }); expect(cards).toHaveLength(1); expect(cardLines(cards)).toEqual(['A? :: B']);
  });
  it('cleans suggested tags', () => { expect(readTags({ tags: ['Cell Biology', 'cell biology', 5, '  '] })).toEqual(['cell-biology']); });
  it('builds requests and finds passages without locked notes', () => {
    expect(requestFor('rewrite:shorter', 'x', 'English')).toEqual({ task: 'rewrite', text: 'x', style: 'shorter' }); expect(requestFor('translate', 'x', 'French')).toEqual({ task: 'translate', text: 'x', lang: 'French' });
    const a = { ...createNote({ deviceId: 'd', title: 'Photosynthesis' }), text: 'plants make sugar from light' }; const b = { ...a, id: 'zzzzzzzz', lock: { v: 1 } as never }; const ix = new SearchIndex(); ix.rebuild([a, b]);
    expect(passages([a, b], ix, 'photosynthesis sugar').map((p) => p.id)).toEqual([a.id]);
  });
});
import { sampleNotes, HELP } from '../mobile/src/sample';
import { cardsFrom } from '../mobile/src/study';
describe('first-run samples', () => {
  it('makes notes with working cards and some help text', () => {
    const ns = sampleNotes('d'); expect(ns.length).toBe(3); expect(new Set(ns.map((n) => n.id)).size).toBe(3); expect(HELP.length).toBeGreaterThan(2);
    expect(cardsFrom(ns, {} as never).length).toBeGreaterThanOrEqual(2);
  });
});
import { embedNotes } from '../mobile/src/embedData';
describe('what the editor page is told about notes', () => {
  it('gives queries what they need, hides locked notes and leaves out huge ones', () => {
    const a = { ...createNote({ deviceId: 'd', title: 'A' }), text: 'x'.repeat(5000), tags: ['t'] }; const l = { ...createNote({ deviceId: 'd', title: 'Secret' }), text: 'private', tags: ['s'], lock: { v: 1 } as never };
    const big = { ...createNote({ deviceId: 'd', title: 'Big' }), doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'y'.repeat(250_000) }] }] } as never };
    const m = embedNotes([a, l, big]) as Record<string, { text: string; tags: string[]; doc: { content: unknown[] } }>;
    expect(m[a.id].text.length).toBe(3000); expect(m[a.id].tags).toEqual(['t']); expect(m[l.id].text).toBe(''); expect(m[l.id].tags).toEqual([]); expect(m[big.id].doc.content).toEqual([]);
  });
});
