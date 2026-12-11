/** Organising tools as plain functions: history snapshots, graph neighbours, quick switcher, bulk actions, canvases. */
import type { Note } from '../../src/domain/types';
import { LinkIndex } from '../../src/domain/links';
import { buildGraph, layout } from '../../src/domain/graph';
import { shouldSnapshot, versionId, versionsToPrune, type Version } from '../../src/domain/versions';
import { cleanCanvas, type Canvas } from '../../src/domain/canvas';
import { displayTitle } from '../../src/domain/notes';
import { touch } from './library';

/** A history entry for the text a note had before the current burst of editing. Null when it is too soon, empty, locked or trashed. */
export function snapshotOf(n: Note, lastAt: number | null, now = Date.now(), force = false): Version | null {
  if (n.lock || n.state === 'trashed' || !n.text.trim()) return null;
  if (!force && !shouldSnapshot(lastAt, now)) return null;
  return { id: versionId(n.id, now), noteId: n.id, savedAt: now, title: n.title, text: n.text, doc: n.doc };
}
export const pruneList = versionsToPrune;
export const RETENTION_CHOICES: { days: number; label: string }[] = [{ days: 30, label: '30 days' }, { days: 365, label: 'One year' }, { days: 0, label: 'Forever' }];

/** The local graph of one note: who it links to and who links to it, nearest first (list-first, as planned for the phone). */
export function neighbours(notes: Note[], centre: string) {
  const ix = new LinkIndex(); ix.rebuild(notes); const by = new Map(notes.map((n) => [n.id, n]));
  const pick = (ids: string[]) => ids.map((i) => by.get(i)).filter((n): n is Note => !!n && n.state !== 'trashed').map((n) => ({ id: n.id, title: displayTitle(n) }));
  return { out: pick(ix.linksFrom(centre)), into: pick(ix.backlinks(centre)) };
}
/** Positions for the visual graph, for screens wide enough to draw it. */
export function graphLayout(notes: Note[], centre: string | null, w: number, h: number, depth = 1) { const ix = new LinkIndex(); ix.rebuild(notes); return layout(buildGraph(notes, ix, centre, depth), w, h); }
export const orphans = (notes: Note[]) => { const ix = new LinkIndex(); ix.rebuild(notes); return notes.filter((n) => n.state === 'active' && !ix.linksFrom(n.id).length && !ix.backlinks(n.id).length); };

export interface Hit { id: string; title: string; hint: string }
/** Quick switcher: title prefix, then word start, then anywhere; recent first within each tier. */
export function switcher(notes: Note[], q: string, limit = 12): Hit[] {
  const live = notes.filter((n) => n.state !== 'trashed').sort((a, b) => b.updatedAt - a.updatedAt); const s = q.trim().toLowerCase();
  if (!s) return live.slice(0, limit).map((n) => ({ id: n.id, title: displayTitle(n), hint: 'Recent' }));
  const tier = (n: Note) => { const t = displayTitle(n).toLowerCase(); return t.startsWith(s) ? 0 : t.split(/\s+/).some((w) => w.startsWith(s)) ? 1 : t.includes(s) ? 2 : n.tags.some((g) => g.toLowerCase().includes(s)) ? 3 : -1; };
  return live.map((n) => ({ n, t: tier(n) })).filter((x) => x.t >= 0).sort((a, b) => a.t - b.t).slice(0, limit).map((x) => ({ id: x.n.id, title: displayTitle(x.n), hint: x.t === 3 ? 'Tag match' : '' }));
}

export type Bulk = { kind: 'trash' } | { kind: 'archive' } | { kind: 'unarchive' } | { kind: 'favorite'; on: boolean } | { kind: 'pin'; on: boolean } | { kind: 'move'; notebookId: string | null } | { kind: 'tag'; tag: string } | { kind: 'untag'; tag: string };
/** One change applied to many notes. Notes that would not change are left out so nothing is rewritten for nothing. */
export function applyBulk(notes: Note[], ids: Set<string>, b: Bulk, device: string, now = Date.now()): Note[] {
  const out: Note[] = [];
  for (const n of notes) {
    if (!ids.has(n.id)) continue; let p: Partial<Note> | null = null;
    switch (b.kind) {
      case 'trash': if (n.state !== 'trashed') p = { state: 'trashed', trashedAt: now }; break;
      case 'archive': if (n.state === 'active') p = { state: 'archived' }; break;
      case 'unarchive': if (n.state === 'archived') p = { state: 'active' }; break;
      case 'favorite': if (n.favorite !== b.on) p = { favorite: b.on }; break;
      case 'pin': if (n.pinned !== b.on) p = { pinned: b.on }; break;
      case 'move': if (n.notebookId !== b.notebookId) p = { notebookId: b.notebookId }; break;
      case 'tag': if (!n.tags.includes(b.tag)) p = { tags: [...n.tags, b.tag] }; break;
      case 'untag': if (n.tags.includes(b.tag)) p = { tags: n.tags.filter((t) => t !== b.tag) }; break;
    }
    if (p) out.push(touch(n, p, device));
  }
  return out;
}

export function loadCanvasList(ids: unknown, read: (id: string) => unknown): Canvas[] { return (Array.isArray(ids) ? ids.slice(0, 200) : []).map((i) => cleanCanvas(read(String(i)))).filter((c): c is Canvas => !!c); }

export type Density = 'comfortable' | 'compact' | 'cards';
export const cleanDensity = (v: unknown): Density => (v === 'compact' || v === 'cards' ? v : 'comfortable');
export interface Reading { font: string; size: number; width: number }
export const FONTS: { label: string; css: string }[] = [{ label: 'System', css: 'system-ui, sans-serif' }, { label: 'Serif', css: 'Georgia, serif' }, { label: 'Mono', css: 'ui-monospace, Menlo, monospace' }];
export const DEFAULT_READING: Reading = { font: FONTS[0].css, size: 17, width: 0 };
export function cleanReading(raw: unknown): Reading { const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Reading>; return { font: FONTS.some((f) => f.css === r.font) ? r.font! : DEFAULT_READING.font, size: typeof r.size === 'number' ? Math.min(28, Math.max(13, Math.round(r.size))) : 17, width: typeof r.width === 'number' ? Math.min(900, Math.max(0, Math.round(r.width))) : 0 }; }
