/** Turns the web app's theme settings (accent hue or a theme file) into the phone's palette (J07). No phone libraries here, so Node tests can run it. */
import { accentFor } from '../../src/domain/accent';
import { BUILTIN, parseTheme, type ColourSet, type ThemeFile } from '../../src/domain/themeFile';

export interface Palette { bg: string; card: string; ink: string; muted: string; accent: string; soft: string; line: string; onAccent: string; danger: string }
export interface ThemeChoice { hue?: number | null; file?: ThemeFile | null }

/** The phone's own light/dark colours are the starting point; a choice changes only what it names. */
export function applyChoice(base: Palette, choice: ThemeChoice | null, mode: 'light' | 'dark'): Palette {
  if (!choice) return base; const p = { ...base };
  if (typeof choice.hue === 'number') { const a = accentFor(choice.hue, mode); p.accent = a.accent; p.onAccent = a.ink; p.soft = a.soft; }
  const set: ColourSet | undefined = choice.file?.[mode];
  if (set) {
    if (set.paper) p.bg = set.paper; if (set.surface) p.soft = set.surface; if (set.raised) p.card = set.raised; if (set.ink) p.ink = set.ink; if (set['ink-2']) p.muted = set['ink-2'];
    if (set.line) p.line = set.line; if (set.accent) p.accent = set.accent; if (set['accent-ink']) p.onAccent = set['accent-ink']; if (set['accent-soft'] && !set.surface) p.soft = set['accent-soft'];
  }
  return p;
}
export function readChoice(raw: string | null): ThemeChoice | null {
  if (!raw) return null; try { const j = JSON.parse(raw) as ThemeChoice; if (j.file) { const r = parseTheme(JSON.stringify(j.file), BUILTIN); if ('error' in r) return j.hue != null ? { hue: j.hue } : null; return { hue: j.hue ?? null, file: r.theme }; } return { hue: typeof j.hue === 'number' ? j.hue : null }; } catch { return null; }
}
