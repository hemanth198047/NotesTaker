import { useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { addProp, closeDialog, deleteProp, updateProp, openDialog } from '../../state/actions';
import { PROP_TYPES, ROLLUP_FNS, columnType, type PropType } from '../../domain/props';

/** Names, types and choices of the properties every note can have. */
export function PropsDialog() {
  const defs = useStore((s) => s.propDefs);
  const [name, setName] = useState(''); const [type, setType] = useState<PropType>('text'); const [options, setOptions] = useState(''); const [relId, setRelId] = useState(''); const [tgtId, setTgtId] = useState(''); const [fn, setFn] = useState('sum');
  const optList = (t: string) => t.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
  const choiceLike = type === 'select' || type === 'multi';
  return (
    <Dialog title="Properties" size="lg" onClose={closeDialog}>
      <div className="props-dialog">
        <p className="muted">A property is a labelled field on every note, such as Status or Due date. Values are set in the note, or in the table.</p>
        {defs.length > 0 && (
          <ul className="props-list">
            {defs.map((d) => (
              <li key={d.id}>
                <label>Name <input defaultValue={d.name} aria-label={`Name of ${d.name}`} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== d.name) void updateProp(d.id, { name: e.target.value }); else e.target.value = d.name; }} /></label>
                <span className="muted">{columnType(d)}</span>
                {(d.type === 'select' || d.type === 'multi') && (
                  <label>Choices, one per line <textarea rows={3} defaultValue={d.options.join('\n')} aria-label={`Choices for ${d.name}`} onBlur={(e) => { const next = optList(e.target.value); if (next.join('\n') !== d.options.join('\n')) void updateProp(d.id, { options: next }); }} /></label>
                )}
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => openDialog({ kind: 'confirm', title: `Delete the property “${d.name}”?`, body: 'Its values are removed from every note. The notes themselves stay.', confirmLabel: 'Delete property', danger: true, run: () => void deleteProp(d.id) })}>Delete {d.name}</button>
              </li>))}
          </ul>)}
        <form className="props-add" onSubmit={(e) => { e.preventDefault(); void addProp(name, type, type === 'rollup' ? [relId, fn === 'count' ? (tgtId || relId) : tgtId, fn] : optList(options)).then((d) => { if (d) { setName(''); setOptions(''); } }); }}>
          <h3 className="h-sm">Add a property</h3>
          <label>Name <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Status" /></label>
          <label>Type <select value={type} onChange={(e) => setType(e.target.value as PropType)}>{PROP_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}</select></label>
          {type === 'rollup' && (
            <div className="row-gap">
              <label>Related notes from <select value={relId} onChange={(e) => setRelId(e.target.value)}><option value="">{t('Choose…')}</option>{defs.filter((d) => d.type === 'relation').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label>Calculate <select value={fn} onChange={(e) => setFn(e.target.value)}>{ROLLUP_FNS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
              {fn !== 'count' && <label>of the number property <select value={tgtId} onChange={(e) => setTgtId(e.target.value)}><option value="">{t('Choose…')}</option>{defs.filter((d) => d.type === 'number').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
              {defs.every((d) => d.type !== 'relation') && <p className="muted">Add a “Related notes” property first.</p>}
            </div>)}
          {choiceLike && <label>Choices, one per line <textarea rows={3} value={options} onChange={(e) => setOptions(e.target.value)} placeholder={'To do\nDoing\nDone'} /></label>}
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || (type === 'rollup' && (!relId || (fn !== 'count' && !tgtId)))}>Add property</button>
        </form>
      </div>
    </Dialog>
  );
}
