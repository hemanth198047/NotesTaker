import { isSwatchId } from './colors';
import { LIMITS, SCHEMA_VERSION, type Note, type PMNode } from './types';
import { newId } from './ids';
import { normalizeTags } from './tags';
import { syncInlineTags } from './inlineTags';

export class ValidationError extends Error {}

export function emptyDoc(): PMNode {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

/** Plain text of a document, blocks separated by newlines. Used for search and previews. */
export function docToText(doc: PMNode): string {
  const lines: string[] = [];
  const walk = (node: PMNode, line: { s: string }) => {
    if (node.type === 'text') { line.s += node.text ?? ''; return; }
    if (node.type === 'hardBreak') { line.s += '\n'; return; }
    if (node.type === 'mathInline') { line.s += String(node.attrs?.latex ?? ''); return; }
    if (node.type === 'wikiLink') { line.s += String(node.attrs?.title ?? ''); return; }
    if (node.type === 'footnote') { line.s += ` (${String(node.attrs?.text ?? '')}) `; return; }
    if (node.type === 'image') { lines.push(String(node.attrs?.alt ?? '')); return; }
    if (node.type === 'attachment') { lines.push(String(node.attrs?.name ?? '')); return; }
    if (node.type === 'mathBlock') { lines.push(String(node.attrs?.latex ?? '')); return; }
    const isBlock = ['paragraph', 'heading', 'codeBlock', 'horizontalRule', 'detailsSummary'].includes(node.type);
    if (isBlock) {
      const l = { s: '' };
      (node.content ?? []).forEach((c) => walk(c, l));
      lines.push(l.s);
    } else {
      (node.content ?? []).forEach((c) => walk(c, line));
    }
  };
  walk(doc, { s: '' });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** What the list shows when the user left the title empty. */
export function displayTitle(note: Pick<Note, 'title' | 'text'>): string {
  const t = note.title.trim();
  if (t) return t;
  const first = note.text.split('\n').find((l) => l.trim());
  return first ? first.trim().slice(0, 80) : 'Untitled';
}

export function previewText(note: Pick<Note, 'title' | 'text'>, max = 140): string {
  const lines = note.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const skipFirst = !note.title.trim() ? 1 : 0;
  return lines.slice(skipFirst).join(' ').slice(0, max);
}

export function wordCount(text: string): number {
  const m = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return m ? m.length : 0;
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 220));
}

export interface NewNoteInit {
  title?: string;
  doc?: PMNode;
  notebookId?: string | null;
  tags?: string[];
  deviceId: string;
  now?: number;
  properties?: Record<string, unknown>;
}

export function createNote(init: NewNoteInit): Note {
  const now = init.now ?? Date.now();
  const doc = init.doc ?? emptyDoc();
  const synced = syncInlineTags({ doc, tags: normalizeTags(init.tags ?? []), properties: init.properties ?? {} });
  return {
    id: newId(now),
    schemaVersion: SCHEMA_VERSION,
    title: init.title ?? '',
    doc,
    text: docToText(doc),
    notebookId: init.notebookId ?? null,
    tags: synced.tags,
    pinned: false,
    favorite: false,
    state: 'active',
    trashedAt: null,
    color: null,
    properties: synced.properties,
    createdAt: now,
    updatedAt: now,
    rev: 1,
    deviceId: init.deviceId,
  };
}

export function duplicateNote(src: Note, deviceId: string, now = Date.now()): Note {
  const copy = createNote({
    title: src.title ? `${src.title} (copy)` : '',
    doc: structuredClone(src.doc),
    notebookId: src.notebookId,
    tags: src.tags,
    deviceId,
    now,
  });
  return copy;
}

export function validateNote(n: Note): Note {
  if (!n.id || typeof n.id !== 'string') throw new ValidationError('Note is missing an id.');
  if (typeof n.title !== 'string' || n.title.length > LIMITS.title) throw new ValidationError(`Titles can be up to ${LIMITS.title} characters.`);
  if (!n.doc || n.doc.type !== 'doc') throw new ValidationError('Note content is not a document.');
  if (JSON.stringify(n.doc).length > LIMITS.docBytes) throw new ValidationError('This note is too large to save.');
  if (!['active', 'archived', 'trashed'].includes(n.state)) throw new ValidationError('Unknown note state.');
  if (n.color !== null && !isSwatchId(n.color)) throw new ValidationError('Unknown note colour.');
  return n;
}

export function isExpiredTrash(n: Note, days: number, now = Date.now()): boolean {
  return n.state === 'trashed' && n.trashedAt !== null && now - n.trashedAt > days * 86_400_000;
}

/** Sort: pinned first, then most recently updated. */
export function compareNotes(a: Note, b: Note): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
  return b.updatedAt - a.updatedAt;
}
