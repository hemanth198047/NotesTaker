import { useEffect, useState } from 'react';
import type { PropDef, PropValue } from '../../domain/props';

/** One editor for any property type. Calls onChange with the new value (undefined clears it). */
export function PropInput({ def, value, onChange, label }: { def: PropDef; value: PropValue | undefined; onChange: (v: unknown) => void; label: string }) {
  const [draft, setDraft] = useState(typeof value === 'string' || typeof value === 'number' ? String(value) : '');
  useEffect(() => { setDraft(typeof value === 'string' || typeof value === 'number' ? String(value) : ''); }, [value]);
  const commit = () => { if (draft !== (value === undefined ? '' : String(value))) onChange(draft === '' ? undefined : draft); };
  switch (def.type) {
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
