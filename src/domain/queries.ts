import type { Note, Notebook } from './types';
import { tagMatches, normalizeTags } from './tags';
import { subtreeIds } from './notebooks';
import { isSwatchId } from './colors';

export type QueryState = 'active' | 'archived' | 'any';

/** A rule a note must satisfy. Every filled-in part has to match. */
export interface SmartQuery {
  text: string;
  tags: string[];
  notebookId: string | null;
  state: QueryState;
  pinned: boolean;
  favorite: boolean;
  color: string | null;
  /** Edited within the last N days; null means any time. */
  updatedWithinDays: number | null;
}

export interface SavedQuery { id: string; name: string; kind: 'smart' | 'search'; query: SmartQuery; createdAt: number }

export const emptyQuery = (): SmartQuery => ({ text: '', tags: [], notebookId: null, state: 'active', pinned: false, favorite: false, color: null, updatedWithinDays: null });

export function cleanQuery(raw: unknown): SmartQuery {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<SmartQuery>;
  const days = Number(r.updatedWithinDays);
  return {
    text: typeof r.text === 'string' ? r.text.slice(0, 200) : '',
    tags: normalizeTags(Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string') : []),
    notebookId: typeof r.notebookId === 'string' ? r.notebookId : null,
    state: r.state === 'archived' || r.state === 'any' ? r.state : 'active',
    pinned: r.pinned === true,
    favorite: r.favorite === true,
    color: isSwatchId(r.color) ? r.color : null,
    updatedWithinDays: Number.isFinite(days) && days > 0 ? Math.min(3650, Math.round(days)) : null,
  };
}

export function cleanSavedQueries(raw: unknown): SavedQuery[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedQuery[] = [];
  for (const r of raw as Partial<SavedQuery>[]) {
    if (!r || typeof r.id !== 'string' || !r.id || seen.has(r.id) || typeof r.name !== 'string' || !r.name.trim()) continue;
    seen.add(r.id);
    out.push({ id: r.id, name: r.name.trim().slice(0, 80), kind: r.kind === 'search' ? 'search' : 'smart', query: cleanQuery(r.query), createdAt: Number(r.createdAt) || 0 });
  }
  return out;
}

export const isEmptyQuery = (q: SmartQuery) =>
  !q.text.trim() && !q.tags.length && !q.notebookId && q.state === 'active' && !q.pinned && !q.favorite && !q.color && !q.updatedWithinDays;

/**
 * Notes matching the query, in the app's usual order. `textHits` is the set of ids the search index found for q.text
 * (null when the query has no text), so this module stays independent of the search engine.
 */
export function runQuery(notes: Note[], notebooks: Notebook[], q: SmartQuery, textHits: Set<string> | null, now = Date.now()): Note[] {
  const books = q.notebookId ? subtreeIds(q.notebookId, notebooks) : null;
  const since = q.updatedWithinDays ? now - q.updatedWithinDays * 86_400_000 : null;
  return notes.filter((n) => {
    if (n.state === 'trashed') return false;
    if (q.state === 'active' && n.state !== 'active') return false;
    if (q.state === 'archived' && n.state !== 'archived') return false;
    if (textHits && !textHits.has(n.id)) return false;
    if (q.tags.length && !q.tags.every((t) => n.tags.some((nt) => tagMatches(nt, t)))) return false;
    if (books && (n.notebookId === null || !books.has(n.notebookId))) return false;
    if (q.pinned && !n.pinned) return false;
    if (q.favorite && !n.favorite) return false;
    if (q.color && n.color !== q.color) return false;
    if (since !== null && n.updatedAt < since) return false;
    return true;
  }).sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.updatedAt - a.updatedAt));
}

/** A short plain-language summary of the rule, shown under the folder's name. */
export function describeQuery(q: SmartQuery, notebooks: Notebook[]): string {
  const parts: string[] = [];
  if (q.text.trim()) parts.push(`contains “${q.text.trim()}”`);
  if (q.tags.length) parts.push(`tagged ${q.tags.map((t) => `#${t}`).join(' and ')}`);
  if (q.notebookId) parts.push(`in ${notebooks.find((b) => b.id === q.notebookId)?.name ?? 'a missing notebook'}`);
  if (q.pinned) parts.push('pinned');
  if (q.favorite) parts.push('a favourite');
  if (q.color) parts.push(`coloured ${q.color}`);
  if (q.updatedWithinDays) parts.push(`edited in the last ${q.updatedWithinDays} day${q.updatedWithinDays === 1 ? '' : 's'}`);
  if (q.state === 'archived') parts.push('archived');
  if (q.state === 'any') parts.push('including archived');
  return parts.length ? `Notes ${parts.join(', ')}` : 'All notes';
}
