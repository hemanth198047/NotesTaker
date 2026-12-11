import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, openDialog, sharing, shareOf, toast, type ShareLocal } from '../../state/actions';
import type { ShareRow } from '../../sync/engine';

/** Share a read-only copy of one note by link (H01), optionally behind a password (H06). */
export function ShareDialog({ id }: { id: string }) {
  const note = useStore((s) => s.notes[id]);
  const account = useStore((s) => s.sync.account);
  const [rec, setRec] = useState<ShareLocal | null | undefined>(undefined);
  const [usePw, setUsePw] = useState(false); const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [rows, setRows] = useState<ShareRow[] | null>(null);

  useEffect(() => { void shareOf(id).then(setRec); }, [id]);
  useEffect(() => { void sharing.init().then(() => setRec((r) => (r ? { ...r } : r))); }, []);
  useEffect(() => { if (account) sharing.list().then(setRows, () => setRows(null)); }, [account, rec]);

  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };
  const link = rec ? sharing.link(rec) : '';
  const when = (t: number) => new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  if (!note) return null;
  return (
    <Dialog title="Share a link" size="md" onClose={closeDialog}>
      {note.lock ? (
        <p>Locked notes cannot be shared. Remove the lock first, then come back.</p>
      ) : !account ? (
        <>
          <p>A link needs somewhere to keep the sealed copy, so sharing uses your sync server. Sign in to it first.</p>
          <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>{t('Open Sync')}</button>
        </>
      ) : rec === undefined ? (
        <p className="muted">{t('Checking…')}</p>
      ) : (
        <>
          <p className="muted">Anyone with the link can read a copy of this note as it is now. The copy is sealed in this browser, so the server cannot read it. Pictures and files are not included.</p>
          {!rec ? (
            <form onSubmit={(e) => { e.preventDefault(); void run(async () => { const r = await sharing.create(id, usePw ? pw : undefined); setRec(r); setPw(''); }); }}>
              <label className="check-row"><input type="checkbox" checked={usePw} onChange={(e) => setUsePw(e.target.checked)} /> Ask for a password</label>
              {usePw && (<>
                <label className="field-label" htmlFor="share-pw">Password (at least 8 characters)</label>
                <input id="share-pw" className="field" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
                <p className="muted">Send the password a different way from the link. It cannot be recovered: if you forget it, turn the link off and make a new one.</p>
              </>)}
              {err && <p className="field-error" role="alert">{err}</p>}
              <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}><span className="spacer" />
                <button type="button" className="btn btn-quiet" onClick={closeDialog}>{t('Close')}</button>
                <button type="submit" className="btn btn-primary" disabled={busy || (usePw && pw.length < 8)}>{busy ? 'Making the link…' : 'Create link'}</button>
              </div>
            </form>
          ) : (
            <div>
              {rec.key ? (
                <><label className="field-label" htmlFor="share-link">{t('Link')}</label>
                  <div className="row-gap"><input id="share-link" className="field" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                    <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast('Link copied.', 'success'))}><Icon name="copy" size={16} /> Copy</button></div></>
              ) : (
                <><label className="field-label" htmlFor="share-link">Link (the password is separate)</label>
                  <div className="row-gap"><input id="share-link" className="field" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                    <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast('Link copied.', 'success'))}><Icon name="copy" size={16} /> Copy</button></div>
                  <label className="field-label" htmlFor="share-pw2">Password, to update this link</label>
                  <input id="share-pw2" className="field" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></>
              )}
              <p className="muted">Made {when(rec.created)}{rec.updated !== rec.created ? ` · updated ${when(rec.updated)}` : ''}. The copy does not change when you edit the note: choose Update to send the latest text.</p>
              {err && <p className="field-error" role="alert">{err}</p>}
              <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}>
                <button type="button" className="btn btn-quiet danger-text" disabled={busy} onClick={() => void run(async () => { await sharing.stop(id); setRec(null); toast('Link turned off.', 'success'); })}>{t('Stop sharing')}</button>
                <span className="spacer" />
                <button type="button" className="btn btn-quiet" onClick={closeDialog}>{t('Close')}</button>
                <button type="button" className="btn btn-primary" disabled={busy || (!rec.key && !pw)} onClick={() => void run(async () => { setRec(await sharing.update(id, pw || undefined)); toast('Link updated.', 'success'); })}>{busy ? 'Working…' : 'Update with latest text'}</button>
              </div>
            </div>
          )}
          {rows && rows.length > 0 && (
            <details style={{ marginTop: 18 }}>
              <summary>All links on this account ({rows.length})</summary>
              <ul className="plain-list">
                {rows.map((r) => (
                  <li key={r.id} className="row-gap"><span>Made {when(r.created)} · {r.views} {r.views === 1 ? 'view' : 'views'}{r.password ? ' · password' : ''}</span>
                    <button type="button" className="btn btn-quiet btn-sm danger-text" disabled={busy} onClick={() => void run(async () => { await sharing.revoke(r.id); setRows(await sharing.list()); if (rec?.id === r.id) setRec(null); })}>{t('Turn off')}</button></li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Dialog>
  );
}
