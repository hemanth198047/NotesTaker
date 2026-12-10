import type { Note } from '../domain/types';
import { compareNotes } from '../domain/notes';
import { tagMatches } from '../domain/tags';
import type { View } from '../app/route';

export function notesForView(notes: Note[], view: View): Note[] {
  const active = (n: Note) => n.state === 'active';
  let out: Note[];
  switch (view.kind) {
    case 'inbox': out = notes.filter((n) => active(n) && n.notebookId === null); break;
    case 'favorites': out = notes.filter((n) => active(n) && n.favorite); break;
    case 'archive': out = notes.filter((n) => n.state === 'archived'); break;
    case 'trash': return notes.filter((n) => n.state === 'trashed').sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
    case 'notebook': out = notes.filter((n) => active(n) && n.notebookId === view.id); break;
    case 'tag': out = notes.filter((n) => active(n) && n.tags.some((t) => tagMatches(t, view.path))); break;
    default: out = notes.filter(active);
  }
  return out.sort(compareNotes);
}

export interface Counts { all: number; inbox: number; favorites: number; archive: number; trash: number; byNotebook: Record<string, number> }

export function countNotes(notes: Note[]): Counts {
  const c: Counts = { all: 0, inbox: 0, favorites: 0, archive: 0, trash: 0, byNotebook: {} };
  for (const n of notes) {
    if (n.state === 'archived') c.archive++;
    else if (n.state === 'trashed') c.trash++;
    else {
      c.all++;
      if (n.notebookId === null) c.inbox++;
      else c.byNotebook[n.notebookId] = (c.byNotebook[n.notebookId] ?? 0) + 1;
      if (n.favorite) c.favorites++;
    }
  }
  return c;
}
