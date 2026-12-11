// Custom accent colour (J07, themes): one hue in, a full set of tokens out, with the colour chosen so every text pair keeps WCAG AA contrast.
export const ACCENTS: { id: string; label: string; hue: number | null }[] = [
  { id: 'violet', label: 'Violet', hue: null }, { id: 'ocean', label: 'Ocean', hue: 205 }, { id: 'forest', label: 'Forest', hue: 150 },
  { id: 'rose', label: 'Rose', hue: 340 }, { id: 'amber', label: 'Amber', hue: 28 }, { id: 'teal', label: 'Teal', hue: 178 },
];

export function hsl(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12; const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => { const v = l / 100 - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))); return Math.round(255 * v).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}
export const luminance = (hex: string): number => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a: string, b: string): number => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export const PAPER = { light: '#FFFFFF', dark: '#15102E' };
const INK = { light: '#FFFFFF', dark: '#15102E' };
export interface AccentSet { accent: string; hover: string; ink: string; soft: string; sideA: string; sideB: string; sideC: string }

/** The tokens for one hue in one theme. Lightness is searched until accent text on the page and on its own soft background, and the label on the accent, all reach 4.5:1. */
export function accentFor(hue: number, theme: 'light' | 'dark'): AccentSet {
  const h = ((Math.round(hue) % 360) + 360) % 360;
  const soft = theme === 'light' ? hsl(h, 100, 94) : hsl(h, 40, 22);
  const ink = INK[theme];
  let accent = hsl(h, 75, theme === 'light' ? 50 : 75);
  for (let i = 0; i < 70; i++) {
    const l = theme === 'light' ? 50 - i * 0.5 : 75 + i * 0.3;
    accent = hsl(h, theme === 'light' ? 75 : 85, l);
    if (contrast(accent, PAPER[theme]) >= 4.6 && contrast(accent, soft) >= 4.6 && contrast(accent, ink) >= 4.6) break;
  }
  // the hover colour must pass the same tests, so it moves only in the direction that helps: darker on light, lighter on dark
  let hover = accent;
  for (const step of [10, 8, 6, 4, 2, 0]) { const hh = hsl(h, 80, theme === 'light' ? Math.max(8, lightnessOf(accent) - step) : Math.min(96, lightnessOf(accent) + step)); if (contrast(hh, ink) >= 4.6) { hover = hh; break; } }
  // the sidebar carries white text, so every stop of its gradient is darkened until white reads on it
  const dark = (hh: number, sat: number, l: number) => { let c = hsl(hh, sat, l); while (l > 8 && contrast('#FFFFFF', c) < 4.6) { l -= 1; c = hsl(hh, sat, l); } return c; };
  return { accent, hover, ink, soft, sideA: dark(h, 70, 22), sideB: dark(h, 65, 30), sideC: dark((h + 30) % 360, 55, 33) };
}
function lightnessOf(hex: string): number { const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255; return ((Math.max(r, g, b) + Math.min(r, g, b)) / 2) * 100; }

/** The CSS that applies a hue, for both themes and for the system dark setting. `null` removes it. */
export function accentCss(hue: number | null): string {
  if (hue === null || !Number.isFinite(hue)) return '';
  const rules = (a: AccentSet) => `--accent:${a.accent};--accent-hover:${a.hover};--accent-ink:${a.ink};--accent-soft:${a.soft};--grad:linear-gradient(135deg,${a.accent} 0%,${a.sideC} 100%);--side-bg:linear-gradient(175deg,${a.sideA} 0%,${a.sideB} 55%,${a.sideC} 100%);--glow:0 6px 18px ${a.accent}59;`;
  const l = rules(accentFor(hue, 'light')); const d = rules(accentFor(hue, 'dark'));
  return `:root{${l}}:root[data-theme='dark']{${d}}@media (prefers-color-scheme: dark){:root:not([data-theme='light']){${d}}}`;
}
