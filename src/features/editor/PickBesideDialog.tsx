import { useMemo, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, openBeside } from '../../state/actions';
import { displayTitle, previewText } from '../../domain/notes';

/** Choose which note to show next to the open one. */
export function PickBesideDialog() {
  const notes = useStore((s) => s.notes);
  const current = useStore((s) => s.route.noteId);
  const [q, setQ] = useState('');
  const list = useMemo(() => Object.values(notes).filter((n) => n.state !== 'trashed' && n.id !== current && displayTitle(n).toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30), [notes, current, q]);
  return (
    <Dialog title="Open beside" size="sm" onClose={closeDialog}>
      <label className="field-label" htmlFor="beside-q">Find a note</label>
      <input id="beside-q" data-autofocus className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Part of its title" autoComplete="off" />
      <ul className="pick-list" aria-label="Notes">
        {list.length === 0 && <li className="muted pick-empty">No other notes match.</li>}
        {list.map((n) => (
          <li key={n.id}><button type="button" className="pick-item" onClick={() => { openBeside(n.id); closeDialog(); }}><strong>{displayTitle(n)}</strong><span>{previewText(n, 70)}</span></button></li>
        ))}
      </ul>
    </Dialog>
  );
}
