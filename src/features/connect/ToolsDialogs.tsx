import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, openDialog, toast, tools } from '../../state/actions';
import { CITE_STYLES, formatCitation, type CiteStyle } from '../../domain/citation';
import { buildTagTree, normalizeTag, type TagNode } from '../../domain/tags';
import { deleteTag, renameTag, setWebEmbeds } from '../../state/actions';
import { toEmbed } from '../../domain/webEmbed';
import { mapLink, placeOf, type Place } from '../../domain/place';
import type { DoiInfo } from '../../sync/engine';

/** Insert a reference from a DOI (G14). The DOI goes to Crossref through the sync server, only when the person presses Look up. */
export function CiteDialog({ noteId }: { noteId: string }) {
  const account = useStore((s) => s.sync.account);
  const [style, setStyle] = useState<CiteStyle>('apa'); const [doi, setDoi] = useState(''); const [info, setInfo] = useState<DoiInfo | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog title="Insert a citation" size="md" onClose={closeDialog}>
      {!account ? (<><p>Looking up a DOI goes through your sync server. Sign in to it first.</p><button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>{t('Open Sync')}</button></>) : (
        <>
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); setBusy(true); setErr(null); setInfo(null); tools.doi(doi).then(setInfo, (x) => setErr(x instanceof Error ? x.message : 'Look-up failed.')).finally(() => setBusy(false)); }}>
            <label className="label" htmlFor="doi">DOI</label><input id="doi" className="field" value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1000/xyz123 or https://doi.org/…" required />
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Looking up…' : 'Look up'}</button>
          </form>
          <div className="row-gap"><label className="label" htmlFor="cite-style">{t('Style')}</label><select id="cite-style" className="field" value={style} onChange={(e) => setStyle(e.target.value as CiteStyle)}>{CITE_STYLES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
          <p className="muted">Only the DOI is sent, to the Crossref service, by your server.</p>
          {err && <p className="error" role="alert">{err}</p>}
          {info && (<div role="status"><p className="ai-out">{formatCitation(info, style)}</p><p className="muted">Check it against the paper: records can be incomplete.</p>
            <button type="button" className="btn btn-primary" onClick={() => { tools.insert(noteId, [formatCitation(info, style)]); toast('Citation added to the end of the note', 'success'); closeDialog(); }}>{t('Add to the note')}</button></div>)}
        </>
      )}
    </Dialog>
  );
}

/** Where this note was written (E15). Asks the browser for the position only when the button is pressed. */
export function PlaceDialog({ noteId }: { noteId: string }) {
  const note = useStore((s) => s.notes[noteId]); const cur = note ? placeOf(note) : null;
  const [label, setLabel] = useState(cur?.label ?? ''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setLabel(cur?.label ?? ''); }, [cur?.label]);
  const save = (p: Place) => { tools.setPlace(noteId, p); toast('Location saved with this note', 'success'); };
  return (
    <Dialog title="Location" size="md" onClose={closeDialog}>
      {cur && <p>Saved: <a href={mapLink(cur)} target="_blank" rel="noopener noreferrer">{cur.label || `${cur.lat}, ${cur.lon}`}</a> <span className="muted">(about {cur.acc ?? '?'} m, {new Date(cur.at).toLocaleDateString()})</span></p>}
      <div className="row-gap"><label className="label" htmlFor="place-label">Name (optional)</label><input id="place-label" className="field" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Library, room 204…" /></div>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { setBusy(true); setErr(null); tools.locate(label).then(save, (e) => setErr(e instanceof Error ? e.message : 'Could not get the location.')).finally(() => setBusy(false)); }}>{busy ? 'Finding…' : cur ? 'Use my location again' : 'Use my current location'}</button>
      {cur && <button type="button" className="btn btn-quiet danger-text" onClick={() => { tools.setPlace(noteId, null); closeDialog(); }}>{t('Remove')}</button>}
      {err && <p className="error" role="alert">{err}</p>}
      <p className="muted">The browser asks for permission first. The position is rounded to about 11 metres and saved in the note; if you sync, it goes to your sync server with the note (and is encrypted with it on an end-to-end encrypted account). Opening the map link loads OpenStreetMap.</p>
    </Dialog>
  );
}

