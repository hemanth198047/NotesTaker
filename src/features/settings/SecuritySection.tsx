import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { Icon } from '../../ui/Icon';
import { security, type MfaStatus } from '../../state/actions';
import { passkeysSupported } from '../../sync/engine';

const msg = (e: unknown) => (e instanceof Error ? (e.name === 'NotAllowedError' ? 'The passkey was not created.' : e.message) : 'Something went wrong.');

/** Two-step sign-in for the sync account (K03): an authenticator app (6-digit codes), passkeys, and one-time recovery codes. */
export function SecuritySection() {
  const [st, setSt] = useState<MfaStatus | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null); const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null); const [savedCodes, setSavedCodes] = useState(false);
  const [pw, setPw] = useState(''); const [ask, setAsk] = useState<null | { kind: 'disable' | 'codes' | 'passkey'; id?: string }>(null);
  const [pkName, setPkName] = useState('');

  useEffect(() => { let live = true; security.status().then((s) => live && setSt(s)).catch((e) => live && setErr(msg(e))); return () => { live = false; }; }, []);
  const run = async (f: () => Promise<void>) => { setBusy(true); setErr(null); try { await f(); } catch (e) { setErr(msg(e)); } setBusy(false); };

  const begin = () => run(async () => { setSetup(await security.totpBegin()); setCode(''); });
  const confirm = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { const s = await security.totpConfirm(code.trim()); setSt(s); setSetup(null); if (s.recoveryCodes) { setCodes(s.recoveryCodes); setSavedCodes(false); } }); };
  const askDone = (e: React.FormEvent) => {
    e.preventDefault(); const a = ask!;
    void run(async () => {
      if (a.kind === 'disable') setSt(await security.totpDisable(pw));
      else if (a.kind === 'codes') { setCodes(await security.newCodes(pw)); setSavedCodes(false); setSt(await security.status()); }
      else if (a.kind === 'passkey' && a.id) setSt(await security.passkeyDelete(a.id, pw));
      setAsk(null); setPw('');
    });
  };
  const addPasskey = () => run(async () => { const s = await security.passkeyAdd(pkName.trim() || 'Passkey'); setSt(s); setPkName(''); if (s.recoveryCodes) { setCodes(s.recoveryCodes); setSavedCodes(false); } });

  const on = !!st && (st.totp || st.passkeys.length > 0);
  return (
    <section aria-labelledby="sync-2fa">
      <h3 style={{ marginTop: 18 }} id="sync-2fa">Two-step sign-in</h3>
      {!st && !err && <p className="muted" role="status">{t('Checking…')}</p>}
      {st && !codes && (
        <p className="muted">{on ? <><Icon name="shield" size={14} /> On. Signing in needs your password and a second step. {st.recoveryLeft} recovery code{st.recoveryLeft === 1 ? '' : 's'} left.</> : 'Off. Add an authenticator app or a passkey so a stolen password alone cannot open your sync account. This protects the account on the server; it does not replace the encryption passphrase.'}</p>
      )}
      {codes && (
        <div className="danger-box" role="group" aria-label="Recovery codes">
          <p><strong>Save these recovery codes.</strong> Each works once if you lose your phone or passkey. They are shown only now.</p>
          <ul id="recovery-codes" style={{ columns: 2, listStyle: 'none', padding: 0, fontFamily: 'monospace', fontSize: 15 }}>{codes.map((c) => <li key={c}>{c}</li>)}</ul>
          <button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>{t('Copy')}</button>
          <label className="check" style={{ display: 'flex', gap: 8, marginTop: 10 }}><input type="checkbox" checked={savedCodes} onChange={(e) => setSavedCodes(e.target.checked)} /> I have saved my recovery codes</label>
          <button type="button" className="btn btn-primary" style={{ marginTop: 10 }} disabled={!savedCodes} onClick={() => setCodes(null)}>Done with recovery codes</button>
        </div>
      )}
      {st && !codes && (
        <>
          {!st.totp && !setup && <button type="button" className="btn btn-secondary" onClick={() => void begin()} disabled={busy}>Add an authenticator app</button>}
          {setup && (
            <form onSubmit={confirm} aria-label="Set up authenticator app" className="danger-box">
              <p>In your authenticator app (Google Authenticator, Authy, 1Password and others) add an account by typing this key, then enter the 6-digit code it shows.</p>
              <p><code id="totp-secret" style={{ fontSize: 16, wordBreak: 'break-all', userSelect: 'all' }}>{setup.secret}</code></p>
              <p className="muted small">On a phone you can also <a href={setup.uri}>open this link in the app</a>.</p>
              <label className="field-label" htmlFor="totp-code">6-digit code</label>
              <input id="totp-code" className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-invalid={!!err || undefined} />
              <div className="row" style={{ gap: 8, marginTop: 10 }}><button type="button" className="btn btn-quiet" onClick={() => setSetup(null)}>{t('Cancel')}</button><button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>Turn on two-step</button></div>
            </form>
          )}
          {st.totp && <p className="row" style={{ gap: 8, alignItems: 'center' }}><span>Authenticator app: on</span><button type="button" className="btn btn-quiet" onClick={() => setAsk({ kind: 'disable' })}>{t('Remove')}</button></p>}
          <h4 style={{ margin: '12px 0 4px' }}>Passkeys</h4>
          {st.passkeys.length === 0 ? <p className="muted small">None yet.</p> : (
            <ul className="activity" aria-label="Passkeys">{st.passkeys.map((p) => <li key={p.id}>{p.name} <span className="muted small">added {new Date(p.created).toLocaleDateString()}</span> <button type="button" className="btn btn-quiet" aria-label={`Remove passkey ${p.name}`} onClick={() => setAsk({ kind: 'passkey', id: p.id })}>{t('Remove')}</button></li>)}</ul>
          )}
          {passkeysSupported() ? (
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'end' }}>
              <div><label className="field-label" htmlFor="pk-name">Name this passkey</label><input id="pk-name" className="field" value={pkName} maxLength={60} placeholder="e.g. Laptop" onChange={(e) => setPkName(e.target.value)} /></div>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void addPasskey()}>Add a passkey</button>
            </div>
          ) : <p className="muted small">This browser cannot create passkeys.</p>}
          {on && <p><button type="button" className="btn btn-quiet" onClick={() => setAsk({ kind: 'codes' })}>Make new recovery codes</button></p>}
          {ask && (
            <form onSubmit={askDone} className="danger-box" aria-label="Confirm with your password">
              <label className="field-label" htmlFor="sec-pw">Your account password</label>
              <input id="sec-pw" className="field" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
              <div className="row" style={{ gap: 8, marginTop: 10 }}><button type="button" className="btn btn-quiet" onClick={() => { setAsk(null); setPw(''); }}>{t('Cancel')}</button><button type="submit" className="btn btn-primary" disabled={busy || !pw}>{ask.kind === 'codes' ? 'Make new codes' : 'Remove'}</button></div>
            </form>
          )}
        </>
      )}
      {err && <p className="field-error" role="alert">{err}</p>}
    </section>
  );
}
