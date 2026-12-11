import { useState } from 'react';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, setReminder, notifyPermission, openNote } from '../../state/actions';
import { presetTimes, reminderOf, upcomingReminders } from '../../domain/reminders';

const local = (t: number) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const when = (t: number) => new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });

/** Remind me about a note (G04), and a list of the reminders waiting. */
export function RemindDialog({ id }: { id: string }) {
  const notes = useStore((s) => s.notes); const note = notes[id];
  const cur = note ? reminderOf(note) : null;
  const [custom, setCustom] = useState(local(Date.now() + 3_600_000));
  const perm = notifyPermission();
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
      {upcoming.length > 0 && (
        <>
          <h3 className="h-sub">Waiting reminders</h3>
          <ul className="plain-list">{upcoming.map((n) => <li key={n.id}><button type="button" className="btn btn-quiet btn-sm" onClick={() => { closeDialog(); openNote(n.id); }}>{n.title || 'Untitled'}</button> <span className="muted">{when(reminderOf(n)!.at)}</span></li>)}</ul>
        </>
      )}
    </Dialog>
  );
}
