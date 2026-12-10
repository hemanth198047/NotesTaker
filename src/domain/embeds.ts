import type { Note, Notebook, PMNode } from './types';
import { findBlock, isBlockId } from './blockIds';
import { NOTE_ID_RE } from './links';
import { blocksToHtml } from './html';
import { parseFilterText, matchFilter, fieldsOf, type PropDef } from './props';
import { subtreeIds } from './notebooks';
import { tagMatches } from './tags';

/** An embedded block (C08): shows another note's block live. `title` and `text` are the last text seen, for export and for when the source is gone. */
export interface EmbedAttrs { noteId: string; blockId: string; title: string; text: string }
export const MAX_QUERY = 300;

export function cleanEmbedAttrs(a: unknown): EmbedAttrs | null {
  const r = (a && typeof a === 'object' ? a : {}) as Partial<EmbedAttrs>;
  if (typeof r.noteId !== 'string' || !NOTE_ID_RE.test(r.noteId) || !isBlockId(r.blockId)) return null;
  return { noteId: r.noteId, blockId: r.blockId, title: typeof r.title === 'string' ? r.title.slice(0, 300) : '', text: typeof r.text === 'string' ? r.text.slice(0, 1000) : '' };
}

const textOf = (n: PMNode): string => (typeof n.text === 'string' ? n.text : (n.content ?? []).map(textOf).join(n.type === 'listItem' || n.type === 'taskItem' || n.type === 'blockquote' ? '\n' : ''));
export const blockText = (n: PMNode) => textOf(n).trim();

export type EmbedState =
  | { state: 'ok'; html: string; text: string; title: string }
  | { state: 'note-missing' | 'note-trashed' | 'block-missing' | 'self'; text: string; title: string };

/** Looks up what an embed should show. `hostId` is the note holding the embed, so a note cannot embed a block of itself that contains the embed. */
export function resolveEmbed(notes: Record<string, Note>, a: EmbedAttrs, hostId?: string): EmbedState {
  const n = notes[a.noteId];
  if (!n) return { state: 'note-missing', text: a.text, title: a.title };
  if (n.state === 'trashed') return { state: 'note-trashed', text: a.text, title: n.title || a.title };
  const b = findBlock(n.doc as never, a.blockId) as PMNode | null;
  if (!b) return { state: 'block-missing', text: a.text, title: n.title || a.title };
  if (hostId && n.id === hostId && containsEmbed(b)) return { state: 'self', text: a.text, title: n.title };
  // Nested embeds inside the shown block are not expanded, which is also what stops A -> B -> A from looping.
  const shown = stripEmbeds(b);
  const wrap: PMNode = shown.type === 'listItem' ? { type: 'bulletList', content: [shown] } : shown.type === 'taskItem' ? { type: 'taskList', content: [shown] } : shown;
  return { state: 'ok', html: blocksToHtml([wrap]), text: blockText(b), title: n.title };
}
const containsEmbed = (n: PMNode): boolean => n.type === 'blockEmbed' || (n.content ?? []).some(containsEmbed);
function stripEmbeds(n: PMNode): PMNode {
  if (!n.content) return n;
  const content = n.content.map((c) => (c.type === 'blockEmbed' ? { type: 'paragraph', content: [{ type: 'text', text: '(embedded block)' }] } : stripEmbeds(c)));
  return { ...n, content };
}

/**
 * Embedded query (D07). Words match titles and text; `name=value` style filters match properties;
 * `tag:x` needs a tag, `notebook:Name` limits to a notebook and its sub-notebooks. Active notes only, never the note that holds the query.
 */
export function runEmbedQuery(notes: Note[], notebooks: Notebook[], defs: PropDef[], q: string, hostId?: string, limit = 50): Note[] {
  const tags: string[] = []; const books: string[] = [];
  const rest = q.replace(/(?:^|\s)(tag|notebook):("[^"]*"|\S+)/gi, (_m, k: string, v: string) => { (k.toLowerCase() === 'tag' ? tags : books).push(v.replace(/"/g, '')); return ' '; });
  const { filters, words } = parseFilterText(rest, defs);
  let allowed: Set<string> | null = null;
  if (books.length) { allowed = new Set(); for (const name of books) for (const b of notebooks) if (b.state === 'active' && b.name.toLowerCase() === name.toLowerCase()) subtreeIds(b.id, notebooks).forEach((i) => allowed!.add(i)); }
  const out = notes.filter((n) => {
    if (n.state !== 'active' || n.id === hostId) return false;
    if (allowed && !(n.notebookId && allowed.has(n.notebookId))) return false;
    if (!tags.every((t) => n.tags.some((x) => tagMatches(x, t)))) return false;
    const f = fieldsOf(n);
    if (!filters.every((x) => matchFilter(x, f[x.def.id]))) return false;
    const hay = `${n.title} ${n.text}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  out.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  return out.slice(0, limit);
}
