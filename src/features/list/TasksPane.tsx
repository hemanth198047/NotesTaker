import { useMemo, useState } from 'react';
import { useStore } from '../../state/store';
import { newNote, completeTaskIn, reopenTaskIn, setTaskDueIn, setDrawer, openNote } from '../../state/actions';
import { tasksOf } from '../../state/taskCache';
import { groupOf, type Task, type TaskGroup } from '../../domain/tasks';
import { dateKey, shortDate } from '../../domain/dates';
import { displayTitle } from '../../domain/notes';
import { Icon } from '../../ui/Icon';

interface Row extends Task { noteId: string; noteTitle: string }
const ORDER: { id: TaskGroup; label: string }[] = [
  { id: 'overdue', label: 'Overdue' }, { id: 'today', label: 'Today' }, { id: 'upcoming', label: 'Upcoming' }, { id: 'nodate', label: 'No date' }, { id: 'done', label: 'Completed' },
];

/** Every checklist item in every note, grouped by when it is due. Changes are written back into the note. */
export function TasksPane() {
  const notes = useStore((s) => s.notes);
  const route = useStore((s) => s.route);
  const ready = useStore((s) => s.ready);
  const [showDone, setShowDone] = useState(false);
  const today = dateKey();
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const n of Object.values(notes)) {
      if (n.state !== 'active') continue;
      for (const t of tasksOf(n)) out.push({ ...t, noteId: n.id, noteTitle: displayTitle(n) });
    }
    return out;
  }, [notes]);
  const groups = ORDER.map((g) => ({ ...g, rows: rows.filter((r) => groupOf(r, today) === g.id).sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || a.noteTitle.localeCompare(b.noteTitle)) }));
  const open = rows.filter((r) => !r.checked).length;
  return (
    <section className="list-pane" aria-label="Tasks">
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">Tasks</h1>
        <span className="list-count" aria-live="polite">{ready ? `${open} open` : ''}</span>
        <span className="spacer" />
        <button type="button" className="icon-btn new-btn" aria-label="New note" title="New note (N)" onClick={() => newNote()}><Icon name="plus" /></button>
      </header>
      <p className="list-note"><Icon name="info" size={16} /><span>Checklist items from all notes. Add <code>due:2026-12-31</code> and <code>repeat:weekly</code> to an item, or set a date here.</span></p>
      <div className="list-scroll">
        {rows.length === 0 ? (
          <div className="empty">
            <div className="empty-art" aria-hidden="true"><Icon name="checklist" size={28} /></div>
            <h2>No tasks yet</h2>
            <p>Type “- [ ] ” in any note to start a checklist. Every item shows up here.</p>
          </div>
        ) : groups.map((g) => {
          if (g.id === 'done' && !g.rows.length) return null;
          if (g.id === 'done' && !showDone) return <div key={g.id} className="task-group"><button type="button" className="btn btn-quiet btn-sm" onClick={() => setShowDone(true)}>Show {g.rows.length} completed</button></div>;
          if (!g.rows.length) return null;
          return (
            <section key={g.id} className="task-group" aria-labelledby={`tg-${g.id}`}>
              <h2 id={`tg-${g.id}`} className={g.id === 'overdue' ? 'overdue' : undefined}>{g.label} <span className="links-count">{g.rows.length}</span></h2>
              <ul className="task-list">
                {g.rows.map((r) => (
                  <li key={`${r.noteId}-${r.index}`} className={`task-row${r.checked ? ' done' : ''}`}>
                    <button type="button" role="checkbox" aria-checked={r.checked} aria-label={`${r.checked ? 'Reopen' : 'Complete'} ${r.text || 'task'}`} className="task-check" onClick={() => (r.checked ? reopenTaskIn(r.noteId, r.index) : completeTaskIn(r.noteId, r.index))}>
                      <Icon name="check" size={14} />
                    </button>
                    <div className="task-body">
                      <span className="task-text">{r.text || <em>Empty task</em>}</span>
                      <a className="task-note" href={`#/tasks/n/${encodeURIComponent(r.noteId)}`} onClick={(e) => { e.preventDefault(); openNote(r.noteId); }} aria-current={route.noteId === r.noteId ? 'true' : undefined}>{r.noteTitle}</a>
                    </div>
                    {!r.checked && (
                      <label className={`task-due${g.id === 'overdue' ? ' overdue' : ''}`}>
                        <span className="sr-only">Due date for {r.text || 'task'}</span>
                        <span aria-hidden="true">{r.due ? shortDate(r.due, today) : 'Set date'}{r.repeat ? ` · ${r.repeat}` : ''}</span>
                        <input type="date" value={r.due ?? ''} onChange={(e) => setTaskDueIn(r.noteId, r.index, e.target.value || null)} />
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
