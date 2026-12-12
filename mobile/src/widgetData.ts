/** What the home-screen widget shows (J04): counts and the next reminder, computed on the phone and handed to the widget. No note text is ever put in it. */
import type { Note } from '../../src/domain/types';
import { allTasks } from './study';
import { upcomingReminders, reminderOf } from '../../src/domain/reminders';

export interface WidgetProps { dueToday: number; overdue: number; nextReminder: string; notes: number }
const dayKey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function widgetProps(notes: Note[], now = Date.now()): WidgetProps {
  const live = notes.filter((n) => n.state === 'active'); const rows = allTasks(live, dayKey(now)).filter((r) => !r.task.checked);
  const dueToday = rows.filter((r) => r.group === 'today').length, overdue = rows.filter((r) => r.group === 'overdue').length;
  const next = upcomingReminders(live).find((n) => reminderOf(n)!.at > now);
  const nextReminder = next ? new Date(reminderOf(next)!.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  return { dueToday, overdue, nextReminder, notes: live.length };
}
