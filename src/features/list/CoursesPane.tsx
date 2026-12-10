import { useMemo } from 'react';
import { useStore } from '../../state/store';
import { goView, openDialog, setDrawer, setExamDate } from '../../state/actions';
import { courseCards, courseNotes } from '../../state/courses';
import { buildNotebookTree, type NotebookNode } from '../../domain/notebooks';
import { studyPlan, type StudyPlan } from '../../domain/exam';
import { dateKey, shortDate } from '../../domain/dates';
import { Icon } from '../../ui/Icon';

function flat(nodes: NotebookNode[]): NotebookNode[] { return nodes.flatMap((n) => [n, ...flat(n.children)]); }

function planLine(p: StudyPlan, cards: number): string {
  if (p.status === 'past') return 'The exam date has passed.';
  if (cards === 0) return 'There are no flashcards in this notebook yet. Write Question:: Answer lines in its notes and the plan appears here.';
  if (p.status !== 'active') return '';
  const when = p.daysLeft === 0 ? 'The exam is today.' : p.daysLeft === 1 ? 'The exam is tomorrow.' : `${p.daysLeft} days to go.`;
  if (p.unseen === 0) return `${when} You have seen every card at least once.`;
  return `${when} Start ${p.perDay} new card${p.perDay === 1 ? '' : 's'} a day to see all ${p.unseen} unseen ones in time.`;
}

/** One card per notebook: how much is in it, what is due, and a day-by-day plan when an exam date is set. */
export function CoursesPane() {
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const states = useStore((s) => s.cardStates);
  const ready = useStore((s) => s.ready);
  const today = dateKey();
  const rows = useMemo(() => {
    const all = Object.values(notebooks).filter((b) => b.state === 'active');
    const list = Object.values(notes);
    return flat(buildNotebookTree(all)).map((node) => {
      const nb = node.notebook;
      const cards = courseCards(nb.id, list, all);
      const ids = cards.map((c) => c.id);
      const plan = studyPlan(ids, states, nb.examDate, today);
      const now = Date.now();
      const due = ids.filter((id) => states[id] && states[id].reps > 0 && states[id].due <= now).length;
      return { node, noteCount: courseNotes(nb.id, list, all).length, cardCount: ids.length, due, plan };
    });
  }, [notes, notebooks, states, today]);
  const upcoming = rows.filter((r) => r.node.notebook.examDate !== null && r.plan.status === 'active').sort((a, b) => a.plan.daysLeft - b.plan.daysLeft)[0];

  return (
    <section className="list-pane" aria-label="Courses">
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">Courses</h1>
        <span className="list-count">{ready ? `${rows.length} notebook${rows.length === 1 ? '' : 's'}` : ''}</span>
        <span className="spacer" />
        <button type="button" className="icon-btn new-btn" aria-label="New notebook" title="New notebook" onClick={() => openDialog({ kind: 'notebook', id: null })}><Icon name="plus" /></button>
      </header>
      <p className="list-note"><Icon name="info" size={16} /><span>Each notebook is a course. Set an exam date and the plan shows how many new cards to learn each day.</span></p>
      <div className="list-scroll">
        {rows.length === 0 ? (
          <div className="empty">
            <div className="empty-art" aria-hidden="true"><Icon name="school" size={28} /></div>
            <h2>No courses yet</h2>
            <p>Make a notebook for each subject. Its notes, cards and exam date show up here.</p>
            <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'notebook', id: null })}><Icon name="plus" size={18} /> New notebook</button>
          </div>
        ) : (
          <>
            {upcoming && <p className="course-next" role="status">Next exam: <strong>{upcoming.node.notebook.name}</strong>, {shortDate(dateKey(new Date(upcoming.node.notebook.examDate!)), today)}</p>}
            <ul className="course-list">
              {rows.map(({ node, noteCount, cardCount, due, plan }) => {
                const nb = node.notebook;
                const examKey = nb.examDate !== null ? dateKey(new Date(nb.examDate)) : '';
                const peak = Math.max(1, ...plan.days.map((d) => d.newCards + d.due));
                return (
                  <li key={nb.id} className="course" style={{ '--nb': `var(--hue-${nb.hue % 8})`, marginLeft: node.depth * 14 } as React.CSSProperties}>
                    <div className="course-head">
                      <span className="nb-dot" aria-hidden="true" style={{ background: `var(--hue-${nb.hue % 8})` }} />
                      <h2 className="course-name">{nb.name}</h2>
                    </div>
                    <p className="course-stats">{noteCount} note{noteCount === 1 ? '' : 's'} · {cardCount} card{cardCount === 1 ? '' : 's'} · <strong>{due} due</strong></p>
                    <label className="course-exam">
                      <span>Exam date</span>
                      <input type="date" value={examKey} onChange={(e) => setExamDate(nb.id, e.target.value || null)} aria-label={`Exam date for ${nb.name}`} />
                      {examKey && <button type="button" className="btn btn-quiet btn-sm" onClick={() => setExamDate(nb.id, null)} aria-label={`Clear the exam date for ${nb.name}`}>Clear</button>}
                    </label>
                    {plan.status !== 'none' && <p className="course-plan">{planLine(plan, cardCount)}</p>}
                    {plan.status === 'active' && cardCount > 0 && plan.days.length > 1 && (
                      <ol className="plan-bars" aria-label={`Study plan for ${nb.name}`}>
                        {plan.days.map((d) => (
                          <li key={d.date} title={`${shortDate(d.date, today)}: ${d.newCards} new, ${d.due} due`}>
                            <span className="plan-bar"><span className="plan-due" style={{ height: `${(d.due / peak) * 100}%` }} /><span className="plan-new" style={{ height: `${(d.newCards / peak) * 100}%` }} /></span>
                            <span className="sr-only">{shortDate(d.date, today)}: {d.newCards} new cards, {d.due} due.</span>
                            <span className="plan-day" aria-hidden="true">{d.date === today ? 'Today' : Number(d.date.slice(8))}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                    <div className="course-actions">
                      <button type="button" className="btn btn-primary btn-sm" disabled={cardCount === 0} onClick={() => openDialog({ kind: 'review', notebookId: nb.id })}><Icon name="cards" size={16} /> Review</button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => goView({ kind: 'notebook', id: nb.id })}>Open notes</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
