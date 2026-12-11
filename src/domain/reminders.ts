// Reminders (G04): a time stored in the note's properties, so it syncs with the note and needs no new table.
import type { Note } from './types';

export const reminderOf = (n: Pick<Note, 'properties'>): { at: number; done: boolean } | null => {
  const at = n.properties?.remindAt;
  return typeof at === 'number' && Number.isFinite(at) ? { at, done: n.properties?.remindedAt === at } : null;
};
/** New properties with the reminder set (or removed when `at` is null). */
export function withReminder(n: Pick<Note, 'properties'>, at: number | null): Record<string, unknown> {
  const { remindAt: _a, remindedAt: _b, ...rest } = n.properties ?? {};
  return at === null ? rest : { ...rest, remindAt: at };
}
export const markReminded = (n: Pick<Note, 'properties'>): Record<string, unknown> => ({ ...(n.properties ?? {}), remindedAt: n.properties?.remindAt });
/** Notes whose reminder time has come and that have not been announced yet. Trashed notes stay quiet. */
export const dueReminders = (notes: Note[], now: number): Note[] =>
  notes.filter((n) => n.state !== 'trashed' && (() => { const r = reminderOf(n); return !!r && !r.done && r.at <= now; })()).sort((a, b) => reminderOf(a)!.at - reminderOf(b)!.at);
export const upcomingReminders = (notes: Note[]): Note[] =>
  notes.filter((n) => n.state !== 'trashed' && !!reminderOf(n) && !reminderOf(n)!.done).sort((a, b) => reminderOf(a)!.at - reminderOf(b)!.at);

/** Quick choices for the picker, in local time. */
export function presetTimes(now: number): { label: string; at: number }[] {
  const d = new Date(now); const at = (days: number, h: number) => { const x = new Date(now); x.setDate(x.getDate() + days); x.setHours(h, 0, 0, 0); return x.getTime(); };
  const out = [{ label: 'In 1 hour', at: now + 3_600_000 }];
  if (d.getHours() < 18) out.push({ label: 'This evening, 6 pm', at: at(0, 18) });
  out.push({ label: 'Tomorrow, 9 am', at: at(1, 9) });
  const toMonday = ((8 - d.getDay()) % 7) || 7; out.push({ label: 'Next week, Monday 9 am', at: at(toMonday, 9) });
  return out;
}
