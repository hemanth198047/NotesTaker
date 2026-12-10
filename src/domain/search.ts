import MiniSearch from 'minisearch';
import type { Note } from './types';
import { displayTitle } from './notes';

interface IndexDoc { id: string; title: string; text: string; tags: string }
export interface Hit { id: string; score: number; terms: string[] }
export interface Segment { t: string; m: boolean }

const toDoc = (n: Note): IndexDoc => ({ id: n.id, title: displayTitle(n), text: n.text, tags: n.tags.join(' ').replace(/[/-]/g, ' ') });

export class SearchIndex {
  private ms = new MiniSearch<IndexDoc>({
    fields: ['title', 'text', 'tags'],
    idField: 'id',
    searchOptions: { boost: { title: 3, tags: 2 }, prefix: true, fuzzy: 0.2 },
  });

  rebuild(notes: Note[]) {
    this.ms.removeAll();
    this.ms.addAll(notes.map(toDoc));
  }

  upsert(note: Note) {
    if (this.ms.has(note.id)) this.ms.replace(toDoc(note));
    else this.ms.add(toDoc(note));
  }

  remove(id: string) {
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
