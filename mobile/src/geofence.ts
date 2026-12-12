/** The native side of place reminders: watches the chosen places in the background and posts a notification on arrival. Needs a development build and "always" location permission. */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import type { Note } from '../../src/domain/types';
import { regionsFor } from './geo';

export const TASK = 'notecary-geofence';
let titles: Record<string, string> = {};
// The task must be defined when the app starts, even if it was woken by a place event.
TaskManager.defineTask(TASK, async ({ data, error }: TaskManager.TaskManagerTaskBody<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>) => {
  if (error || !data || data.eventType !== Location.GeofencingEventType.Enter) return;
  const id = data.region.identifier ?? ''; const name = data.region.identifier ? titles[id] : '';
  await Notifications.scheduleNotificationAsync({ content: { title: name || 'A note for this place', body: 'You have arrived. Reminder from Notecary', data: { noteId: id } }, trigger: null });
});
export type GeoResult = 'ok' | 'none' | 'denied-foreground' | 'denied-background' | 'unavailable';
/** Starts watching the places in these notes (and stops when there are none). */
export async function syncGeofences(notes: Note[], ask = false): Promise<GeoResult> {
  const regions = regionsFor(notes);
  if (!regions.length) { if (await Location.hasStartedGeofencingAsync(TASK).catch(() => false)) await Location.stopGeofencingAsync(TASK); return 'none'; }
  if (!(await Location.isBackgroundLocationAvailableAsync().catch(() => false))) return 'unavailable';
  let fg = await Location.getForegroundPermissionsAsync(); if (!fg.granted && ask) fg = await Location.requestForegroundPermissionsAsync(); if (!fg.granted) return 'denied-foreground';
  let bg = await Location.getBackgroundPermissionsAsync(); if (!bg.granted && ask) bg = await Location.requestBackgroundPermissionsAsync(); if (!bg.granted) return 'denied-background';
  titles = Object.fromEntries(regions.map((r) => [r.identifier, r.title]));
  await Location.startGeofencingAsync(TASK, regions.map((r) => ({ identifier: r.identifier, latitude: r.latitude, longitude: r.longitude, radius: r.radius, notifyOnEnter: true, notifyOnExit: false })));
  return 'ok';
}
