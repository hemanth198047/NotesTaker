/** Palette for note colours and tag colours. Colour is never the only signal: every swatch has a name that is also announced. */
export interface Swatch { id: string; name: string; light: string; dark: string }

export const SWATCHES: Swatch[] = [
  { id: 'red', name: 'Red', light: '#B42318', dark: '#F97066' },
  { id: 'orange', name: 'Orange', light: '#B03D0A', dark: '#F59E5B' },
  { id: 'yellow', name: 'Yellow', light: '#7D5500', dark: '#E8C547' },
  { id: 'green', name: 'Green', light: '#1A6B43', dark: '#5FD39A' },
  { id: 'blue', name: 'Blue', light: '#1D5FA8', dark: '#7DB4F2' },
  { id: 'purple', name: 'Purple', light: '#6D3FA0', dark: '#B99AE6' },
  { id: 'grey', name: 'Grey', light: '#5A6275', dark: '#A9B0C0' },
];

export const isSwatchId = (v: unknown): v is string => typeof v === 'string' && SWATCHES.some((s) => s.id === v);
export const swatchById = (id: string | null | undefined) => SWATCHES.find((s) => s.id === id);

/** Icons a tag may use. Names map to the app's icon set. */
export const TAG_ICONS = ['tag', 'star', 'book', 'pin', 'folder', 'check', 'info', 'alert'] as const;
export type TagIcon = (typeof TAG_ICONS)[number];
export interface TagStyle { color: string | null; icon: TagIcon | null }

export function cleanTagStyles(raw: unknown): Record<string, TagStyle> {
  const out: Record<string, TagStyle> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const o = v as { color?: unknown; icon?: unknown } | null;
    const color = isSwatchId(o?.color) ? (o!.color as string) : null;
    const icon = (TAG_ICONS as readonly unknown[]).includes(o?.icon) ? (o!.icon as TagIcon) : null;
    if (color || icon) out[k] = { color, icon };
  }
  return out;
}
