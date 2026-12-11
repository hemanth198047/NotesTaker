import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { accentCss, accentFor, contrast, PAPER, ACCENTS } from '../src/domain/accent';
import { LOCALES, t, setLocaleId, guessLocale, isLocale } from '../src/i18n';
import { buildIcs, fold } from '../src/domain/ics';
import { formatCitation } from '../src/domain/citation';
import { makePlace, placeOf, withPlace, mapLink } from '../src/domain/place';
import { createNote } from '../src/domain/notes';
import { markdownToDoc } from '../src/domain/markdown';

describe('accent colours keep text readable', () => {
  const tokens = readFileSync('src/styles/tokens.css', 'utf8');
  it('uses the real page colours of both themes', () => { expect(tokens).toContain(`--paper: ${PAPER.light}`); expect(tokens).toContain(`--paper: ${PAPER.dark}`); });
  it('every hue, in both themes, passes AA for accent text, soft background and the label on the accent (and hover)', () => {
    for (let h = 0; h < 360; h += 3) for (const th of ['light', 'dark'] as const) {
      const a = accentFor(h, th);
      expect(contrast(a.accent, PAPER[th]), `${h} ${th} accent/paper`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(a.accent, a.soft), `${h} ${th} accent/soft`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(a.accent, a.ink), `${h} ${th} ink/accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(a.hover, a.ink), `${h} ${th} ink/hover`).toBeGreaterThanOrEqual(4.5);
      expect(contrast('#FFFFFF', a.sideA), `${h} ${th} sidebar`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the sidebar gradient is dark enough for white text at every stop', () => { for (let h = 0; h < 360; h += 5) { const a = accentFor(h, 'light'); for (const c of [a.sideA, a.sideB, a.sideC]) expect(contrast('#FFFFFF', c)).toBeGreaterThanOrEqual(4.5); } });
  it('css covers light, dark and the system dark setting; the original violet adds nothing; junk adds nothing', () => {
    const css = accentCss(200); expect(css).toContain(':root{'); expect(css).toContain("[data-theme='dark']"); expect(css).toContain('prefers-color-scheme: dark'); expect(accentCss(null)).toBe(''); expect(accentCss(NaN)).toBe('');
    expect(css).not.toMatch(/[<>]|javascript/i); expect(accentFor(-30, 'light')).toEqual(accentFor(330, 'light')); expect(ACCENTS[0].hue).toBeNull();
  });
});

describe('localisation', () => {
  const keys = (() => { const out = new Set<string>(); const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f) && !p.includes('i18n')) for (const m of readFileSync(p, 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)+)'(?:,|\))/g)) out.add(m[1].replace(/\\'/g, "'")); } }; walk('src'); return [...out]; })();
  it('finds the strings the app asks to translate', () => { expect(keys.length).toBeGreaterThan(25); });
  it('every string the app asks for has a translation in every language, and no catalog has leftovers', () => {
    for (const l of LOCALES.filter((x) => x.id !== 'en')) {
      expect(keys.filter((k) => !(k in l.strings)), `${l.id} missing`).toEqual([]);
      expect(Object.keys(l.strings).filter((k) => !keys.includes(k)), `${l.id} unused`).toEqual([]);
      expect(Object.values(l.strings).every((v) => v.trim() && !/[<>]/.test(v))).toBe(true);
    }
  });
  it('falls back to English, fills slots, picks the browser language, marks Arabic right-to-left', () => {
    setLocaleId('es'); expect(t('Trash')).toBe('Papelera'); expect(t('A string nobody translated')).toBe('A string nobody translated'); expect(t('Hello {name}', { name: 'Ana' })).toBe('Hello Ana');
    setLocaleId('en'); expect(t('Trash')).toBe('Trash');
    expect(guessLocale(['fr-FR', 'hi-IN', 'en'])).toBe('hi'); expect(guessLocale(['de'])).toBe('en'); expect(isLocale('ar')).toBe(true); expect(isLocale('xx')).toBe(false);
    expect(LOCALES.filter((l) => l.dir === 'rtl').map((l) => l.id)).toEqual(['ar']);
  });
  it('the style sheets use logical properties, so right-to-left mirrors', () => {
    const css = readFileSync('src/styles/app.css', 'utf8') + readFileSync('src/styles/base.css', 'utf8'); const left = css.split('\n').filter((l) => /(?<![\w-])(border-left|padding-left|margin-left):/.test(l) && !/rtl/.test(l));
    expect(left).toEqual([]);
  });
});

describe('calendar file', () => {
  const doc = (md: string) => markdownToDoc(md).doc;
  const note = (title: string, md: string, props = {}) => ({ ...createNote({ deviceId: 'd', title, doc: doc(md), properties: props }) });
  it('exports open dated tasks, waiting reminders and exam dates, and nothing else', () => {
    const a = note('Plan, week; 1', '- [ ] Read chapter 3 due:2026-03-05\n- [x] Done thing due:2026-03-06\n- [ ] No date', { remindAt: Date.UTC(2026, 2, 4, 9, 30) });
    const trashed = { ...note('Gone', '- [ ] x due:2026-03-07'), state: 'trashed' as const }; const done = note('Reminded', 'x', { remindAt: 5, remindedAt: 5 });
    const nb = [{ id: 'nb1', name: 'Biology', emoji: null, hue: 1, parentId: null, sort: 0, examDate: Date.UTC(2026, 5, 10, 12), createdAt: 1, updatedAt: 1, state: 'active' as const }];
    const { text, events } = buildIcs([a, trashed, done], nb, Date.UTC(2026, 0, 1));
    expect(events).toBe(3); expect(text).toContain('BEGIN:VCALENDAR'); expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text).toContain('DTSTART;VALUE=DATE:20260305'); expect(text).toContain('DTEND;VALUE=DATE:20260306'); expect(text).toContain('DTSTART:20260304T093000Z'); expect(text).toContain('SUMMARY:Reminder: Plan\\, week\; 1');
    expect(text).toContain('SUMMARY:Exam: Biology'); expect(text).not.toContain('Done thing'); expect(text).not.toContain('No date'); expect(text).not.toContain('Gone'); expect(text.match(/UID:/g)).toHaveLength(3);
    expect(new Set(text.match(/UID:.*/g)).size).toBe(3);
  });
  it('folds long lines at 75 bytes without splitting a character, and uses CRLF', () => {
    const long = `SUMMARY:${'é'.repeat(80)}`; const f = fold(long); for (const l of f.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(f.replace(/\r\n /g, '')).toBe(long); const { text } = buildIcs([note('x'.repeat(200), '- [ ] t due:2026-01-01')], []); expect(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true); expect(text).not.toMatch(/[^\r]\n/);
  });
  it('leaves locked notes out and escapes line breaks', () => {
    const locked = { ...note('Secret', '- [ ] hidden due:2026-01-01'), lock: { v: 1 } as never }; expect(buildIcs([locked], []).events).toBe(0);
    expect(buildIcs([note('Line\nbreak', 'x', { remindAt: 1e12 })], []).text).toContain('Reminder: Line\\nbreak');
  });
});

describe('citation and place', () => {
  it('formats one, several and many authors, and missing parts', () => {
    const base = { year: 2020, title: 'On cells.', journal: 'Journal of Cells', url: 'https://doi.org/10.1/x' };
    expect(formatCitation({ ...base, authors: [{ family: 'Curie', given: 'Marie Skłodowska' }] })).toBe('Curie, M. S. (2020). On cells. Journal of Cells. https://doi.org/10.1/x');
    expect(formatCitation({ ...base, authors: [{ family: 'A', given: 'B' }, { family: 'C', given: 'D' }] })).toContain('A, B., & C, D. (2020)');
    expect(formatCitation({ ...base, authors: Array.from({ length: 9 }, (_, i) => ({ family: `F${i}`, given: 'G' })) })).toContain('et al.');
    expect(formatCitation({ authors: [], year: null, title: '', journal: '', url: 'https://doi.org/10.1/y' })).toBe('(n.d.). https://doi.org/10.1/y');
  });
  it('rounds positions, rejects nonsense, round-trips through properties and links to a map only on demand', () => {
    const p = makePlace(17.385044, 78.486671, 12.7, 5, '  Library  ')!; expect(p).toEqual({ lat: 17.385, lon: 78.4867, acc: 13, at: 5, label: 'Library' });
    expect(makePlace(91, 0, null, 0)).toBeNull(); expect(makePlace(NaN, 0, null, 0)).toBeNull(); expect(makePlace(0, 181, null, 0)).toBeNull();
    const props = withPlace({ properties: { keep: 1 } }, p); expect(placeOf({ properties: props })).toEqual(p); expect(props.keep).toBe(1); expect(withPlace({ properties: props }, null)).toEqual({ keep: 1 }); expect(placeOf({ properties: { place: 'junk' } })).toBeNull();
    expect(mapLink(p)).toBe('https://www.openstreetmap.org/?mlat=17.385&mlon=78.4867#map=17/17.385/78.4867');
  });
});

describe('DOI look-up', () => {
  let server: Server; let store: any; let base = ''; let xr: Server; const seen: string[] = []; let answer = { status: 200, body: {} as any };
  beforeAll(async () => {
    xr = createServer((req, res) => { seen.push(req.url!); res.writeHead(answer.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer.body)); });
    await new Promise<void>((r) => xr.listen(0, '127.0.0.1', r)); process.env.CROSSREF_BASE = `http://127.0.0.1:${(xr.address() as AddressInfo).port}`;
    const dyn = (p: string) => import(/* @vite-ignore */ p); const { SqliteStore } = await dyn('../server/store.mjs'); const { createApp } = await dyn('../server/app.mjs');
    store = new SqliteStore(':memory:'); server = createApp({ store, distDir: null, rate: { auth: 1000, sync: 100000 } }); await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { delete process.env.CROSSREF_BASE; server.close(); xr.close(); store.close(); });
  const post = async (path: string, body: unknown, token?: string) => { const r = await fetch(`${base}${path}`, { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }); return { status: r.status, json: (await r.json().catch(() => ({}))) as any }; };
  it('needs sign-in, validates the DOI before calling out, and returns only the fields it needs', async () => {
    const tok = (await post('/api/register', { email: `d${Date.now()}@example.com`, password: 'correct horse battery' })).json.token;
    expect((await post('/api/doi', { doi: '10.1/x' })).status).toBe(401);
    for (const bad of ['', 'nonsense', '10.12/short-prefix', '10.1234/../../etc/passwd', '10.1234/a b', `10.1234/${'x'.repeat(300)}`]) expect((await post('/api/doi', { doi: bad }, tok)).status, bad).toBe(400);
    expect(seen).toHaveLength(0);
    answer = { status: 200, body: { message: { title: ['A study'], author: [{ given: 'Ada', family: 'Lovelace' }], issued: { 'date-parts': [[1843]] }, 'container-title': ['Notes'], secret: 'x', abstract: 'long' } } };
    const ok = await post('/api/doi', { doi: 'https://doi.org/10.1234/abc.def' }, tok);
    expect(ok.json).toEqual({ doi: '10.1234/abc.def', title: 'A study', authors: [{ family: 'Lovelace', given: 'Ada' }], year: 1843, journal: 'Notes', url: 'https://doi.org/10.1234/abc.def' }); expect(seen[0]).toBe('/works/10.1234%2Fabc.def');
    answer = { status: 404, body: {} }; expect((await post('/api/doi', { doi: '10.1234/none' }, tok)).status).toBe(404);
    answer = { status: 500, body: {} }; expect((await post('/api/doi', { doi: '10.1234/err' }, tok)).status).toBe(502);
  });
});
