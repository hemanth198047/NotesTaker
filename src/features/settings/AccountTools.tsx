import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { useStore } from '../../state/store';
import { syncBackupGet, syncBackupSend, syncBackupSet, syncChangePassphrase, syncDisableEncryption, syncExportServerCopy, syncNewRecoveryKey, toast } from '../../state/actions';
import type { BackupState } from '../../sync/engine';

/** Account tools in the sync dialog: change the passphrase, new recovery key (K01), download the server's copy (K06), email backup (I07). */
export function AccountTools() {
  const enc = useStore((s) => s.sync.encryption);
  return (
    <>
      <h3 style={{ marginTop: 18 }} id="sync-account-tools">Your data on the server</h3>
      <ExportCopy />
      <EmailBackup encrypted={enc === 'on'} />
      {enc === 'on' && <KeyTools />}
    </>
  );
}

function ExportCopy() {
  const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  return (
    <form className="acct-form" aria-label="Download everything the server holds" onSubmit={(e) => { e.preventDefault(); setBusy(true); setErr(null); void syncExportServerCopy(pw).then((m) => { setErr(m); setBusy(false); if (!m) setPw(''); }); }}>
      <p className="muted">A ZIP of every record and attachment the server holds for you, exactly as stored. If encryption is on it is sealed; use your app's own backup for readable notes.</p>
      <label className="field-label" htmlFor="exp-pw">Your account password</label>
      <input id="exp-pw" className="field" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={!!err || undefined} />
      {err && <p className="field-error" role="alert">{err}</p>}
      <button type="submit" className="btn btn-secondary" disabled={busy || !pw}>{busy ? 'Preparing…' : 'Download everything the server holds'}</button>
    </form>
  );
}

function EmailBackup({ encrypted }: { encrypted: boolean }) {
  const [st, setSt] = useState<BackupState | null>(null); const [email, setEmail] = useState(''); const [days, setDays] = useState(7); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = () => syncBackupGet().then((s) => { setSt(s); if (s.prefs) { setEmail(s.prefs.email); setDays(s.prefs.everyDays); } }, () => setSt(null));
  useEffect(() => { void load(); }, []);
  if (!st) return null;
  const run = async (f: () => Promise<void>, ok: string) => { setBusy(true); setErr(null); try { await f(); toast(ok, 'success'); await load(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); await load(); } finally { setBusy(false); } };
  return (
    <form className="acct-form" aria-label="Email backup" onSubmit={(e) => { e.preventDefault(); void run(() => syncBackupSet({ email, everyDays: days }), 'Email backup saved'); }}>
      <h4 className="h-sub">Email me a backup</h4>
      {!st.mail ? <p className="muted">This server is not set up to send email (the person running it sets SMTP_HOST and SMTP_FROM).</p>
        : !encrypted ? <p className="muted">Turn on end-to-end encryption first. A backup is only emailed when it is sealed, so your mailbox never holds readable notes.</p> : (
          <>
            <p className="muted">A sealed copy of your records and small attachments is emailed on a schedule. Only you, with your passphrase, can read it.</p>
            <label className="field-label" htmlFor="bk-email">Send to</label>
            <input id="bk-email" className="field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <label className="field-label" htmlFor="bk-days">How often</label>
            <select id="bk-days" className="field" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={1}>Every day</option><option value={7}>Every week</option><option value={30}>Every month</option></select>
            {err && <p className="field-error" role="alert">{err}</p>}
            {st.prefs?.lastError && <p className="field-error" role="status">Last attempt failed: {st.prefs.lastError}</p>}
            {st.prefs && <p className="muted" role="status">{st.prefs.lastAt ? `Last sent ${new Date(st.prefs.lastAt).toLocaleString(dateLocale())}.` : 'Nothing sent yet.'}</p>}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button type="submit" className="btn btn-secondary" disabled={busy || !email}>{st.prefs ? 'Save changes' : 'Turn on'}</button>
              {st.prefs && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void run(syncBackupSend, 'Backup sent')}>Send one now</button>}
              {st.prefs && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void run(() => syncBackupSet({ off: true }), 'Email backup turned off')}>{t('Turn off')}</button>}
            </div>
          </>)}
    </form>
  );
}

