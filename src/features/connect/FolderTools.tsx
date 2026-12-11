import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { folder, toast } from '../../state/actions';

/** I06: keep notes as Markdown files in a folder on this computer. */
export function FolderTools() {
  const [name, setName] = useState<string | null>(null); const [last, setLast] = useState(0); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const refresh = () => void folder.status().then((s) => { setName(s?.name ?? null); setLast(s?.last ?? 0); });
  useEffect(refresh, []);
  const run = (f: () => Promise<string>) => { setBusy(true); setErr(null); setMsg(null); f().then((m) => { setMsg(m); refresh(); }).catch((e) => { if ((e as Error)?.name !== 'AbortError') setErr((e as Error)?.message || 'That did not work.'); }).finally(() => setBusy(false)); };
  if (!folder.supported()) return (
    <div><h3 className="h-sub">A folder on this computer</h3>
      <p className="muted">This browser cannot keep notes in a folder you choose (Chrome, Edge and other Chromium browsers can). Use “Download Markdown” above, or install the app from Chrome or Edge.</p></div>
  );
  return (
    <div id="folder-tools">
      <h3 className="h-sub">A folder on this computer</h3>
      <p className="muted">Choose a folder and Marginalia keeps one Markdown file per note in it. Edit them in any editor, then read the changes back. A note changed in both places is never overwritten: the folder's version comes in as a new note. Locked notes are not written.</p>
      {name ? (
        <>
          <p>Folder: <strong>{name}</strong>{last ? <span className="muted"> · last synced {new Date(last).toLocaleString(dateLocale())}</span> : null}</p>
          <div className="row-gap">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => { const r = await folder.push(); toast('Notes written to the folder', 'success'); return `Wrote ${r.wrote}, already up to date ${r.unchanged}${r.heldBack ? `, ${r.heldBack} left alone because they changed in the folder (read changes first)` : ''}${r.removed ? `, removed ${r.removed} renamed` : ''}.`; })}>Write notes to the folder</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => { const r = await folder.pull(); return `Updated ${r.updated}, new ${r.added}, kept both versions of ${r.copies}, unchanged ${r.unchanged}.`; })}>Read changes from the folder</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(async () => { await folder.unlink(); return 'Folder disconnected. Its files stay where they are.'; })}>{t('Disconnect')}</button>
          </div>
        </>
      ) : <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => `Connected to “${await folder.link()}”. Press “Write notes to the folder” to fill it.`)}>Choose a folder…</button>}
      {msg && <p role="status" className="muted">{msg}</p>}
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  );
}
