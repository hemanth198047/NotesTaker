import { describe, expect, it } from 'vitest';
import { applyChoice, readChoice, type Palette } from '../mobile/src/themeMap';

const base: Palette = { bg: '#FFF9F1', card: '#FFFFFF', ink: '#2A1F14', muted: '#6B5A48', accent: '#B8420C', soft: '#F7EBDC', line: '#E8D7C2', onAccent: '#FFFFFF', danger: '#B3261E' };
describe('phone themes (J07)', () => {
  it('no choice keeps the phone palette', () => expect(applyChoice(base, null, 'light')).toEqual(base));
  it('an accent hue changes accent colours only', () => { const p = applyChoice(base, { hue: 205 }, 'light'); expect(p.accent).not.toBe(base.accent); expect(p.bg).toBe(base.bg); expect(p.danger).toBe(base.danger); });
  it('a theme file maps its colours', () => {
    const c = readChoice(JSON.stringify({ file: { marginaliaTheme: 1, name: 'x', light: { paper: '#FFFFFF', ink: '#1B1740', accent: '#5B35E8' } } }));
    const p = applyChoice(base, c, 'light'); expect(p.bg).toBe('#FFFFFF'); expect(p.ink).toBe('#1B1740'); expect(p.accent).toBe('#5B35E8');
  });
  it('a theme with unreadable colours is dropped', () => {
    const c = readChoice(JSON.stringify({ hue: 150, file: { marginaliaTheme: 1, name: 'bad', light: { paper: '#FFFFFF', ink: '#FEFEFE' } } }));
    expect(c?.file).toBeUndefined(); expect(c?.hue).toBe(150);
  });
  it('rubbish storage is ignored', () => { expect(readChoice('{nope')).toBeNull(); expect(readChoice(null)).toBeNull(); });
});
