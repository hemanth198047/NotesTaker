import { useState } from 'react';
import { dateLocale } from '../../i18n';
import { useMemo } from 'react';
import { useStore } from '../../state/store';
import { newNote, openNote, openDialog, setDrawer, setDbView, setNoteField } from '../../state/actions';
import { displayTitle } from '../../domain/notes';
import { fieldsOf, runTable, type PropDef } from '../../domain/props';
import { subtreeIds } from '../../domain/notebooks';
import { Icon } from '../../ui/Icon';
import { PropInput } from './PropInput';

/** Notes as rows with typed columns, or as a board of columns by a choice property. */
export function DatabasePane() {
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const defs = useStore((s) => s.propDefs);
  const view = useStore((s) => s.dbView);
  const ready = useStore((s) => s.ready);
  const openId = useStore((s) => s.route.noteId);
  const rows = useMemo(() => {
    const allowed = view.notebookId ? subtreeIds(view.notebookId, Object.values(notebooks)) : null;
    const live = Object.values(notes).filter((n) => n.state === 'active' && (!allowed || (n.notebookId && allowed.has(n.notebookId))));
    return runTable(live, defs, view);
  }, [notes, notebooks, defs, view]);
  const choice = defs.filter((d) => d.type === 'select');
  const groupDef = defs.find((d) => d.id === view.groupBy && d.type === 'select') ?? null;
  const sortLabel = (id: string) => (view.sortBy === id ? (view.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
  const toggleSort = (id: string) => setDbView({ sortBy: id, sortDir: view.sortBy === id && view.sortDir === 'asc' ? 'desc' : 'asc' });
  const cols = [{ id: 'title', name: 'Title' }, ...defs.map((d) => ({ id: d.id, name: d.name })), { id: 'updated', name: 'Edited' }];

  return (
    <section className="db-pane" aria-label="Table and board">
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">Table and board</h1>
        <span className="list-count" aria-live="polite">{ready ? `${rows.length} ${rows.length === 1 ? 'note' : 'notes'}` : ''}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDialog({ kind: 'props' })}>Properties</button>
        <button type="button" className="icon-btn new-btn" aria-label="New note" title="New note (N)" onClick={() => newNote({ notebookId: view.notebookId })}><Icon name="plus" /></button>
      </header>
      <div className="db-tools">
        <div className="seg" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={view.mode === 'table'} className={view.mode === 'table' ? 'on' : ''} onClick={() => setDbView({ mode: 'table' })}>Table</button>
          <button type="button" role="tab" aria-selected={view.mode === 'board'} className={view.mode === 'board' ? 'on' : ''} onClick={() => setDbView({ mode: 'board' })}>Board</button>
        </div>
        <label className="db-field">Notebook
          <select value={view.notebookId ?? ''} onChange={(e) => setDbView({ notebookId: e.target.value || null })}>
            <option value="">All notes</option>
            {Object.values(notebooks).filter((b) => b.state === 'active').sort((a, b) => a.name.localeCompare(b.name)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="db-field db-filter">Filter
          <input type="search" value={view.filter} placeholder={defs[0] ? `words, or ${defs[0].name}=…` : 'words'} onChange={(e) => setDbView({ filter: e.target.value })} />
        </label>
        {view.mode === 'board' && (
          <label className="db-field">Columns by
            <select value={view.groupBy ?? ''} onChange={(e) => setDbView({ groupBy: e.target.value || null })}>
              <option value="">Choose a property</option>
              {choice.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {view.filter && <p className="muted db-hint">Filter words match titles and text. Property filters: <code>name=value</code>, <code>name!=value</code>, <code>name&gt;5</code>, <code>name~part</code>, or just the name for “has a value”. Use quotes for spaces.</p>}
      {!ready ? <div className="sk sk-title" style={{ width: '40%' }} /> : defs.length === 0 ? (
        <div className="empty">
          <div className="empty-art" aria-hidden="true"><Icon name="table" size={28} /></div>
          <h2>Give your notes properties</h2>
          <p>Add a property such as Status, Due date or Course, set it on your notes, then see them here as a table or a board.</p>
          <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'props' })}>Add a property</button>
        </div>
      ) : view.mode === 'table' ? (
        rows.length === 0 ? <div className="empty"><h2>No notes match</h2><p>Clear the filter or choose another notebook.</p></div> : (
          <div className="db-scroll" tabIndex={0} role="region" aria-label="Notes table, scrolls sideways">
            <table className="db-table">
              <thead><tr>{cols.map((c) => (
                <th key={c.id} scope="col" aria-sort={sortLabel(c.id) as 'ascending' | 'descending' | 'none'}>
                  <button type="button" className="db-sort" onClick={() => toggleSort(c.id)}>{c.name}{view.sortBy === c.id && <Icon name={view.sortDir === 'asc' ? 'arrowUp' : 'arrowDown'} size={14} />}</button>
                </th>))}</tr></thead>
              <tbody>{rows.map((n) => {
                const f = fieldsOf(n);
                return (
                  <tr key={n.id} className={n.id === openId ? 'on' : ''}>
                    <th scope="row"><button type="button" className="link-btn" onClick={() => openNote(n.id)}>{displayTitle(n)}</button></th>
                    {defs.map((d) => <td key={d.id}><PropInput def={d} noteId={n.id} value={f[d.id]} label={`${d.name} for ${displayTitle(n)}`} onChange={(v) => setNoteField(n.id, d.id, v)} /></td>)}
                    <td className="muted">{new Date(n.updatedAt).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                  </tr>);
              })}</tbody>
            </table>
          </div>)
      ) : !groupDef ? (
        <div className="empty"><h2>Choose what the columns are</h2><p>{choice.length ? 'Pick a choice property under “Columns by”, such as Status.' : 'A board needs a property of type Choice, such as Status with To do, Doing and Done.'}</p>
          {!choice.length && <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'props' })}>Add a Choice property</button>}</div>
      ) : <Board rows={rows} def={groupDef} />}
    </section>
  );
}

function Board({ rows, def }: { rows: ReturnType<typeof runTable>; def: PropDef }) {
  const [over, setOver] = useState<string | null>(null);
  const columns = [...def.options.map((o) => ({ key: o, label: o })), { key: '', label: 'No value' }];
  return (
    <div className="board" role="list" aria-label={`Board by ${def.name}`}>
      {columns.map((c) => {
        const items = rows.filter((n) => { const v = fieldsOf(n)[def.id]; return (typeof v === 'string' ? v : '') === c.key; });
        return (
          <section key={c.key || '_none'} className={`board-col${over === c.key ? ' drop' : ''}`} onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-marginalia-note')) { e.preventDefault(); setOver(c.key); } }} onDragLeave={() => setOver((o) => (o === c.key ? null : o))} onDrop={(e) => { const id = e.dataTransfer.getData('text/x-marginalia-note'); setOver(null); if (id) { e.preventDefault(); setNoteField(id, def.id, c.key || undefined); } }} role="listitem" aria-label={`${c.label}, ${items.length} ${items.length === 1 ? 'note' : 'notes'}`}>
            <h2>{c.label} <span className="links-count">{items.length}</span></h2>
            <ul>
              {items.map((n) => (
                <li key={n.id} className="board-card" draggable onDragStart={(e) => { e.dataTransfer.setData('text/x-marginalia-note', n.id); e.dataTransfer.effectAllowed = 'move'; }}>
                  <button type="button" className="link-btn" onClick={() => openNote(n.id)}>{displayTitle(n)}</button>
                  <label className="board-move">Move to
                    <select aria-label={`Move ${displayTitle(n)} to column`} value={c.key} onChange={(e) => setNoteField(n.id, def.id, e.target.value || undefined)}>
                      <option value="">No value</option>{def.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </label>
                </li>))}
              {items.length === 0 && <li className="muted board-none">Nothing here</li>}
            </ul>
          </section>);
      })}
    </div>
  );
}


