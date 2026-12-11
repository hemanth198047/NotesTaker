import { describe, it, expect } from 'vitest';
import { BUILTIN, checkSet, parseTheme, themeCss } from '../src/domain/themeFile';
import { readFileSync } from 'node:fs';

const dyn = (p: string) => import(/* @vite-ignore */ p);

describe('mail parsing (J02)', () => {
  it('reads a plain message and a Q-encoded subject', async () => {
    const { parseMail } = await dyn('../server/inbound.mjs');
    const m = parseMail('From: Sam <Sam@Example.com>\r\nSubject: =?UTF-8?Q?Caf=C3=A9_menu?=\r\n\r\nHello\r\nWorld\r\n');
    expect(m.subject).toBe('Café menu'); expect(m.fromAddress).toBe('sam@example.com'); expect(m.text).toBe('Hello\nWorld');
  });
  it('picks the text part of a multipart message, decodes base64 and counts attachments', async () => {
    const { parseMail } = await dyn('../server/inbound.mjs');
    const body = Buffer.from('Grüße aus Köln', 'utf8').toString('base64');
    const raw = ['From: a@b.co', 'Subject: =?UTF-8?B?w5xiZXJzaWNodA==?=', 'Content-Type: multipart/mixed; boundary="XX"', '', '--XX', 'Content-Type: multipart/alternative; boundary="YY"', '', '--YY', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body, '--YY', 'Content-Type: text/html', '', '<p>HTML version</p>', '--YY--', '--XX', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename=a.pdf', '', 'JVBERi0=', '--XX--', ''].join('\r\n');
    const m = parseMail(raw); expect(m.text).toBe('Grüße aus Köln'); expect(m.subject).toBe('Übersicht'); expect(m.attachments).toBe(1);
  });
  it('falls back to the HTML text, without scripts or tags', async () => {
    const { parseMail } = await dyn('../server/inbound.mjs');
    const m = parseMail('Subject: x\r\nContent-Type: text/html\r\n\r\n<style>p{}</style><p>One &amp; two</p><script>evil()</script><p>Three</p>');
    expect(m.text).toBe('One & two\nThree'); expect(m.text).not.toContain('evil');
  });
  it('quoted-printable bodies are decoded', async () => {
    const { parseMail } = await dyn('../server/inbound.mjs');
    expect(parseMail('Subject: q\r\nContent-Transfer-Encoding: quoted-printable\r\nContent-Type: text/plain; charset=utf-8\r\n\r\ncaf=C3=A9 and a long=\r\n line').text).toBe('café and a long line');
  });
});

describe('markdown notes and webhook bodies (J01, J09)', () => {
  it('turns the Markdown subset into editor nodes and only http links', async () => {
    const { markdownDoc } = await dyn('../server/connect.mjs');
    const d = markdownDoc('# Title\n\nText with [a link](https://e.org) and [bad](javascript:alert(1)) and **bold**.\n\n- a\n- b\n\n1. x\n> quoted');
    expect(d.content.map((b: { type: string }) => b.type)).toEqual(['heading', 'paragraph', 'bulletList', 'orderedList', 'blockquote']);
    const json = JSON.stringify(d); expect(json).toContain('https://e.org'); expect(json).not.toMatch(/"href":"javascript/); expect(json).toContain('"bold"');
  });
  it('sends Slack a short message and everyone else signed JSON', async () => {
    const { hookBody } = await dyn('../server/connect.mjs');
    const s = JSON.parse(hookBody('https://hooks.slack.com/services/T/B/x', { notes: [{ id: 'a', title: 'Plan <b>&', deleted: false }, { id: 'b', title: '', deleted: true }] }));
    expect(Object.keys(s)).toEqual(['text']); expect(s.text).toContain('changed “Plan  b  ”'); expect(s.text).toContain('deleted “Untitled”');
    expect(JSON.parse(hookBody('https://example.org/h', { notes: [] })).event).toBe('note.changed');
  });
});

describe('colour theme files (J07)', () => {
  it('accepts a readable partial theme and builds CSS for light and dark', () => {
    const r = parseTheme(JSON.stringify({ marginaliaTheme: 1, name: 'Forest', light: { accent: '#0B6B3A', 'accent-soft': '#E3F5EA' }, dark: { accent: '#7FE3A8', paper: '#0E1A14' } }), BUILTIN);
    expect('theme' in r && r.theme.name).toBe('Forest');
    const css = themeCss((r as { theme: never }).theme); expect(css).toContain('--accent:#0B6B3A'); expect(css).toContain("[data-theme='dark']"); expect(css).toContain('prefers-color-scheme: dark');
  });
  it('refuses colours that make text hard to read, naming the pair', () => {
    expect(checkSet({ accent: '#FFEE99' }, BUILTIN.light, 'Light')).toMatch(/Accent text on the page.*too hard to read/);
    expect(checkSet({ ink: '#CCCCCC' }, BUILTIN.light, 'Light')).toMatch(/Text on the page/);
    expect(checkSet({ 'accent-ink': '#8888CC' }, BUILTIN.light, 'Light')).toMatch(/Button label/);
  });
  it('refuses unknown keys, non-hex values, wrong files and big files, and never lets CSS through', () => {
    expect('error' in parseTheme('{"marginaliaTheme":1,"light":{"accent":"red"}}', BUILTIN)).toBe(true);
    expect('error' in parseTheme('{"marginaliaTheme":1,"light":{"accent":"#000000;}body{display:none"}}', BUILTIN)).toBe(true);
    expect('error' in parseTheme('{"marginaliaTheme":1,"light":{"--x":"#000000"}}', BUILTIN)).toBe(true);
    expect('error' in parseTheme('{"name":"x","light":{}}', BUILTIN)).toBe(true);
    expect('error' in parseTheme('not json', BUILTIN)).toBe(true);
    expect('error' in parseTheme(' '.repeat(30000), BUILTIN)).toBe(true);
  });
  it('the built-in colours the checks start from match tokens.css', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8'); const lightBlock = css.slice(0, css.indexOf(":root[data-theme='dark']")); const darkBlock = css.slice(css.indexOf(":root[data-theme='dark']"), css.indexOf('@media'));
    for (const [mode, block] of [['light', lightBlock], ['dark', darkBlock]] as const) for (const [k, v] of Object.entries(BUILTIN[mode])) expect(block.toUpperCase(), `${mode} ${k}`).toContain(`--${k}: ${v}`.toUpperCase());
  });
});

describe('the two extensions', () => {
  it('share identical code and ask for no broad host access up front', () => {
    expect(readFileSync('extensions/clipper/lib.js', 'utf8')).toBe(readFileSync('extensions/newtab/lib.js', 'utf8'));
    for (const n of ['clipper', 'newtab']) { const m = JSON.parse(readFileSync(`extensions/${n}/manifest.json`, 'utf8')); expect(m.manifest_version).toBe(3); expect(m.host_permissions).toBeUndefined(); expect(m.permissions).not.toContain('tabs'); expect(m.permissions).not.toContain('<all_urls>'); }
  });
});