/** C03: rename, merge or remove tags across every note. */
export function ManageTagsDialog() {
  const notes = useStore((s) => s.notes);
  const tree = buildTagTree(Object.values(notes).filter((n) => n.state !== 'trashed'));
  const [editing, setEditing] = useState<string | null>(null); const [name, setName] = useState('');
  const flat: { node: TagNode; depth: number }[] = [];
  const walk = (ns: TagNode[], d: number) => ns.forEach((n) => { flat.push({ node: n, depth: d }); walk(n.children, d + 1); });
  walk(tree, 0);
  return (
    <Dialog title="Manage tags" size="md" onClose={closeDialog}>
      <p className="muted">Renaming moves the tag and everything under it. Use an existing name to merge two tags. Writing “science/chem” puts a tag under another.</p>
      {flat.length === 0 && <p className="empty-line">No tags yet. Add one from a note.</p>}
      <ul className="tag-manage">
        {flat.map(({ node, depth }) => (
          <li key={node.path} style={{ paddingInlineStart: depth * 18 }}>
            {editing === node.path ? (
              <form className="row-gap" onSubmit={(e) => { e.preventDefault(); if (normalizeTag(name)) { renameTag(node.path, name); setEditing(null); } }}>
                <label className="sr-only" htmlFor="tag-new">New name for {node.path}</label>
                <input id="tag-new" className="field" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                <button type="submit" className="btn btn-primary">{t('Save')}</button><button type="button" className="btn btn-quiet" onClick={() => setEditing(null)}>{t('Cancel')}</button>
              </form>
            ) : (
              <><span className="tm-name">#{node.path}</span> <span className="muted">{node.count} note{node.count === 1 ? '' : 's'}</span>
                <button type="button" className="btn btn-quiet" aria-label={`Rename ${node.path}`} onClick={() => { setEditing(node.path); setName(node.path); }}>{t('Rename')}</button>
                <button type="button" className="btn btn-quiet danger-text" aria-label={`Remove ${node.path}`} onClick={() => openDialog({ kind: 'confirm', title: `Remove #${node.path}?`, body: `It is taken off ${node.count} note${node.count === 1 ? '' : 's'}${node.children.length ? ' along with the tags under it' : ''}. The notes stay.`, confirmLabel: 'Remove tag', danger: true, run: () => { deleteTag(node.path); openDialog({ kind: 'tags' }); } })}>{t('Remove')}</button></>
            )}
          </li>))}
      </ul>
    </Dialog>
  );
}

/** B07: put a video or map from a few well-known sites into the note. Off until the person allows it. */
export function WebEmbedDialog({ noteId }: { noteId: string }) {
  const on = useStore((s) => s.prefs.webEmbeds); const [url, setUrl] = useState(''); const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog title="Embed a web page" size="md" onClose={closeDialog}>
      <p>Works with YouTube, Vimeo, Loom and Google Maps embed links. The page is not contacted until you press Load inside the note.</p>
      <label className="check-row"><input type="checkbox" checked={on} onChange={(e) => setWebEmbeds(e.target.checked)} /> Allow embeds to load (those sites can see that you opened the note)</label>
      <form className="row-gap" onSubmit={(e) => { e.preventDefault(); const em = toEmbed(url); if (!em) { setErr('That link is not from a supported site, or is not a video or embed link.'); return; } window.dispatchEvent(new CustomEvent('marginalia:insert-webembed', { detail: { noteId, attrs: em } })); closeDialog(); }}>
        <label className="label" htmlFor="we-url">{t('Link')}</label><input id="we-url" className="field" value={url} onChange={(e) => { setUrl(e.target.value); setErr(null); }} placeholder="https://www.youtube.com/watch?v=…" />
        <button type="submit" className="btn btn-primary" disabled={!url.trim()}>Add to note</button>
      </form>
      {err && <p className="error" role="alert">{err}</p>}
    </Dialog>
  );
}
