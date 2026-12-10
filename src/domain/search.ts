import MiniSearch from 'minisearch';
import type { Note } from './types';
import { displayTitle } from './notes';

interface IndexDoc { id: string; title: string; text: string; tags: string; files: string }
export interface Hit { id: string; score: number; terms: string[] }
export interface Segment { t: string; m: boolean }

const toDoc = (n: Note, files = ''): IndexDoc => ({ id: n.id, title: displayTitle(n), text: n.text, tags: n.tags.join(' ').replace(/[/-]/g, ' '), files });

export class SearchIndex {
  private ms = new MiniSearch<IndexDoc>({
    fields: ['title', 'text', 'tags', 'files'],
    idField: 'id',
    searchOptions: { boost: { title: 3, tags: 2, files: 0.6 }, prefix: true, fuzzy: 0.2 },
  });

  /** Text found inside each note's attachments (PDF text, OCR), searched along with the note. */
  private files = new Map<string, string>();
  private notes = new Map<string, Note>();

  rebuild(notes: Note[], fileText: Record<string, string> = {}) {
    this.ms.removeAll();
    this.files = new Map(Object.entries(fileText));
    this.notes = new Map(notes.map((n) => [n.id, n]));
    this.ms.addAll(notes.map((n) => toDoc(n, this.files.get(n.id))));
  }

  upsert(note: Note) {
    this.notes.set(note.id, note);
    const d = toDoc(note, this.files.get(note.id));
    if (this.ms.has(note.id)) this.ms.replace(d);
    else this.ms.add(d);
  }

  /** Sets the attachment text for a note and refreshes its entry. */
  setFileText(noteId: string, text: string) {
    if (text) this.files.set(noteId, text); else this.files.delete(noteId);
    const n = this.notes.get(noteId);
    if (n) this.upsert(n);
  }

  remove(id: string) {
    this.notes.delete(id); this.files.delete(id);
    if (this.ms.has(id)) this.ms.discard(id);
  }

  search(query: string): Hit[] {
    const q = query.trim();
    if (!q) return [];
    let res = this.ms.search(q, { combineWith: 'AND' });
    if (!res.length) res = this.ms.search(q, { combineWith: 'OR' });
    return res.map((r) => ({ id: r.id as string, score: r.score, terms: r.terms }));
  }
}

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A short excerpt around the first match, split into plain and highlighted segments (no HTML injection). */
export function makeSnippet(text: string, terms: string[], radius = 70): Segment[] {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return [];
  const wanted = [...new Set(terms.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!wanted.length) return [{ t: flat.slice(0, radius * 2), m: false }];
  const re = new RegExp(wanted.map(reEscape).join('|'), 'gi');
  const first = re.exec(flat);
  if (!first) return [{ t: flat.slice(0, radius * 2), m: false }];
  let start = Math.max(0, first.index - radius);
  let end = Math.min(flat.length, first.index + first[0].length + radius);
  if (start > 0) { const sp = flat.indexOf(' ', start); if (sp !== -1 && sp < first.index) start = sp + 1; }
  if (end < flat.length) { const sp = flat.lastIndexOf(' ', end); if (sp > first.index + first[0].length) end = sp; }
  const slice = flat.slice(start, end);
  const segs: Segment[] = [];
  if (start > 0) segs.push({ t: '…', m: false });
  let last = 0;
  const re2 = new RegExp(wanted.map(reEscape).join('|'), 'gi');
  for (let m = re2.exec(slice); m; m = re2.exec(slice)) {
    if (m.index > last) segs.push({ t: slice.slice(last, m.index), m: false });
    segs.push({ t: m[0], m: true });
    last = m.index + m[0].length;
    if (m[0].length === 0) re2.lastIndex++;
  }
  if (last < slice.length) segs.push({ t: slice.slice(last), m: false });
  if (end < flat.length) segs.push({ t: '…', m: false });
  return segs;
}
