import { useEffect, useState } from 'react';
import type { PropDef, PropValue } from '../../domain/props';
import { rollupValue } from '../../domain/props';
import { useStore } from '../../state/store';
import { displayTitle } from '../../domain/notes';

/** One editor for any property type. Calls onChange with the new value (undefined clears it). */
function RelationInput({ def, value, onChange, label, noteId }: { def: PropDef; value: PropValue | undefined; onChange: (v: unknown) => void; label: string; noteId?: string }) {
  const notes = useStore((s) => s.notes);
  const cur = Array.isArray(value) ? value : [];
  const options = Object.values(notes).filter((n) => n.state === 'active' && n.id !== noteId && !cur.includes(n.id)).sort((a, b) => displayTitle(a).localeCompare(displayTitle(b))).slice(0, 200);
  return (
    <span className="prop-multi" role="group" aria-label={label}>
      {cur.map((id) => <span key={id} className="prop-chip">{notes[id] ? displayTitle(notes[id]) : 'Missing note'} <button type="button" className="chip-x" aria-label={`Remove ${notes[id] ? displayTitle(notes[id]) : 'missing note'} from ${def.name}`} onClick={() => onChange(cur.filter((x) => x !== id))}>×</button></span>)}
      <select className="prop-in" aria-label={`Add a note to ${def.name}`} value="" onChange={(e) => { if (e.target.value) onChange([...cur, e.target.value]); }}>
        <option value="">Add a note…</option>{options.map((n) => <option key={n.id} value={n.id}>{displayTitle(n)}</option>)}
      </select>
    </span>);
}
function RollupCell({ def, noteId, label }: { def: PropDef; noteId?: string; label: string }) {
  const notes = useStore((s) => s.notes); const defs = useStore((s) => s.propDefs);
  const n = noteId ? notes[noteId] : undefined; const v = n ? rollupValue(def, n, notes, defs) : undefined;
  return <output className="prop-roll" aria-label={`${label}, calculated`}>{v === undefined ? '—' : String(v)}</output>;
}
export function PropInput({ def, value, onChange, label, noteId }: { def: PropDef; value: PropValue | undefined; onChange: (v: unknown) => void; label: string; noteId?: string }) {
  const [draft, setDraft] = useState(typeof value === 'string' || typeof value === 'number' ? String(value) : '');
  useEffect(() => { setDraft(typeof value === 'string' || typeof value === 'number' ? String(value) : ''); }, [value]);
  const commit = () => { if (draft !== (value === undefined ? '' : String(value))) onChange(draft === '' ? undefined : draft); };
  switch (def.type) {
    case 'relation': return <RelationInput def={def} value={value} onChange={onChange} label={label} noteId={noteId} />;
    case 'rollup': return <RollupCell def={def} noteId={noteId} label={label} />;
    case 'checkbox': return <input type="checkbox" aria-label={label} checked={value === true} onChange={(e) => onChange(e.target.checked ? true : undefined)} />;
    case 'select': return (
      <select className="prop-in" aria-label={label} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">—</option>{def.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>);
    case 'multi': {
      const cur = Array.isArray(value) ? value : [];
      return (
        <span className="prop-multi" role="group" aria-label={label}>
          {def.options.length === 0 && <span className="muted">No choices yet</span>}
          {def.options.map((o) => (
            <label key={o} className="prop-chip"><input type="checkbox" checked={cur.includes(o)} onChange={(e) => onChange(e.target.checked ? [...cur, o] : cur.filter((x) => x !== o))} /> {o}</label>
          ))}
        </span>);
    }
    default: return (
      <input className="prop-in" aria-label={label} type={def.type === 'number' ? 'number' : def.type === 'date' ? 'date' : def.type === 'url' ? 'url' : 'text'}
        inputMode={def.type === 'number' ? 'decimal' : undefined} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }} />);
  }
}
