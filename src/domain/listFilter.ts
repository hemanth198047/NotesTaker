import type { Note, PMNode } from './types';

/** Quick filters above the note list (D02). They narrow what the view already shows; none of them are saved. */
export type ContentKind = 'tasks' | 'images' | 'files' | 'links' | 'code';
export type Age = 'day' | 'week' | 'month' | 'year';
export interface ListFilter { color: string | null; age: Age | null; kind: ContentKind | null }
export const NO_FILTER: ListFilter = { color: null, age: null, kind: null };
export const isFiltering = (f: ListFilter) => !!(f.color || f.age || f.kind);

const AGE_MS: Record<Age, number> = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5, year: 365 * 864e5 };
export const AGE_LABELS: Record<Age, string> = { day: 'Today', week: 'Past week', month: 'Past month', year: 'Past year' };
export const KIND_LABELS: Record<ContentKind, string> = { tasks: 'Checklists', images: 'Pictures', files: 'Files', links: 'Links', code: 'Code' };

function has(n: PMNode, kind: ContentKind): boolean {
  switch (kind) {
    case 'tasks': if (n.type === 'taskList') return true; break;
    case 'images': if (n.type === 'image') return true; break;
    case 'files': if (n.type === 'attachment') return true; break;
    case 'code': if (n.type === 'codeBlock') return true; break;
    case 'links': if (n.marks?.some((m) => m.type === 'link') || n.type === 'wikiLink') return true; break;
  }
  return (n.content ?? []).some((c) => has(c, kind));
}

export function applyFilter(notes: Note[], f: ListFilter, now = Date.now()): Note[] {
  if (!isFiltering(f)) return notes;
  return notes.filter((n) => {
    if (f.color && n.color !== f.color) return false;
    if (f.age && now - n.updatedAt > AGE_MS[f.age]) return false;
    if (f.kind && !n.lock && !has(n.doc, f.kind)) return false;
    if (f.kind && n.lock) return false;
    return true;
  });
}
