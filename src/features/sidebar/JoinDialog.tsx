import { useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeJoin, openDialog, spaces, toast } from '../../state/actions';

/** Opened by an invitation link (#/join/…): shows what is being joined and asks before doing it. */
export function JoinDialog() {
  const token = useStore((s) => s.pendingJoin);
  const account = useStore((s) => s.sync.account);
  const encrypted = useStore((s) => s.sync.encryption !== 'off');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog title="Join a shared notebook" size="sm" onClose={closeJoin}>
      {!token ? <p>This invitation is no longer open.</p> : !account ? (
        <><p>You have been invited to a shared notebook. Sign in to your sync account on this server first, then open the invitation link again.</p><button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>{t('Open Sync')}</button></>
      ) : encrypted ? (
        <p>Your account is end-to-end encrypted, which cannot join shared notebooks yet because the server has to read them.</p>
      ) : (
        <>
          <p>You have been invited to a shared notebook. Joining copies its notes to this device, and you will see changes the other people make.</p>
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}><span className="spacer" />
            <button type="button" className="btn btn-quiet" onClick={closeJoin}>{t('Not now')}</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { setBusy(true); setErr(null); spaces.join(token).then((r) => { toast(`Joined “${r.name}”.`, 'success'); closeJoin(); }, (e) => { setErr(e instanceof Error ? e.message : 'Could not join.'); setBusy(false); }); }}>{busy ? 'Joining…' : 'Join'}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}
