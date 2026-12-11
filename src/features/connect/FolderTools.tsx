import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { dav, folder, toast } from '../../state/actions';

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

/** F07: the same Markdown mirror in a WebDAV folder. */
export function DavTools() {
  const [name, setName] = useState<string | null>(null); const [last, setLast] = useState(0); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState(''); const [user, setUser] = useState(''); const [pass, setPass] = useState('');
  const refresh = () => void dav.status().then((s) => { setName(s?.name ?? null); setLast(s?.last ?? 0); });
  useEffect(refresh, []);
  const run = (f: () => Promise<string>) => { setBusy(true); setErr(null); setMsg(null); f().then((m) => { setMsg(m); refresh(); }).catch((e) => setErr(e instanceof Error ? e.message : 'That did not work.')).finally(() => setBusy(false)); };
  return (
    <div id="dav-tools">
      <h3 className="h-sub">A WebDAV folder (Nextcloud, ownCloud, a NAS)</h3>
      <p className="muted">Keeps one Markdown file per note in a WebDAV folder, so any device or editor that can reach it sees your notes. Pictures, properties and attachments are not copied. The address and password are kept in this browser only, and the server must allow requests from this site (CORS). Use an app password if your server offers one.</p>
      {name ? (
        <>
          <p>Folder: <strong>{name}</strong>{last ? <span className="muted"> · last synced {new Date(last).toLocaleString(dateLocale())}</span> : null}</p>
          <div className="row-gap">
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => { const r = await dav.push(); return `Wrote ${r.wrote}, unchanged ${r.unchanged}, held back ${r.heldBack} that changed there.`; })}>Write notes to WebDAV</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(async () => { const r = await dav.pull(); return `Updated ${r.updated}, new ${r.added}, kept both versions of ${r.copies}.`; })}>Read changes from WebDAV</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(async () => { await dav.unlink(); return 'Disconnected. The files stay where they are.'; })}>{t('Disconnect')}</button>
          </div>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { const n = await dav.link(url, user, pass); setPass(''); return `Connected to ${n}. Press “Write notes to WebDAV” to fill it.`; }); }} aria-label="Connect WebDAV">
          <label className="label" htmlFor="dav-url">Folder address</label><input id="dav-url" className="field" type="url" autoComplete="off" placeholder="https://cloud.example.org/remote.php/dav/files/me/Notes" value={url} onChange={(e) => setUrl(e.target.value)} />
          <label className="label" htmlFor="dav-user">User name</label><input id="dav-user" className="field" autoComplete="off" value={user} onChange={(e) => setUser(e.target.value)} />
          <label className="label" htmlFor="dav-pass">Password</label><input id="dav-pass" className="field" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
          <button type="submit" className="btn btn-secondary" style={{ marginTop: 10 }} disabled={busy || !url || !user || !pass}>{busy ? 'Connecting…' : 'Connect'}</button>
        </form>
      )}
      {msg && <p role="status" className="muted">{msg}</p>}
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  );
}
