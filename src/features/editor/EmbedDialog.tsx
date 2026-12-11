import { useMemo, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, editNote, toast } from '../../state/actions';
import { displayTitle } from '../../domain/notes';
import { ensureBlockIds, listBlocks } from '../../domain/blockIds';

/** Pick a note, then one of its blocks, to show inside this note. */
export function EmbedDialog({ noteId }: { noteId: string }) {
  const notes = useStore((s) => s.notes);
  const [q, setQ] = useState(''); const [pick, setPick] = useState<string | null>(null);
  const list = useMemo(() => Object.values(notes).filter((n) => n.state === 'active' && n.id !== noteId && (!q.trim() || displayTitle(n).toLowerCase().includes(q.trim().toLowerCase()))).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40), [notes, q, noteId]);
  const src = pick ? notes[pick] : null;
  const blocks = useMemo(() => (src ? listBlocks(ensureBlockIds(src.doc as never)) : []), [src]);
  const [asLink, setAsLink] = useState(false);
  const choose = (id: string, text: string) => {
    if (!src) return;
    const withIds = ensureBlockIds(src.doc as never);
    if (withIds !== (src.doc as unknown)) editNote(src.id, { doc: withIds as never }); // the source needs stable ids before anything can point at it
    if (asLink) {
      window.dispatchEvent(new CustomEvent('marginalia:insert-blocklink', { detail: { noteId, attrs: { noteId: src.id, blockId: id, title: displayTitle(src) } } }));
      toast('Link to that paragraph added', 'success'); closeDialog(); return;
    }
    window.dispatchEvent(new CustomEvent('marginalia:insert-embed', { detail: { noteId, attrs: { noteId: src.id, blockId: id, title: displayTitle(src), text: text.slice(0, 1000) } } }));
    toast('Block embedded. It follows the original.', 'success'); closeDialog();
  };
  return (
    <Dialog title="Embed a block" size="md" onClose={closeDialog}>
      {!src ? (
        <div className="embed-pick">
          <label>Find a note <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Part of the title" data-autofocus /></label>
          {list.length === 0 ? <p className="muted">No other notes match.</p> : <ul className="pick-list">{list.map((n) => <li key={n.id}><button type="button" className="pick-item" onClick={() => setPick(n.id)}>{displayTitle(n)}</button></li>)}</ul>}
        </div>
      ) : (
        <div className="embed-pick">
          <p><button type="button" className="link-btn" onClick={() => setPick(null)}>← Other notes</button></p>
          <h3 className="h-sm">{displayTitle(src)}</h3>
          <label className="check-row"><input type="checkbox" checked={asLink} onChange={(e) => setAsLink(e.target.checked)} /> Add a link that jumps to the paragraph, not a copy of it</label>
          {blocks.length === 0 ? <p className="muted">This note has no text blocks to embed.</p> : <ul className="pick-list">{blocks.map((b) => <li key={b.id}><button type="button" className="pick-item" onClick={() => choose(b.id, b.text)}>{b.text}</button></li>)}</ul>}
        </div>
      )}
    </Dialog>
  );
}
