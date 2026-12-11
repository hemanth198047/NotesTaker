import { useState } from 'react';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, setReminder, setGeoReminder, geoRemindInfo, tools, notifyPermission, openNote } from '../../state/actions';
import { RADII } from '../../domain/geoRemind';
import { placeOf } from '../../domain/place';
import { presetTimes, reminderOf, upcomingReminders } from '../../domain/reminders';

const local = (t: number) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const when = (t: number) => new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });

/** Remind me about a note (G04), and a list of the reminders waiting. */
export function RemindDialog({ id }: { id: string }) {
  const notes = useStore((s) => s.notes); const note = notes[id];
  const cur = note ? reminderOf(note) : null;
  const [custom, setCustom] = useState(local(Date.now() + 3_600_000));
  const perm = notifyPermission();
  const geo = geoRemindInfo(id); const place = note ? placeOf(note) : null; const [radius, setRadius] = useState<number>(250); const [geoMsg, setGeoMsg] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const useHere = () => { setBusy(true); setGeoMsg(null); tools.locate('').then((p) => { setBusy(false); setGeoReminder(id, { lat: p.lat, lon: p.lon, radius, label: place?.label || 'where you are now' }); }, (e: unknown) => { setBusy(false); setGeoMsg(e instanceof Error ? e.message : 'Could not find where you are.'); }); };
  if (!note) return null;
  const upcoming = upcomingReminders(Object.values(notes));
  return (
    <Dialog title="Remind me" size="md" onClose={closeDialog}>
      {cur && !cur.done && <p>Reminder set for <strong>{when(cur.at)}</strong>. <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setReminder(id, null); closeDialog(); }}>Remove it</button></p>}
      <div className="row-gap" role="group" aria-label="Quick choices">
        {presetTimes(Date.now()).map((p) => <button key={p.label} type="button" className="btn btn-secondary btn-sm" onClick={() => { setReminder(id, p.at); closeDialog(); }}>{p.label}</button>)}
      </div>
      <form className="row-gap" onSubmit={(e) => { e.preventDefault(); const t = new Date(custom).getTime(); if (Number.isFinite(t)) { setReminder(id, t); closeDialog(); } }}>
        <label className="label" htmlFor="remind-at">Pick a time</label>
        <input id="remind-at" type="datetime-local" className="field" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button type="submit" className="btn btn-primary">Set reminder</button>
      </form>
      <p className="muted">
        {perm === 'granted' ? 'You will get a notification when the time comes, as long as Marginalia is open in a tab or installed app.' : perm === 'denied' ? 'Notifications are blocked for this site, so a reminder shows inside the app when it is open.' : perm === 'unsupported' ? 'This browser has no notifications, so a reminder shows inside the app when it is open.' : 'The browser will ask to allow notifications when you set a reminder. Without them, a reminder shows inside the app.'}{' '}
        A closed app cannot be woken without a push service, so a reminder that came due while it was closed appears when you next open it.
      </p>
      <h3 className="h-sub">Remind me near a place</h3>
      {geo && <p>You will be reminded within <strong>{geo.radius} m</strong> of {geo.label || 'the place you set'}. <button type="button" className="btn btn-quiet btn-sm" onClick={() => setGeoReminder(id, null)}>Remove it</button></p>}
      <div className="row-gap">
        <label className="label" htmlFor="geo-radius">Distance</label>
        <select id="geo-radius" className="field" value={radius} onChange={(e) => setRadius(Number(e.target.value))}>{RADII.map((r) => <option key={r} value={r}>{r >= 1000 ? `${r / 1000} km` : `${r} m`}</option>)}</select>
        {place && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setGeoReminder(id, { lat: place.lat, lon: place.lon, radius, label: place.label || 'this note’s place' })}>Use this note’s place</button>}
        <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={useHere}>{busy ? 'Finding you…' : 'Use where I am now'}</button>
      </div>
      {geoMsg && <p className="field-error" role="alert">{geoMsg}</p>}
      <p className="muted">This only works while Marginalia is open on a device that may see its position: a web page cannot watch a place after it is closed. Your position is never saved or sent anywhere.</p>
      {upcoming.length > 0 && (
        <>
          <h3 className="h-sub">Waiting reminders</h3>
          <ul className="plain-list">{upcoming.map((n) => <li key={n.id}><button type="button" className="btn btn-quiet btn-sm" onClick={() => { closeDialog(); openNote(n.id); }}>{n.title || 'Untitled'}</button> <span className="muted">{when(reminderOf(n)!.at)}</span></li>)}</ul>
        </>
      )}
    </Dialog>
  );
}
