import { useMemo, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { useStore } from '../../state/store';
import { openDay, openNote, setDrawer } from '../../state/actions';
import { tasksOf } from '../../state/taskCache';
import { monthGrid, emptyDay, type DayItems } from '../../domain/calendar';
import { dateKey, isDateKey, longDate, parseKey } from '../../domain/dates';
import { displayTitle } from '../../domain/notes';
import { Icon } from '../../ui/Icon';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function plural(n: number, one: string, many = `${one}s`) { return `${n} ${n === 1 ? one : many}`; }

/** A month at a glance: notes edited, tasks due and exams, with the chosen day listed underneath. */
export function CalendarPane() {
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const today = dateKey();
  const [sel, setSel] = useState(today);
  const [month, setMonth] = useState(() => { const d = parseKey(today); return { y: d.getFullYear(), m: d.getMonth() }; });
  const weeks = useMemo(() => monthGrid(month.y, month.m), [month]);

  const byDay = useMemo(() => {
    const map = new Map<string, DayItems>();
    const get = (k: string) => { let v = map.get(k); if (!v) { v = emptyDay(); map.set(k, v); } return v; };
    const range = new Set(weeks.flat());
    for (const n of Object.values(notes)) {
      if (n.state !== 'active') continue;
      const k = dateKey(new Date(n.updatedAt));
      const daily = isDateKey(n.properties.daily) ? (n.properties.daily as string) : null;
      if (range.has(k)) get(k).notes.push({ id: n.id, title: displayTitle(n), daily: false });
      if (daily && range.has(daily) && daily !== k) get(daily).notes.push({ id: n.id, title: displayTitle(n), daily: true });
      else if (daily && daily === k) { const e = get(k).notes.find((x) => x.id === n.id); if (e) e.daily = true; }
      for (const t of tasksOf(n)) if (t.due && range.has(t.due)) get(t.due).tasks.push({ noteId: n.id, text: t.text, checked: t.checked });
    }
    for (const b of Object.values(notebooks)) {
      if (b.state !== 'active' || b.examDate === null) continue;
      const k = dateKey(new Date(b.examDate));
      if (range.has(k)) get(k).exams.push({ notebookId: b.id, name: b.name });
    }
    return map;
  }, [notes, notebooks, weeks]);

  const shift = (d: number) => setMonth(({ y, m }) => { const x = new Date(y, m + d, 1); return { y: x.getFullYear(), m: x.getMonth() }; });
  const goToday = () => { const d = parseKey(today); setMonth({ y: d.getFullYear(), m: d.getMonth() }); setSel(today); };
  const label = new Date(month.y, month.m, 1).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });
  const day = byDay.get(sel) ?? emptyDay();
  const describe = (k: string) => {
    const it = byDay.get(k);
    const parts = it ? [it.notes.length && plural(it.notes.length, 'note'), it.tasks.length && `${plural(it.tasks.length, 'task')} due`, it.exams.length && plural(it.exams.length, 'exam')].filter(Boolean) : [];
    return `${longDate(k)}${k === today ? ' (today)' : ''}${parts.length ? `: ${parts.join(', ')}` : ''}`;
  };

  return (
    <section className="list-pane" aria-label="Calendar">
      <header className="list-head">
        <button type="button" className="icon-btn drawer-open" aria-label="Open library menu" onClick={() => setDrawer(true)}><Icon name="menu" /></button>
        <h1 className="list-title">Calendar</h1>
        <span className="spacer" />
        <button type="button" className="btn btn-quiet btn-sm" onClick={goToday}>Today</button>
      </header>
      <div className="list-scroll">
        <div className="cal">
          <div className="cal-nav">
            <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="back" /></button>
            <h2 className="cal-month" aria-live="polite">{label}</h2>
            <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><Icon name="chevR" /></button>
          </div>
          <div className="cal-grid" role="grid" aria-label={label}>
            <div className="cal-row cal-head" role="row">{WEEKDAYS.map((d) => <span key={d} role="columnheader" className="cal-dow">{d}</span>)}</div>
            {weeks.map((w) => (
              <div className="cal-row" role="row" key={w[0]}>
                {w.map((k) => {
                  const it = byDay.get(k);
                  const out = parseKey(k).getMonth() !== month.m;
                  return (
                    <span role="gridcell" key={k} aria-selected={k === sel}>
                      <button type="button" className={`cal-day${k === sel ? ' sel' : ''}${k === today ? ' today' : ''}${out ? ' out' : ''}`} aria-label={describe(k)} aria-current={k === today ? 'date' : undefined} onClick={() => setSel(k)}>
                        <span className="cal-num">{Number(k.slice(8))}</span>
                        <span className="cal-dots" aria-hidden="true">
                          {it && it.notes.length > 0 && <i className="dot-note" />}
                          {it && it.tasks.length > 0 && <i className="dot-task" />}
                          {it && it.exams.length > 0 && <i className="dot-exam" />}
                        </span>
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="cal-key" aria-hidden="true"><i className="dot-note" /> notes edited <i className="dot-task" /> tasks due <i className="dot-exam" /> exams</p>
          <section className="cal-agenda" aria-label={`Agenda for ${longDate(sel)}`} aria-live="polite">
            <h2>{longDate(sel)}</h2>
            {day.exams.length + day.tasks.length + day.notes.length === 0 && <p className="muted">Nothing on this day.</p>}
            {day.exams.length > 0 && <ul className="agenda-list">{day.exams.map((x) => <li key={x.notebookId} className="agenda-exam"><Icon name="school" size={16} /> Exam: {x.name}</li>)}</ul>}
            {day.tasks.length > 0 && (
              <>
                <h3>Tasks due</h3>
                <ul className="agenda-list">{day.tasks.map((t, i) => <li key={i} className={t.checked ? 'done' : undefined}><button type="button" className="link-btn" onClick={() => openNote(t.noteId)}>{t.text || 'Task'}{t.checked ? ' (done)' : ''}</button></li>)}</ul>
              </>
            )}
            {day.notes.length > 0 && (
              <>
                <h3>{t('Notes')}</h3>
                <ul className="agenda-list">{day.notes.map((n) => <li key={n.id}><button type="button" className="link-btn" onClick={() => openNote(n.id)}>{n.title}</button>{n.daily ? <span className="muted"> · daily note</span> : null}</li>)}</ul>
              </>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => openDay(sel)}><Icon name="calendar" size={16} /> Open the daily note for this day</button>
          </section>
        </div>
      </div>
    </section>
  );
}
