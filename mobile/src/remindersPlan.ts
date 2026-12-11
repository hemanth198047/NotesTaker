/** The pure part of phone reminders: which notes to schedule. */
import type { Note } from '../../src/domain/types';
import { reminderOf, upcomingReminders } from '../../src/domain/reminders';
import { displayTitle } from '../../src/domain/notes';

export const MAX_SCHEDULED = 60; // iOS keeps at most 64 pending local notifications
export const idFor = (n: Pick<Note, 'id'>) => `nc-remind-${n.id}`;
/** The ones to schedule: soonest first, future only, capped. Locked notes show no title. */
export function toSchedule(notes: Note[], now = Date.now()): { id: string; at: number; title: string; noteId: string }[] {
  return upcomingReminders(notes).filter((n) => reminderOf(n)!.at > now + 5_000).slice(0, MAX_SCHEDULED).map((n) => ({ id: idFor(n), at: reminderOf(n)!.at, title: n.lock ? 'A locked note' : displayTitle(n) || 'Untitled', noteId: n.id }));
}
