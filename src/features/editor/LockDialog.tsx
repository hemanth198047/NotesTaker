import { useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, lockNote } from '../../state/actions';

export function LockDialog({ id }: { id: string }) {
  const hasLocked = useStore((s) => Object.values(s.notes).some((n) => n.lock));
  const [pass, setPass] = useState(''); const [again, setAgain] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(null); const bad = await lockNote(id, pass, again); setBusy(false); if (bad) setErr(bad); else closeDialog(); };
  return (
    <Dialog title="Lock this note" size="sm" onClose={closeDialog}>
      <form onSubmit={(e) => void go(e)}>
        <p className="muted">The title and text are sealed with your passcode on this device, so they cannot be read from the database, search, exports or sync without it. Tags, notebook, colour and dates stay visible. Earlier versions of this note are deleted. <strong>Pictures and files attached to it are not encrypted by this lock.</strong> If you forget the passcode, the note cannot be recovered.</p>
        <label className="field-label" htmlFor="lock-new">{hasLocked ? 'Your passcode' : 'Choose a passcode'}</label>
        <input id="lock-new" className="field" type="password" autoComplete="new-password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} />
        {!hasLocked && <><label className="field-label" htmlFor="lock-again" style={{ marginTop: 10 }}>Type it again</label><input id="lock-again" className="field" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} aria-invalid={!!err || undefined} /></>}
        {err && <p className="field-error" role="alert">{err}</p>}
        <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}>
          <span className="spacer" />
          <button type="button" className="btn btn-quiet" onClick={closeDialog}>{t('Cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !pass}>{busy ? 'Locking…' : 'Lock note'}</button>
        </div>
      </form>
    </Dialog>
  );
}
