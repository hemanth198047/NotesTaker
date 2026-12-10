import { addDays, dateKey, parseKey } from './dates';

/** Weeks of date keys for a month, Monday first, padded with days of the neighbouring months. */
export function monthGrid(year: number, month0: number): string[][] {
  const first = dateKey(new Date(year, month0, 1, 12));
  const offset = (parseKey(first).getDay() + 6) % 7; // Monday = 0
  const start = addDays(first, -offset);
  const last = new Date(year, month0 + 1, 0).getDate();
  const weeks = Math.ceil((offset + last) / 7);
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(start, w * 7 + d)));
}

export interface DayItems {
  notes: { id: string; title: string; daily: boolean }[];
  tasks: { noteId: string; text: string; checked: boolean }[];
  exams: { notebookId: string; name: string }[];
}
export const emptyDay = (): DayItems => ({ notes: [], tasks: [], exams: [] });
