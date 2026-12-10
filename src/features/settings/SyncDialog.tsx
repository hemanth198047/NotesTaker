import { useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, syncNow, syncSignIn, syncSignOut } from '../../state/actions';

const when = (t: number | null) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const STATUS: Record<string, string> = { off: 'Not signed in', idle: 'Up to date', syncing: 'Syncing…', error: 'Problem', offline: 'Offline: changes are saved here and will sync when you are back online' };

export function SyncDialog() {
  const sync = useStore((s) => s.sync);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const bad = await syncSignIn(mode, email, password);
    setBusy(false); if (bad) setErr(bad); else setPassword('');
  };

  return (
    <Dialog title="Sync across devices" size="md" onClose={closeDialog}>
      {!sync.account ? (
        <form onSubmit={submit} noValidate>
          <p className="muted">Keep your notes and notebooks in step on every device where you sign in. Notes stay on this device either way, and work offline. This needs the Marginalia sync server (<code>npm run server</code>), which also serves this app.</p>
          <div className="seg" role="radiogroup" aria-label="Account">
            <button type="button" role="radio" aria-checked={mode === 'register'} className={mode === 'register' ? 'on' : ''} onClick={() => setMode('register')}>Create an account</button>
            <button type="button" role="radio" aria-checked={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>I have an account</button>
          </div>
          <label className="field-label" htmlFor="sync-email" style={{ marginTop: 14 }}>Email</label>
          <input id="sync-email" className="field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required aria-invalid={!!err || undefined} />
          <label className="field-label" htmlFor="sync-pass" style={{ marginTop: 12 }}>Password</label>
          <input id="sync-pass" className="field" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} aria-describedby="sync-pass-hint" />
          <p id="sync-pass-hint" className="muted small" style={{ marginTop: 6 }}>{mode === 'register' ? 'At least 8 characters. There is no password reset yet, so keep it safe.' : 'The password you used when you created the account.'}</p>
          {err && <p className="field-error" role="alert">{err}</p>}
          <p className="muted small" style={{ marginTop: 10 }}><Icon name="shield" size={14} /> Your notes are stored on the sync server in readable form. End-to-end encryption is planned (Stage 4, K items) and is not on yet.</p>
          <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}>
            <span className="spacer" />
            <button type="button" className="btn btn-quiet" onClick={closeDialog}>Close</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !email || password.length < 8}>{busy ? 'Working…' : mode === 'register' ? 'Create account and sync' : 'Sign in and sync'}</button>
          </div>
        </form>
      ) : (
        <>
          <p>Signed in as <strong>{sync.account}</strong>.</p>
          <p className={sync.status === 'error' ? 'field-error' : 'muted'} role="status" aria-live="polite" id="sync-status">{STATUS[sync.status]}{sync.error ? `: ${sync.error}` : ''}</p>
          <p className="muted small">Last synced: {when(sync.last)}. Changes waiting to upload: {sync.pending}.</p>
          <div className="set-row">
            <div><strong>Sync now</strong><p className="muted">This also happens when you open the app, come back online, and shortly after each edit. Browsers on iPhone cannot sync in the background, so keep the app open for a moment after editing.</p></div>
            <button type="button" className="btn btn-primary" onClick={() => void syncNow()} disabled={sync.status === 'syncing'}><Icon name="refresh" size={18} /> Sync now</button>
          </div>
          <div className="set-row">
            <div><strong>Sign out of sync</strong><p className="muted">Stops syncing on this device. Your notes stay here and on the server.</p></div>
            <button type="button" className="btn btn-secondary" onClick={() => void syncSignOut()}>Sign out</button>
          </div>
          <h3 style={{ marginTop: 18 }} id="sync-activity">Activity</h3>
          {sync.activity.length === 0 ? <p className="muted">No conflicts so far. When two devices change the same note, what happened is listed here.</p> : (
            <ul className="activity" aria-labelledby="sync-activity">
              {sync.activity.slice(0, 30).map((a) => <li key={a.id}><strong>{a.title}</strong> <span className="muted small">{when(a.at)}</span><br />{a.message}</li>)}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
