import { describe, expect, it } from 'vitest';
import { withStyle, moveStyles, glyphFor, swatchHex, ICON_GLYPH } from '../mobile/src/tagStyle';
import { TAG_ICONS } from '../src/domain/colors';
describe('phone tag styles', () => {
  it('sets, changes and clears a style, ignoring unknown colours', () => {
    let s = withStyle({}, 'bio', { color: 'red', icon: 'star' }); expect(s.bio).toEqual({ color: 'red', icon: 'star' });
    s = withStyle(s, 'bio', { color: null, icon: 'star' }); expect(s.bio).toEqual({ color: null, icon: 'star' }); s = withStyle(s, 'bio', { color: null, icon: null }); expect(s.bio).toBeUndefined();
    expect(withStyle({}, 'x', { color: 'not-a-colour', icon: null }).x).toBeUndefined();
  });
  it('a renamed tag and its children keep their look', () => {
    const s = moveStyles({ 'sci/bio': { color: 'red', icon: null }, 'sci/bio/cells': { color: null, icon: 'book' }, other: { color: 'blue', icon: null } }, 'sci/bio', 'life/bio');
    expect(Object.keys(s).sort()).toEqual(['life/bio', 'life/bio/cells', 'other']);
  });
  it('shows a glyph for every icon, and "#" by default; colours differ by theme', () => {
    expect(glyphFor()).toBe('#'); for (const ic of TAG_ICONS) expect(ICON_GLYPH[ic].length).toBeGreaterThan(0); expect(swatchHex('red', true)).not.toBe(swatchHex('red', false)); expect(swatchHex(null, false)).toBeNull();
  });
});
