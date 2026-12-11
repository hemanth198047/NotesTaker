import { useEffect, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, openDialog, toast, tools } from '../../state/actions';
import { formatCitation } from '../../domain/citation';
import { mapLink, placeOf, type Place } from '../../domain/place';
import type { DoiInfo } from '../../sync/engine';

/** Insert a reference from a DOI (G14). The DOI goes to Crossref through the sync server, only when the person presses Look up. */
export function CiteDialog({ noteId }: { noteId: string }) {
  const account = useStore((s) => s.sync.account);
  const [doi, setDoi] = useState(''); const [info, setInfo] = useState<DoiInfo | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog title="Insert a citation" size="md" onClose={closeDialog}>
      {!account ? (<><p>Looking up a DOI goes through your sync server. Sign in to it first.</p><button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'sync' })}>Open Sync</button></>) : (
        <>
          <form className="row-gap" onSubmit={(e) => { e.preventDefault(); setBusy(true); setErr(null); setInfo(null); tools.doi(doi).then(setInfo, (x) => setErr(x instanceof Error ? x.message : 'Look-up failed.')).finally(() => setBusy(false)); }}>
            <label className="label" htmlFor="doi">DOI</label><input id="doi" className="field" value={doi} onChange={(e) => setDoi(e.target.value)} placeholder="10.1000/xyz123 or https://doi.org/…" required />
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Looking up…' : 'Look up'}</button>
          </form>
          <p className="muted">Only the DOI is sent, to the Crossref service, by your server.</p>
          {err && <p className="error" role="alert">{err}</p>}
          {info && (<div role="status"><p className="ai-out">{formatCitation(info)}</p><p className="muted">Check it against the paper: records can be incomplete.</p>
            <button type="button" className="btn btn-primary" onClick={() => { tools.insert(noteId, [formatCitation(info)]); toast('Citation added to the end of the note', 'success'); closeDialog(); }}>Add to the note</button></div>)}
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
      {cur && <button type="button" className="btn btn-quiet danger-text" onClick={() => { tools.setPlace(noteId, null); closeDialog(); }}>Remove</button>}
      {err && <p className="error" role="alert">{err}</p>}
      <p className="muted">The browser asks for permission first. The position is rounded to about 11 metres and saved in the note; if you sync, it goes to your sync server with the note (and is encrypted with it on an end-to-end encrypted account). Opening the map link loads OpenStreetMap.</p>
    </Dialog>
  );
}
