import type { Note, Notebook } from '../domain/types';
import { subtreeIds } from '../domain/notebooks';
import { compareNotes } from '../domain/notes';
import { tagMatches } from '../domain/tags';
import type { View } from '../app/route';

export function notesForView(notes: Note[], view: View, notebooks: Notebook[] = []): Note[] {
  const active = (n: Note) => n.state === 'active';
  let out: Note[];
  switch (view.kind) {
    case 'inbox': out = notes.filter((n) => active(n) && n.notebookId === null); break;
    case 'favorites': out = notes.filter((n) => active(n) && n.favorite); break;
    case 'archive': out = notes.filter((n) => n.state === 'archived'); break;
    case 'trash': return notes.filter((n) => n.state === 'trashed').sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
    case 'notebook': { const ids = subtreeIds(view.id, notebooks); out = notes.filter((n) => active(n) && n.notebookId !== null && ids.has(n.notebookId)); break; }
    case 'tag': out = notes.filter((n) => active(n) && n.tags.some((t) => tagMatches(t, view.path))); break;
    default: out = notes.filter(active);
  }
  return out.sort(compareNotes);
}

/** H05: the workspace chosen in the sidebar. 'all' shows everything; 'mine' only what is not in a shared notebook; a space id only that shared notebook and the sub-notebooks inside it. */
export function inWorkspace(workspace: string | undefined, notebookId: string | null, notebooks: Record<string, Notebook>): boolean {
  if (!workspace || workspace === 'all') return true;
  const space = notebookId ? notebooks[notebookId]?.spaceId ?? '' : '';
  return workspace === 'mine' ? space === '' : space === workspace;
}
export const scopeNotes = (notes: Note[], workspace: string | undefined, notebooks: Notebook[]): Note[] => {
  if (!workspace || workspace === 'all') return notes;
  const by = Object.fromEntries(notebooks.map((b) => [b.id, b]));
  return notes.filter((n) => inWorkspace(workspace, n.notebookId, by));
};
export const scopeNotebooks = (notebooks: Notebook[], workspace: string | undefined): Notebook[] => (!workspace || workspace === 'all' ? notebooks : notebooks.filter((b) => (workspace === 'mine' ? !b.spaceId : b.spaceId === workspace)));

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

/** Notes per notebook including everything in its sub-notebooks. */
export function rolledNotebookCounts(byNotebook: Record<string, number>, notebooks: Notebook[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const b of notebooks) {
    let total = 0;
    for (const id of subtreeIds(b.id, notebooks)) total += byNotebook[id] ?? 0;
    out[b.id] = total;
  }
  return out;
}
