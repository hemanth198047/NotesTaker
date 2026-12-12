/** Tag colours and icons on the phone (C13). Stored in the phone's own settings under `prefs.tagStyles`, same shape as the web app. Not synced: the web app doesn't sync settings either. */
import { cleanTagStyles, SWATCHES, TAG_ICONS, type TagIcon, type TagStyle } from '../../src/domain/colors';
import type { Repo } from '../../src/data/repo';

export const ICON_GLYPH: Record<TagIcon, string> = { tag: '#', star: '★', book: '▤', pin: '◉', folder: '▣', check: '✓', info: 'ⓘ', alert: '!' };
export const ICON_NAME: Record<TagIcon, string> = { tag: 'Tag', star: 'Star', book: 'Book', pin: 'Pin', folder: 'Folder', check: 'Tick', info: 'Info', alert: 'Alert' };
export { SWATCHES, TAG_ICONS };
export const swatchHex = (id: string | null, dark: boolean): string | null => { const s = SWATCHES.find((x) => x.id === id); return s ? (dark ? s.dark : s.light) : null; };
/** The glyph shown before a tag: its icon, or "#". A colour never stands alone. */
export const glyphFor = (st?: TagStyle) => ICON_GLYPH[st?.icon ?? 'tag'];
export function withStyle(all: Record<string, TagStyle>, path: string, st: TagStyle | null): Record<string, TagStyle> {
  const next = { ...all }; if (st && (st.color || st.icon)) next[path] = st; else delete next[path]; return cleanTagStyles(next);
}
/** A renamed tag keeps its look; so does everything under it. */
export function moveStyles(all: Record<string, TagStyle>, from: string, to: string): Record<string, TagStyle> {
  const out: Record<string, TagStyle> = {}; for (const [k, v] of Object.entries(all)) { if (k === from || k.startsWith(`${from}/`)) out[to + k.slice(from.length)] = v; else out[k] = v; } return cleanTagStyles(out);
}
export async function loadStyles(repo: Repo): Promise<Record<string, TagStyle>> { const p = await repo.getSetting<{ tagStyles?: unknown }>('prefs', {}); return cleanTagStyles(p?.tagStyles); }
export async function saveStyles(repo: Repo, styles: Record<string, TagStyle>): Promise<void> { const p = await repo.getSetting<Record<string, unknown>>('prefs', {}); await repo.setSetting('prefs', { ...p, tagStyles: styles }); }
