import type { Note } from '../domain/types';
import { extractTasks, type Task } from '../domain/tasks';

const cache = new WeakMap<object, Task[]>();
/** Tasks of a note, remembered per document object so unchanged notes are not scanned again on every keystroke elsewhere. */
export function tasksOf(n: Note): Task[] {
  let t = cache.get(n.doc);
  if (!t) { t = extractTasks(n.doc); cache.set(n.doc, t); }
  return t;
}
