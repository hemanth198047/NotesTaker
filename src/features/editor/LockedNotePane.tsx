import { useState } from 'react';
import { t } from '../../i18n';
import type { Note } from '../../domain/types';
import { Icon } from '../../ui/Icon';
import { unlockNote, closeNote } from '../../state/actions';

/** Shown instead of the editor while a locked note is closed. Nothing of its content is on screen or in the page. */
export function LockedNotePane({ note }: { note: Note }) {
  const [pass, setPass] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(null); const bad = await unlockNote(note.id, pass); setBusy(false); if (bad) setErr(bad); else setPass(''); };
  return (
    <article className="editor-pane locked-pane" data-note-id={note.id} aria-label="Locked note">
      <div className="locked-card">
        <div className="empty-art" aria-hidden="true"><Icon name="lock" size={28} /></div>
        <h2>This note is locked</h2>
        <p className="muted">Enter your passcode to read and edit it. It closes again after 5 minutes without use, or when you leave the app for a while.</p>
        <form onSubmit={(e) => void go(e)} aria-label="Unlock note">
          <label className="field-label" htmlFor="lock-pass">Passcode</label>
          <input id="lock-pass" className="field" type="password" autoComplete="off" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} aria-invalid={!!err || undefined} />
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="row" style={{ gap: 8, marginTop: 12, justifyContent: 'center' }}>
            <button type="button" className="btn btn-quiet" onClick={closeNote}>{t('Close')}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !pass}>{busy ? 'Unlocking…' : 'Unlock'}</button>
          </div>
        </form>
        <p className="muted small" style={{ marginTop: 14 }}>If you forget the passcode, this note cannot be opened. The passcode is not stored anywhere.</p>
      </div>
    </article>
  );
}
