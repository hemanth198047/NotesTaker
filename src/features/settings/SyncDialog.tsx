import { useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { SecuritySection } from './SecuritySection';
import { AccountTools } from './AccountTools';
import { Icon } from '../../ui/Icon';
import { useStore, store } from '../../state/store';
import { closeDialog, openDialog, syncNow, syncSignIn, syncSignOut, syncDeleteAccount, syncEnableEncryption, syncUnlock, syncAcceptEncryptionOff, syncSignInMfa, type MfaChallenge } from '../../state/actions';

const when = (t: number | null) => (t ? new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
const STATUS: Record<string, string> = { off: 'Not signed in', idle: 'Up to date', syncing: 'Syncing…', error: 'Problem', offline: 'Offline: changes are saved here and will sync when you are back online' };

export function SyncDialog() {
  const sync = useStore((s) => s.sync);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [del, setDel] = useState(false); const [delPass, setDelPass] = useState(''); const [delErr, setDelErr] = useState<string | null>(null);
  const [pp1, setPp1] = useState(''); const [pp2, setPp2] = useState(''); const [encErr, setEncErr] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<string | null>(null); const [saved, setSaved] = useState(false);
  const [unlockKind, setUnlockKind] = useState<'passphrase' | 'recovery'>('passphrase'); const [secret, setSecret] = useState('');
  const [mfa, setMfa] = useState<MfaChallenge | null>(null); const [mfaKind, setMfaKind] = useState<'totp' | 'recovery'>('totp'); const [mfaCode, setMfaCode] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    const bad = await syncSignIn(mode, email, password);
    setBusy(false);
    if (bad && typeof bad === 'object') { setMfa(bad); setMfaKind(bad.methods.totp ? 'totp' : 'recovery'); setPassword(''); } else if (bad) setErr(bad); else setPassword('');
  };
  const submitMfa = async (e: React.FormEvent | null, how?: 'passkey') => {
    e?.preventDefault(); setBusy(true); setErr(null);
    const bad = await syncSignInMfa(mfa!, how ?? (mfaKind === 'totp' ? { totp: mfaCode.trim() } : { recovery: mfaCode.trim() }));
    setBusy(false); if (bad) setErr(bad); else { setMfa(null); setMfaCode(''); }
  };

  const turnOn = async (e: React.FormEvent) => {
    e.preventDefault(); setEncErr(null);
    if (pp1.length < 10) { setEncErr('Use at least 10 characters. A few random words make a strong passphrase.'); return; }
    if (pp1 !== pp2) { setEncErr('The two passphrases do not match.'); return; }
    setBusy(true); const r = await syncEnableEncryption(pp1); setBusy(false);
    if ('error' in r) setEncErr(r.error); else { setRecovery(r.recovery); setPp1(''); setPp2(''); }
  };
  const doUnlock = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setEncErr(null); const bad = await syncUnlock(secret, unlockKind); setBusy(false);
    if (bad) setEncErr(bad); else setSecret('');
  };
  const doDelete = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setDelErr(null);
    const ok = await syncDeleteAccount(delPass);
    setBusy(false); if (!ok) setDelErr(store.get().sync.error ?? 'Could not delete the account.'); else { setDel(false); setDelPass(''); }
  };

  return (
    <Dialog title="Sync across devices" size="md" onClose={closeDialog}>
      {!sync.account && mfa ? (
        <form onSubmit={(e) => void submitMfa(e)} aria-label="Second step">
          <p><strong>One more step.</strong> {mfaKind === 'totp' ? 'Enter the 6-digit code from your authenticator app.' : 'Enter one of your recovery codes. Each works once.'}</p>
          <label className="field-label" htmlFor="mfa-code">{mfaKind === 'totp' ? '6-digit code' : 'Recovery code'}</label>
          <input id="mfa-code" className="field" autoComplete="one-time-code" inputMode={mfaKind === 'totp' ? 'numeric' : 'text'} value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} aria-invalid={!!err || undefined} />
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" disabled={busy || !mfaCode}>{busy ? 'Checking…' : 'Continue'}</button>
            {mfa.methods.passkey && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void submitMfa(null, 'passkey')}>Use a passkey</button>}
            {mfa.methods.totp && <button type="button" className="btn btn-quiet" onClick={() => { setMfaKind(mfaKind === 'totp' ? 'recovery' : 'totp'); setMfaCode(''); setErr(null); }}>{mfaKind === 'totp' ? 'Use a recovery code' : 'Use my authenticator app'}</button>}
            <button type="button" className="btn btn-quiet" onClick={() => { setMfa(null); setErr(null); }}>{t('Back')}</button>
          </div>
        </form>
      ) : !sync.account ? (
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
          <p className="muted small" style={{ marginTop: 10 }}><Icon name="shield" size={14} /> Your notes are stored on the sync server in readable form. After you sign in you can turn on end-to-end encryption, so that the server stores only scrambled data.</p>
          <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}>
            <span className="spacer" />
            <button type="button" className="btn btn-quiet" onClick={closeDialog}>{t('Close')}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !email || password.length < 8}>{busy ? 'Working…' : mode === 'register' ? 'Create account and sync' : 'Sign in and sync'}</button>
          </div>
        </form>
      ) : (
        <>
          <p>Signed in as <strong>{sync.account}</strong>.</p>
          <p className={sync.status === 'error' ? 'field-error' : 'muted'} role="status" aria-live="polite" id="sync-status">{STATUS[sync.status]}{sync.error ? `: ${sync.error}` : ''}</p>
          <p className="muted small">Last synced: {when(sync.last)}. Changes waiting to upload: {sync.pending}.</p>
          <div className="set-row">
            <div><strong>{t('Sync now')}</strong><p className="muted">This also happens when you open the app, come back online, and shortly after each edit. Browsers on iPhone cannot sync in the background, so keep the app open for a moment after editing.</p></div>
            <button type="button" className="btn btn-primary" onClick={() => void syncNow()} disabled={sync.status === 'syncing'}><Icon name="refresh" size={18} /> Sync now</button>
          </div>
          <div className="set-row">
            <div><strong>Sign out of sync</strong><p className="muted">Stops syncing on this device. Your notes stay here and on the server.</p></div>
            <button type="button" className="btn btn-secondary" onClick={() => void syncSignOut()}>{t('Sign out')}</button>
          </div>
          <SecuritySection />
          <div className="set-row">
            <div><strong>Delete my sync account</strong><p className="muted">Permanently erases your account and every note, notebook, canvas, flashcard and attachment stored on the server. Notes on this device are kept.</p></div>
            {!del && <button type="button" className="btn btn-danger" onClick={() => setDel(true)}>Delete account…</button>}
          </div>
          {del && (
            <form onSubmit={doDelete} className="danger-box" aria-label="Confirm account deletion">
              <label className="field-label" htmlFor="sync-del-pass">Type your password to confirm</label>
              <input id="sync-del-pass" className="field" type="password" autoComplete="current-password" value={delPass} onChange={(e) => setDelPass(e.target.value)} required aria-invalid={!!delErr || undefined} />
              {delErr && <p className="field-error" role="alert">{delErr}</p>}
              <div className="row" style={{ marginTop: 10, gap: 8 }}>
                <button type="button" className="btn btn-quiet" onClick={() => { setDel(false); setDelPass(''); setDelErr(null); }}>{t('Cancel')}</button>
                <button type="submit" className="btn btn-danger" disabled={busy || !delPass}>{busy ? 'Deleting…' : 'Delete everything on the server'}</button>
              </div>
            </form>
          )}
          <h3 style={{ marginTop: 18 }} id="sync-encryption">End-to-end encryption</h3>
          {recovery ? (
            <div className="danger-box" role="group" aria-labelledby="sync-encryption">
              <p><strong>Encryption is on. Save your recovery key now.</strong> It is the only way back in if you forget your passphrase, and it is shown only once. Nobody, including this server, can recover your notes without the passphrase or this key.</p>
              <p><code id="recovery-key" style={{ fontSize: 16, wordBreak: 'break-all', userSelect: 'all' }}>{recovery}</code></p>
              <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard?.writeText(recovery)}>{t('Copy')}</button>
                <button type="button" className="btn btn-secondary" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`Marginalia recovery key\n${recovery}\n`], { type: 'text/plain' })); a.download = 'Marginalia recovery key.txt'; a.click(); URL.revokeObjectURL(a.href); }}>Download as a file</button>
              </div>
              <label className="check" style={{ marginTop: 10, display: 'flex', gap: 8 }}><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I have saved my recovery key somewhere safe</label>
              <button type="button" className="btn btn-primary" style={{ marginTop: 10 }} disabled={!saved} onClick={() => { setRecovery(null); setSaved(false); }}>{t('Done')}</button>
            </div>
          ) : sync.encryption === 'on' && /not encrypted/.test(sync.error ?? '') ? (
            <div className="danger-box" role="group" aria-label="Encryption was turned off">
              <p>Encryption was turned off from another device. This device still has the key, so sync is paused. Continue to send your notes to the server in readable form.</p>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setBusy(true); void syncAcceptEncryptionOff().then((m) => { setBusy(false); if (m) setEncErr(m); }); }}>Continue without encryption</button>
              {encErr && <p className="field-error" role="alert">{encErr}</p>}
            </div>
          ) : sync.encryption === 'on' ? (
            <p className="muted"><Icon name="shield" size={14} /> On. Your notes, notebooks, canvases, flashcards and attachments are encrypted on this device before they are sent, and the server stores only ciphertext. Still visible to the server: that you have an account, how many records and files you have, their sizes, ids and when they changed. Backups you download are <strong>not</strong> encrypted.</p>
          ) : sync.encryption === 'locked' ? (
            <form onSubmit={doUnlock} className="danger-box" aria-label="Unlock encryption">
              <p><strong>This account is encrypted.</strong> Enter your {unlockKind === 'passphrase' ? 'passphrase' : 'recovery key'} to sync on this device. Until then nothing is sent or received.</p>
              <label className="field-label" htmlFor="enc-unlock">{unlockKind === 'passphrase' ? 'Passphrase' : 'Recovery key'}</label>
              <input id="enc-unlock" className="field" type={unlockKind === 'passphrase' ? 'password' : 'text'} autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} aria-invalid={!!encErr || undefined} />
              {encErr && <p className="field-error" role="alert">{encErr}</p>}
              <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
                <button type="submit" className="btn btn-primary" disabled={busy || !secret}>{busy ? 'Unlocking…' : 'Unlock'}</button>
                <button type="button" className="btn btn-quiet" onClick={() => { setUnlockKind(unlockKind === 'passphrase' ? 'recovery' : 'passphrase'); setSecret(''); setEncErr(null); }}>{unlockKind === 'passphrase' ? 'Use my recovery key instead' : 'Use my passphrase instead'}</button>
              </div>
            </form>
          ) : (
            <form onSubmit={turnOn} aria-label="Turn on encryption">
              <p className="muted">Right now the server can read your notes. Turning this on encrypts everything on this device before it is sent, so the server stores only scrambled data. It uses a <strong>separate passphrase</strong> that never leaves this device. <strong>If you lose both the passphrase and the recovery key, your synced notes cannot be recovered.</strong> You cannot turn it off later.</p>
              <label className="field-label" htmlFor="enc-pp1">Encryption passphrase</label>
              <input id="enc-pp1" className="field" type="password" autoComplete="new-password" value={pp1} onChange={(e) => setPp1(e.target.value)} />
              <label className="field-label" htmlFor="enc-pp2" style={{ marginTop: 10 }}>Type it again</label>
              <input id="enc-pp2" className="field" type="password" autoComplete="new-password" value={pp2} onChange={(e) => setPp2(e.target.value)} aria-invalid={!!encErr || undefined} />
              {encErr && <p className="field-error" role="alert">{encErr}</p>}
              <button type="submit" className="btn btn-secondary" style={{ marginTop: 10 }} disabled={busy || !pp1 || !pp2}>{busy ? 'Encrypting…' : 'Turn on encryption'}</button>
            </form>
          )}
          <AccountTools />
          <h3 style={{ marginTop: 18 }} id="sync-activity">Activity</h3>
          {sync.activity.length === 0 ? <p className="muted">No conflicts so far. When two devices change the same note, what happened is listed here.</p> : (
            <ul className="activity" aria-labelledby="sync-activity">
              {sync.activity.slice(0, 30).map((a) => <li key={a.id}><strong>{a.title}</strong> <span className="muted small">{when(a.at)}</span><br />{a.message}{a.kind === 'conflict-copy' && a.origId && store.get().notes[a.origId] && store.get().notes[a.recId] && <> <button type="button" className="link-btn" onClick={() => openDialog({ kind: 'compare', origId: a.origId!, copyId: a.recId })}>Compare the two versions</button></>}</li>)}
            </ul>
          )}
        </>
      )}
    </Dialog>
  );
}
