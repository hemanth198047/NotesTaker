import { useStore } from '../../state/store';
import { openDialog, setNoteField } from '../../state/actions';
import { fieldsOf } from '../../domain/props';
import type { Note } from '../../domain/types';
import { PropInput } from '../list/PropInput';

/** The note's property values, folded away until there is something to show or the person opens it. */
export function PropertiesPanel({ note, readOnly }: { note: Note; readOnly: boolean }) {
  const defs = useStore((s) => s.propDefs);
  const f = fieldsOf(note);
  const set = Object.keys(f).length;
  if (defs.length === 0) {
    if (readOnly) return null;
    return <button type="button" className="link-btn prop-add" onClick={() => openDialog({ kind: 'props' })}>Add properties (status, due date, course…)</button>;
  }
  return (
    <details className="prop-panel" open={set > 0 || undefined}>
      <summary>Properties{set > 0 ? ` (${set})` : ''}</summary>
      <dl className="prop-grid">
        {defs.map((d) => (
          <div key={d.id} className="prop-row">
            <dt>{d.name}</dt>
            <dd>{readOnly ? <span>{Array.isArray(f[d.id]) ? (f[d.id] as string[]).join(', ') : f[d.id] === undefined ? '—' : String(f[d.id])}</span> : <PropInput def={d} noteId={note.id} value={f[d.id]} label={d.name} onChange={(v) => setNoteField(note.id, d.id, v)} />}</dd>
          </div>))}
      </dl>
      {!readOnly && <button type="button" className="link-btn" onClick={() => openDialog({ kind: 'props' })}>Manage properties</button>}
    </details>
  );
}
