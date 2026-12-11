// J07: a full custom colour set, imported from a small JSON file. Every pair that carries text is checked for WCAG AA before it is applied.
import { contrast } from './accent';

export const THEME_KEYS = ['paper', 'surface', 'surface-2', 'raised', 'ink', 'ink-2', 'ink-3', 'line', 'line-strong', 'accent', 'accent-hover', 'accent-ink', 'accent-soft'] as const;
export type ThemeKey = (typeof THEME_KEYS)[number];
export type ColourSet = Partial<Record<ThemeKey, string>>;
export interface ThemeFile { marginaliaTheme: 1; name: string; light?: ColourSet; dark?: ColourSet }

const HEX = /^#[0-9A-Fa-f]{6}$/;
/** Text must read on the page, on cards and raised panels; the accent as text on the page and on its soft tint; its label on itself. */
const PAIRS: [ThemeKey, ThemeKey, string][] = [['ink', 'paper', 'Text on the page'], ['ink', 'surface', 'Text on cards'], ['ink', 'raised', 'Text on raised panels'], ['ink-2', 'paper', 'Secondary text on the page'], ['ink-3', 'paper', 'Hints on the page'], ['accent', 'paper', 'Accent text on the page'], ['accent', 'accent-soft', 'Accent text on its tint'], ['accent-ink', 'accent', 'Button label on the accent']];

/** Fills the keys a set leaves out from the built-in set of the same mode, so a file can change only a few colours. */
export function checkSet(set: ColourSet, base: Record<ThemeKey, string>, label: string): string | null {
  for (const [k, v] of Object.entries(set)) { if (!(THEME_KEYS as readonly string[]).includes(k)) return `${label}: “${k}” is not a colour this app lets you change.`; if (typeof v !== 'string' || !HEX.test(v)) return `${label}: “${k}” must be a colour like #1B1740.`; }
  const all = { ...base, ...set } as Record<ThemeKey, string>;
  for (const [a, b, what] of PAIRS) { const c = contrast(all[a], all[b]); if (c < 4.5) return `${label}: ${what} would be too hard to read (contrast ${c.toFixed(1)}, needs 4.5). Change “${a}” or “${b}”.`; }
  return null;
}
export function parseTheme(text: string, base: { light: Record<ThemeKey, string>; dark: Record<ThemeKey, string> }): { theme: ThemeFile } | { error: string } {
  if (text.length > 20_000) return { error: 'That file is too large for a theme.' };
  let j: unknown; try { j = JSON.parse(text); } catch { return { error: 'That is not a theme file (it is not valid JSON).' }; }
  const o = j as Partial<ThemeFile>; if (!o || typeof o !== 'object' || o.marginaliaTheme !== 1) return { error: 'That is not a Marginalia theme file ("marginaliaTheme": 1 is missing).' };
  if (!o.light && !o.dark) return { error: 'The theme needs a "light" or a "dark" set of colours.' };
  for (const mode of ['light', 'dark'] as const) { const s = o[mode]; if (s === undefined) continue; if (!s || typeof s !== 'object' || Array.isArray(s)) return { error: `"${mode}" must be an object of colours.` }; const e = checkSet(s, base[mode], mode === 'light' ? 'Light' : 'Dark'); if (e) return { error: e }; }
  return { theme: { marginaliaTheme: 1, name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : 'My theme', ...(o.light ? { light: o.light } : {}), ...(o.dark ? { dark: o.dark } : {}) } };
}
export function themeCss(t: ThemeFile | null): string {
  if (!t) return '';
  const rules = (s: ColourSet) => Object.entries(s).map(([k, v]) => `--${k}:${v}`).join(';');
  const light = t.light ? `:root{${rules(t.light)}}` : ''; const dark = t.dark ? rules(t.dark) : '';
  return `${light}${dark ? `:root[data-theme='dark']{${dark}}@media (prefers-color-scheme: dark){:root:not([data-theme='light']){${dark}}}` : ''}`;
}
/** The built-in colours the checks start from, read from tokens.css values (kept here so the check does not depend on the page). */
export const BUILTIN: { light: Record<ThemeKey, string>; dark: Record<ThemeKey, string> } = {
  light: { paper: '#FFFFFF', surface: '#F6F3FF', 'surface-2': '#ECE6FF', raised: '#FFFFFF', ink: '#1B1740', 'ink-2': '#4A4470', 'ink-3': '#5B557F', line: '#E6E0FA', 'line-strong': '#B3A9E0', accent: '#5B35E8', 'accent-hover': '#4521C7', 'accent-ink': '#FFFFFF', 'accent-soft': '#EDE7FF' },
  dark: { paper: '#15102E', surface: '#1E1842', 'surface-2': '#2A2358', raised: '#2A2358', ink: '#F5F2FF', 'ink-2': '#CFC8F2', 'ink-3': '#B8AFE6', line: '#38307A', 'line-strong': '#5E54AE', accent: '#B49CFF', 'accent-hover': '#CBB9FF', 'accent-ink': '#15102E', 'accent-soft': '#32286F' },
};
