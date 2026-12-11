/**
 * The phone's note and notebook operations, as plain functions: they take what is stored and return exactly what should be saved.
 * No screens in here, so the rules are tested in Node. They follow the web app's rules (limits, nesting depth, what happens to
 * notes when a notebook is deleted) by calling the same domain code.
 */
import type { Note, Notebook, PMNode } from '../../src/domain/types';
import { docToText, validateNote, duplicateNote } from '../../src/domain/notes';
import { syncInlineTags } from '../../src/domain/inlineTags';
import { canMoveNotebook, depthOf, MAX_NOTEBOOK_DEPTH } from '../../src/domain/notebooks';
import { normalizeTags, renameTagIn, removeTagIn } from '../../src/domain/tags';
import { LinkIndex, findMentions } from '../../src/domain/links';
import { runQuery, emptyQuery, type SavedQuery } from '../../src/domain/queries';
import type { SearchIndex } from '../../src/domain/search';
import { newId } from '../../src/domain/ids';

export const touch = (n: Note, patch: Partial<Note>, deviceId: string, now = Date.now()): Note => ({ ...n, ...patch, updatedAt: now, rev: n.rev + 1, deviceId });

/** A body edit: text and inline #tags are refreshed from the document, exactly as on the web. Throws the web app's own message when a limit is hit. */
export function withDoc(n: Note, doc: PMNode, deviceId: string, title?: string): Note {
  const s = syncInlineTags({ doc, tags: n.tags, properties: n.properties });
  const next = touch(n, { doc, text: docToText(doc), tags: s.tags, properties: s.properties, ...(title !== undefined ? { title: title.slice(0, 300) } : {}) }, deviceId);
  return validateNote(next);
}
export const withTags = (n: Note, tags: string[], deviceId: string) => touch(n, { tags: normalizeTags(tags) }, deviceId);
export const inNotebook = (n: Note, notebookId: string | null, deviceId: string) => touch(n, { notebookId }, deviceId);

export type Plan<T> = ({ ok: true } & T) | { ok: false; reason: string };

export function planSaveNotebook(existing: Notebook | null, name: string, hue: number, parentId: string | null | undefined, all: Notebook[], now = Date.now()): Plan<{ notebook: Notebook }> {
  const clean = name.trim().slice(0, 80);
  if (!clean) return { ok: false, reason: 'Give the notebook a name.' };
  let parent = parentId === undefined ? (existing?.parentId ?? null) : parentId;
  if (existing && parent !== existing.parentId) { const c = canMoveNotebook(existing.id, parent, all); if (!c.ok) return { ok: false, reason: c.reason }; }
  else if (!existing && parent && depthOf(parent, all) >= MAX_NOTEBOOK_DEPTH) return { ok: false, reason: `Notebooks can be nested ${MAX_NOTEBOOK_DEPTH} levels deep at most.` };
  if (parent && !all.some((b) => b.id === parent)) parent = null;
  const pSpace = parent ? all.find((b) => b.id === parent)?.spaceId : undefined;
  const base: Notebook = existing
    ? { ...existing, name: clean, hue, parentId: parent, updatedAt: now }
    : { id: newId(now), name: clean, emoji: null, hue, parentId: parent, sort: all.length, examDate: null, createdAt: now, updatedAt: now, state: 'active' };
  return { ok: true, notebook: pSpace && base.spaceId !== pSpace ? { ...base, spaceId: pSpace } : base };
}

/** Deleting a notebook never deletes notes: its notes and sub-notebooks move up one level. A shared notebook must be unshared first. */
export function planDeleteNotebook(id: string, notebooks: Notebook[], notes: Note[], deviceId: string, now = Date.now()): Plan<{ deleteId: string; notebooks: Notebook[]; notes: Note[]; moved: number }> {
  const nb = notebooks.find((b) => b.id === id);
  if (!nb) return { ok: false, reason: 'That notebook is already gone.' };
  if (nb.spaceId) return { ok: false, reason: 'This notebook is shared. Stop sharing it (or leave it) on the web app first.' };
  const moved = notes.filter((n) => n.notebookId === id).map((n) => touch(n, { notebookId: nb.parentId }, deviceId, now));
  const kids = notebooks.filter((b) => b.parentId === id).map((b) => ({ ...b, parentId: nb.parentId, updatedAt: now }));
  return { ok: true, deleteId: id, notebooks: kids, notes: moved, moved: moved.length };
}

/** Tags are just strings on notes, so renaming or removing one rewrites every note that uses it (and what is under it). */
export function planRenameTag(notes: Note[], from: string, to: string, deviceId: string): Note[] {
  return notes.filter((n) => n.tags.some((t) => t === from || t.startsWith(from + '/'))).map((n) => touch(n, { tags: renameTagIn(n.tags, from, to) }, deviceId));
}
export function planRemoveTag(notes: Note[], path: string, deviceId: string): Note[] {
  return notes.filter((n) => n.tags.some((t) => t === path || t.startsWith(path + '/'))).map((n) => touch(n, { tags: removeTagIn(n.tags, path) }, deviceId));
}

export const copyOf = (n: Note, deviceId: string): Note => duplicateNote(n, deviceId);

/** Notes that link here, notes this one links to, and notes that mention its title in plain text without linking. */
export function related(id: string, notes: Note[]): { backlinks: Note[]; outgoing: Note[]; mentions: Note[] } {
  const idx = new LinkIndex(); idx.rebuild(notes); const by = new Map(notes.map((n) => [n.id, n])); const me = by.get(id);
  const pick = (ids: string[]) => ids.map((i) => by.get(i)).filter((n): n is Note => !!n && n.state !== 'trashed');
  const back = idx.backlinks(id);
  return { backlinks: pick(back), outgoing: pick(idx.linksFrom(id)), mentions: me ? pick(findMentions(id, me.title, notes, back)) : [] };
}

/** What a list shows: everything in a notebook folder (and its sub-notebooks), a tag, a smart folder, favourites, archive, trash, or a search. */
export type Filter = { kind: 'all' } | { kind: 'favorites' } | { kind: 'archive' } | { kind: 'trash' } | { kind: 'notebook'; id: string } | { kind: 'tag'; path: string } | { kind: 'smart'; id: string } | { kind: 'search'; q: string };
export function listFor(f: Filter, notes: Note[], notebooks: Notebook[], saved: SavedQuery[], index: SearchIndex): Note[] {
  const order = (xs: Note[]) => xs.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  switch (f.kind) {
    case 'all': return order(notes.filter((n) => n.state === 'active'));
    case 'favorites': return order(notes.filter((n) => n.state === 'active' && n.favorite));
    case 'archive': return order(notes.filter((n) => n.state === 'archived'));
    case 'trash': return notes.filter((n) => n.state === 'trashed').sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
    case 'notebook': return runQuery(notes, notebooks, { ...emptyQuery(), notebookId: f.id }, null);
    case 'tag': return order(notes.filter((n) => n.state === 'active' && n.tags.some((t) => t === f.path || t.startsWith(f.path + '/'))));
    case 'smart': { const q = saved.find((s) => s.id === f.id); if (!q) return []; const hits = q.query.text.trim() ? new Set(index.search(q.query.text).map((h) => h.id)) : null; return runQuery(notes, notebooks, q.query, hits); }
    case 'search': { const by = new Map(notes.map((n) => [n.id, n])); return index.search(f.q).map((h) => by.get(h.id)).filter((n): n is Note => !!n && n.state !== 'trashed'); }
  }
}
