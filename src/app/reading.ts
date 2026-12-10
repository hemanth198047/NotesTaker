import type { CSSProperties } from 'react';
import type { Reading } from '../state/store';

const FONTS: Record<Reading['font'], string> = {
  serif: 'var(--font-read)',
  sans: 'var(--font-ui)',
  mono: 'var(--font-mono)',
};
const WIDTHS: Record<Reading['width'], string> = { narrow: '560px', medium: '720px', wide: '920px' };
const LINE: Record<Reading['spacing'], number> = { tight: 1.5, normal: 1.7, relaxed: 1.95 };

export function readingVars(r: Reading): CSSProperties {
  return { '--read-font': FONTS[r.font], '--read-size': `${r.size / 16}rem`, '--read-width': WIDTHS[r.width], '--read-lh': String(LINE[r.spacing]) } as CSSProperties;
}
