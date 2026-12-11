import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, openDialog, spaces, toast } from '../../state/actions';
import type { MemberRow } from '../../sync/engine';

const ROLE_WORDS = { owner: 'Owner', edit: 'Can edit', view: 'Can read' } as const;

/** Share a whole notebook with other people (H05), choosing who can edit and who can only read (H04). */
export function ShareNotebookDialog({ id }: { id: string }) {
  const nb = useStore((s) => s.notebooks[id]);
  const account = useStore((s) => s.sync.account);
  const encrypted = useStore((s) => s.sync.encryption !== 'off');
  const space = useStore((s) => (nb?.spaceId ? s.sync.spaces.find((x) => x.id === nb.spaceId) ?? null : null));
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [role, setRole] = useState<'view' | 'edit'>('view');
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const owner = space?.role === 'owner';

  useEffect(() => { if (owner) spaces.members(id).then(setMembers, () => setMembers(null)); }, [id, owner, space?.members]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };
  if (!nb) return null;

  return (
    <Dialog title={`Share “${nb.name}”`} size="md" onClose={closeDialog}>
      {!account ? (
        <><p>Sharing a notebook needs a sync server that everyone can reach. Sign in to it first.</p><button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>{t('Open Sync')}</button></>
      ) : encrypted ? (
        <p>Shared notebooks are not available on an end-to-end encrypted account yet, because the server would have to read the notes to pass them between people. Turning encryption off is not possible once it is on; use a share link for a single note instead.</p>
      ) : !nb.spaceId ? (
        <>
          <p className="muted">Everyone you invite sees the notes in this notebook and can read them offline. People you let edit can change them; the rest can only read. Sub-notebooks, pictures and files are not shared yet.</p>
          <p className="muted">The server can read shared notes, unlike a locked or encrypted note. Share only with people you trust.</p>
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}><span className="spacer" />
            <button type="button" className="btn btn-quiet" onClick={closeDialog}>{t('Cancel')}</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(() => spaces.share(id))}>{busy ? 'Sharing…' : 'Share this notebook'}</button>
          </div>
        </>
      ) : !space ? (
        <p className="muted">Checking the shared notebook…</p>
      ) : (
        <>
          <p className="muted">You are <strong>{ROLE_WORDS[space.role].toLowerCase()}</strong> here. {space.members} {space.members === 1 ? 'person has' : 'people have'} access.</p>
          {owner && (
            <>
              <h3 className="h-sm">People</h3>
              <ul className="plain-list" aria-label="People with access">
                {(members ?? []).map((m) => (
                  <li key={m.user} className="row-gap">
                    <span className="grow">{m.email ?? 'Someone'}{m.role === 'owner' ? ' (you)' : ''}</span>
                    {m.role === 'owner' ? <span className="muted">Owner</span> : (
                      <>
                        <select aria-label={`Access for ${m.email}`} className="tb-select" value={m.role} disabled={busy} onChange={(e) => void run(async () => { await spaces.setRole(id, m.user, e.target.value as 'view' | 'edit'); setMembers(await spaces.members(id)); })}>
                          <option value="view">{t('Can read')}</option><option value="edit">{t('Can edit')}</option>
                        </select>
                        <button type="button" className="btn btn-quiet btn-sm danger-text" disabled={busy} onClick={() => void run(async () => { await spaces.removeMember(id, m.user); setMembers(await spaces.members(id)); toast('Removed. They keep the copy already on their device.', 'info'); })}>{t('Remove')}</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <h3 className="h-sm" style={{ marginTop: 16 }}>Invite someone</h3>
              <div className="row-gap">
                <label className="sr-only" htmlFor="inv-role">What the invited person can do</label>
                <select id="inv-role" className="tb-select" value={role} onChange={(e) => { setRole(e.target.value as 'view' | 'edit'); setLink(null); }}><option value="view">{t('Can read')}</option><option value="edit">{t('Can edit')}</option></select>
                <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => setLink(spaces.link(await spaces.invite(id, role, 7, 1))))}>Create invite link</button>
              </div>
              {link && (
                <div className="row-gap" style={{ marginTop: 10 }}>
                  <label className="sr-only" htmlFor="inv-link">Invite link</label>
                  <input id="inv-link" className="field" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
                  <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(link).then(() => toast('Invite link copied.', 'success'))}><Icon name="copy" size={16} /> Copy</button>
                </div>
              )}
              {link && <p className="muted">The link works once and for 7 days. They need an account on the same sync server.</p>}
              <ClassLinks id={id} role={role} />
            </>
          )}
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="dialog-foot" style={{ margin: '16px -22px -22px' }}>
            {owner
              ? <button type="button" className="btn btn-quiet danger-text" disabled={busy} onClick={() => openDialog({ kind: 'confirm', title: 'Stop sharing this notebook?', body: 'It is removed from the server for everyone, and each person keeps their own copy on their devices.', confirmLabel: 'Stop sharing', danger: true, run: () => { void spaces.stop(id).then(() => toast('No longer shared.', 'success'), (e) => toast(e instanceof Error ? e.message : 'Could not stop sharing.', 'error')); } })}>{t('Stop sharing')}</button>
              : <button type="button" className="btn btn-quiet danger-text" disabled={busy} onClick={() => void run(async () => { await spaces.leave(id); closeDialog(); toast('You left. The notes stay on this device as your own copy.', 'success'); })}>Leave</button>}
            <span className="spacer" /><button type="button" className="btn btn-primary" onClick={closeDialog}>{t('Done')}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}


/** H07: a teacher pastes a class list and gets one single-use link per student, ready to copy or save as a file. */
function ClassLinks({ id, role }: { id: string; role: 'view' | 'edit' }) {
  const [names, setNames] = useState(''); const [rows, setRows] = useState<{ name: string; link: string }[] | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const list = names.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 60);
  const make = async () => { setBusy(true); setErr(null); try { const links = await spaces.inviteMany(id, role, 14, list.length); setRows(list.map((name, i) => ({ name, link: links[i] }))); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong.'); } finally { setBusy(false); } };
  const text = (rows ?? []).map((r) => `${r.name}\t${r.link}`).join('\n');
  return (
    <details style={{ marginTop: 14 }}>
      <summary>Invite a whole class (one link per student)</summary>
      <p className="muted">One name per line, up to 60. Each student gets their own link that works once for 14 days, with the access chosen above. “Can read” suits handouts: students can read the page and make their own editable copy.</p>
      <label className="label" htmlFor="class-names">Student names</label>
      <textarea id="class-names" className="field" rows={4} value={names} onChange={(e) => { setNames(e.target.value); setRows(null); }} />
      {err && <p className="field-error" role="alert">{err}</p>}
      <div className="row-gap" style={{ marginTop: 8 }}>
        <button type="button" className="btn" disabled={busy || !list.length} onClick={() => void make()}>{busy ? 'Making links…' : `Make ${list.length || ''} link${list.length === 1 ? '' : 's'}`}</button>
        {rows && <button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard?.writeText(text).then(() => toast('Names and links copied.', 'success'))}><Icon name="copy" size={16} /> Copy all</button>}
        {rows && <button type="button" className="btn btn-secondary" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`name\tlink\n${text}\n`], { type: 'text/tab-separated-values' })); a.download = 'class-invitations.tsv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }}>Download list</button>}
      </div>
      {rows && <textarea className="field invite-list" readOnly rows={Math.min(8, rows.length + 1)} aria-label="Names and links" value={text} onFocus={(e) => e.currentTarget.select()} />}
    </details>
  );
}
