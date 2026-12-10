import type { Note, Notebook } from '../domain/types';
import { descendantIds } from '../domain/notebooks';
import { allCards } from './cardsCache';
import type { Card } from '../domain/cards';

/** A notebook together with everything nested inside it. */
export function courseNotebookIds(id: string, notebooks: Notebook[]): Set<string> {
  return new Set([id, ...descendantIds(id, notebooks.filter((b) => b.state === 'active'))]);
}
export function courseNotes(id: string, notes: Note[], notebooks: Notebook[]): Note[] {
  const ids = courseNotebookIds(id, notebooks);
  return notes.filter((n) => n.state === 'active' && n.notebookId !== null && ids.has(n.notebookId));
}
export const courseCards = (id: string, notes: Note[], notebooks: Notebook[]): Card[] => allCards(courseNotes(id, notes, notebooks));