function KeyTools() {
  const [cur, setCur] = useState(''); const [n1, setN1] = useState(''); const [n2, setN2] = useState(''); const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null); const [rec, setRec] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const bad = n1.length < 8 || n1 !== n2;
  return (
    <>
      <h4 className="h-sub">Encryption keys</h4>
      <form className="acct-form" aria-label="Change passphrase" onSubmit={(e) => { e.preventDefault(); setBusy(true); setMsg(null); void syncChangePassphrase(cur, n1, pw).then((m) => { setBusy(false); setMsg(m ? { ok: false, text: m } : { ok: true, text: 'Passphrase changed. Your recovery key still works. Other devices keep working until they next ask for the passphrase.' }); if (!m) { setCur(''); setN1(''); setN2(''); setPw(''); } }); }}>
        <label className="field-label" htmlFor="kp-cur">Current passphrase</label><input id="kp-cur" className="field" type="password" autoComplete="off" value={cur} onChange={(e) => setCur(e.target.value)} />
        <label className="field-label" htmlFor="kp-n1">New passphrase (at least 8 characters)</label><input id="kp-n1" className="field" type="password" autoComplete="new-password" value={n1} onChange={(e) => setN1(e.target.value)} />
        <label className="field-label" htmlFor="kp-n2">New passphrase again</label><input id="kp-n2" className="field" type="password" autoComplete="new-password" value={n2} onChange={(e) => setN2(e.target.value)} aria-invalid={(n2 !== '' && n1 !== n2) || undefined} />
        <label className="field-label" htmlFor="kp-pw">Your account password</label><input id="kp-pw" className="field" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {msg && <p className={msg.ok ? 'muted' : 'field-error'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
        <button type="submit" className="btn btn-secondary" disabled={busy || !cur || !pw || bad}>{busy ? 'Working…' : 'Change passphrase'}</button>
      </form>
      <form className="acct-form" aria-label="New recovery key" onSubmit={(e) => { e.preventDefault(); setBusy(true); setMsg(null); void syncNewRecoveryKey(cur, pw).then((r) => { setBusy(false); if ('error' in r) setMsg({ ok: false, text: r.error }); else { setRec(r.recovery); setCur(''); setPw(''); } }); }}>
        <p className="muted">Lost your recovery key, or think someone saw it? Make a new one. The old one stops working. Uses the passphrase and password typed above.</p>
        <button type="submit" className="btn btn-secondary" disabled={busy || !cur || !pw}>Make a new recovery key</button>
      </form>
      <form className="acct-form" aria-label="Turn encryption off" onSubmit={(e) => { e.preventDefault(); if (!window.confirm('Turn encryption off? The sync server will be able to read your notes again.')) return; setBusy(true); setMsg(null); void syncDisableEncryption(cur, pw).then((m) => { setBusy(false); if (m) setMsg({ ok: false, text: m }); }); }}>
        <p className="muted">Turn encryption off: every note is sent to the server again in readable form and email backups stop. Other devices will ask you to continue. Uses the passphrase and password typed above.</p>
        <button type="submit" className="btn btn-quiet" disabled={busy || !cur || !pw}>Turn encryption off</button>
      </form>
      {rec && <div className="danger-box" role="group" aria-label="New recovery key"><p><strong>Save this recovery key now.</strong> It is shown once.</p><p><code style={{ fontSize: 16, wordBreak: 'break-all', userSelect: 'all' }}>{rec}</code></p><button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard?.writeText(rec)}>{t('Copy')}</button> <button type="button" className="btn btn-primary" onClick={() => setRec(null)}>I have saved it</button></div>}
    </>
  );
}
