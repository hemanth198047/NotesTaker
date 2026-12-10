// Checks WCAG contrast of the design tokens. Exit 1 on failure.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const block = (re) => Object.fromEntries([...css.match(re)[1].matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
const themes = { light: block(/:root\s*\{([^}]*)\}/), dark: block(/:root\[data-theme='dark'\]\s*\{([^}]*)\}/) };
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// [foreground, background, minimum]
const pairs = [
  ['ink', 'paper', 4.5], ['ink', 'surface', 4.5], ['ink', 'surface-2', 4.5], ['ink-2', 'paper', 4.5], ['ink-2', 'surface', 4.5], ['ink-2', 'surface-2', 4.5],
  ['ink-3', 'paper', 4.5], ['ink-3', 'surface', 4.5], ['ink-3', 'surface-2', 4.5], ['accent', 'paper', 4.5], ['accent', 'accent-soft', 4.5], ['accent-ink', 'accent', 4.5],
  ['accent-ink', 'accent-hover', 4.5], ['highlight-ink', 'highlight', 4.5], ['danger', 'paper', 4.5], ['ok', 'paper', 4.5], ['focus', 'paper', 3], ['line-strong', 'paper', 1.5],
];
for (const n of ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'grey']) pairs.push([`sw-${n}`, 'paper', 4.5], [`sw-${n}`, 'surface-2', 4.5]);
for (let i = 0; i < 8; i++) pairs.push([`hue-${i}`, 'paper', 3]);
let fail = 0;
for (const [t, v] of Object.entries(themes)) for (const [f, b, min] of pairs) {
  const r = ratio(v[f], v[b]); const pass = r >= min; if (!pass) fail++;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${t.padEnd(5)} ${f} on ${b}: ${r.toFixed(2)} (min ${min})`);
}
console.log(fail ? `${fail} failing pair(s)` : 'All pairs pass');
process.exit(fail ? 1 : 0);
