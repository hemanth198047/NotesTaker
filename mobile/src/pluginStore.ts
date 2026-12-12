/** Installed plugins on this phone (J07): a list kept in the phone's settings. Pure functions, so they can be tested. */
import { parsePlugin, type InstalledPlugin } from '../../src/plugins/manifest';

export function install(list: InstalledPlugin[], text: string, now = Date.now()): { list: InstalledPlugin[]; name: string } | { error: string } {
  const r = parsePlugin(text); if ('error' in r) return r;
  if (list.length >= 20 && !list.some((p) => p.id === r.plugin.id)) return { error: 'That is enough plugins: remove one first.' };
  const next = [...list.filter((p) => p.id !== r.plugin.id), { ...r.plugin, enabled: false, addedAt: now }]; // new plugins start switched off until the person has read what they may do
  return { list: next, name: r.plugin.name };
}
export const setEnabled = (list: InstalledPlugin[], id: string, on: boolean): InstalledPlugin[] => list.map((p) => (p.id === id ? { ...p, enabled: on } : p));
export const remove = (list: InstalledPlugin[], id: string): InstalledPlugin[] => list.filter((p) => p.id !== id);
