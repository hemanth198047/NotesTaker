import type { Note, Notebook } from '../domain/types';
import { runQuery, type SmartQuery } from '../domain/queries';
import { index } from './actions';

/** Runs a saved rule against the live notes, using the search index for its text part. */
export function runSaved(q: SmartQuery, notes: Note[], notebooks: Notebook[]): Note[] {
  const hits = q.text.trim() ? new Set(index.search(q.text).map((h) => h.id)) : null;
  return runQuery(notes, notebooks, q, hits);
}
