/** Time reminders on the phone (G04): the reminder time lives in the note (so it syncs); this schedules a local notification for each upcoming one, so it rings with the app closed and no server. */
import * as Notifications from 'expo-notifications';
import type { Note } from '../../src/domain/types';
import { MAX_SCHEDULED, idFor, toSchedule } from './remindersPlan';

export { MAX_SCHEDULED, idFor, toSchedule };
export async function allowed(): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync(); if (cur.granted) return true; if (!cur.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}
export function setup() { Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) }); }
/** Replaces everything scheduled with what the notes ask for now. Returns how many are scheduled. */
export async function syncReminders(notes: Note[]): Promise<number> {
  if (!(await allowed())) return 0;
  await Notifications.cancelAllScheduledNotificationsAsync();
  const list = toSchedule(notes);
  for (const r of list) await Notifications.scheduleNotificationAsync({ identifier: r.id, content: { title: r.title, body: 'Reminder from Notecary', data: { noteId: r.noteId } }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at) } });
  return list.length;
}
export const onTap = (open: (id: string) => void) => Notifications.addNotificationResponseReceivedListener((r) => { const id = r.notification.request.content.data?.noteId; if (typeof id === 'string') open(id); });
