import { useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, saveQuery, goView } from '../../state/actions';
import { buildNotebookTree, type NotebookNode } from '../../domain/notebooks';
import { SWATCHES } from '../../domain/colors';
import { cleanQuery, emptyQuery, type QueryState, type SmartQuery } from '../../domain/queries';
import { normalizeTags } from '../../domain/tags';

const flat = (nodes: NotebookNode[], out: NotebookNode[] = []): NotebookNode[] => { for (const n of nodes) { out.push(n); flat(n.children, out); } return out; };
const WITHIN = [{ v: 0, l: 'Any time' }, { v: 1, l: 'Today' }, { v: 7, l: 'The last 7 days' }, { v: 30, l: 'The last 30 days' }, { v: 90, l: 'The last 90 days' }];

/** Create or edit a smart folder (a rule), or rename a saved search. */
export function SavedQueryDialog({ id, qkind, seed }: { id: string | null; qkind: 'smart' | 'search'; seed?: Partial<SmartQuery> }) {
  const existing = useStore((s) => (id ? s.savedQueries.find((q) => q.id === id) : undefined));
  const notebooks = useStore((s) => s.notebooks);
  const kind = existing?.kind ?? qkind;
  const [name, setName] = useState(existing?.name ?? '');
  const [q, setQ] = useState<SmartQuery>(() => cleanQuery({ ...emptyQuery(), ...(existing?.query ?? seed) }));
  const [tagText, setTagText] = useState((existing?.query.tags ?? seed?.tags ?? []).join(', '));
  const [err, setErr] = useState('');
  const set = <K extends keyof SmartQuery>(k: K, v: SmartQuery[K]) => setQ((p) => ({ ...p, [k]: v }));
  const books = flat(buildNotebookTree(Object.values(notebooks)));

  const submit = () => {
    if (!name.trim()) { setErr(kind === 'smart' ? 'Give the folder a name, like “Exam revision”.' : 'Give the search a name.'); return; }
    const final = kind === 'smart' ? cleanQuery({ ...q, tags: normalizeTags(tagText.split(/[,\s]+/).map((t) => t.replace(/^#/, '')).filter(Boolean)) }) : cleanQuery(q);
    const saved = saveQuery(id, name, kind, final);
    closeDialog();
    if (!id && kind === 'smart') goView({ kind: 'smart', id: saved });
  };
  const title = kind === 'search' ? (id ? 'Rename saved search' : 'Save this search') : id ? 'Edit smart folder' : 'New smart folder';
  return (
    <Dialog title={title} size="md" onClose={closeDialog}
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" onClick={closeDialog}>{t('Cancel')}</button><button type="button" className="btn btn-primary" onClick={submit}>{id ? 'Save' : kind === 'search' ? 'Save search' : 'Create folder'}</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field-label" htmlFor="sq-name">{t('Name')}</label>
        <input id="sq-name" data-autofocus className="field" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setErr(''); }} placeholder={kind === 'smart' ? 'Exam revision' : 'Mitosis'} autoComplete="off" aria-invalid={!!err} aria-describedby={err ? 'sq-err' : undefined} />
        {err && <p id="sq-err" className="field-error">{err}</p>}
        {kind === 'search' ? (
          <p className="field-hint spaced">Opens the search for “{q.text}”.</p>
        ) : (
          <>
            <p className="field-hint spaced">A smart folder fills itself with every note that matches all of these.</p>
            <label className="field-label spaced" htmlFor="sq-text">Contains the words</label>
            <input id="sq-text" className="field" value={q.text} onChange={(e) => set('text', e.target.value)} placeholder="Optional" autoComplete="off" />
            <label className="field-label spaced" htmlFor="sq-tags">Tagged with all of</label>
            <input id="sq-tags" className="field" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="exam, chem/organic" autoComplete="off" autoCapitalize="none" />
            <label className="field-label spaced" htmlFor="sq-nb">In notebook</label>
            <select id="sq-nb" className="field" value={q.notebookId ?? ''} onChange={(e) => set('notebookId', e.target.value || null)}>
              <option value="">Any notebook</option>
              {books.map((o) => <option key={o.notebook.id} value={o.notebook.id}>{'  '.repeat(o.depth)}{o.notebook.name}</option>)}
            </select>
            <div className="field-row spaced">
              <div>
                <label className="field-label" htmlFor="sq-within">Edited</label>
                <select id="sq-within" className="field" value={q.updatedWithinDays ?? 0} onChange={(e) => set('updatedWithinDays', Number(e.target.value) || null)}>
                  {WITHIN.map((w) => <option key={w.v} value={w.v}>{w.l}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="sq-state">Include</label>
                <select id="sq-state" className="field" value={q.state} onChange={(e) => set('state', e.target.value as QueryState)}>
                  <option value="active">Active notes</option>
                  <option value="archived">Archived only</option>
                  <option value="any">Active and archived</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="sq-color">{t('Colour')}</label>
                <select id="sq-color" className="field" value={q.color ?? ''} onChange={(e) => set('color', e.target.value || null)}>
                  <option value="">Any</option>
                  {SWATCHES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            </div>
            <div className="check-row spaced">
              <label className="check"><input type="checkbox" checked={q.pinned} onChange={(e) => set('pinned', e.target.checked)} /> Pinned only</label>
              <label className="check"><input type="checkbox" checked={q.favorite} onChange={(e) => set('favorite', e.target.checked)} /> Favourites only</label>
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}
