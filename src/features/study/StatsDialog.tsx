import { useMemo } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, openDialog } from '../../state/actions';
import { allCards } from '../../state/cardsCache';
import { breakdown, dailyCounts, focusMinutes, forecast, retentionRate, streak } from '../../domain/stats';
import { addDays, dateKey, shortDate } from '../../domain/dates';

function Bars({ data, label, unit, today }: { data: { date: string; count: number }[]; label: string; unit: string; today: string }) {
  const peak = Math.max(1, ...data.map((d) => d.count));
  return (
    <ol className="bars" aria-label={label}>
      {data.map((d) => (
        <li key={d.date} title={`${shortDate(d.date, today)}: ${d.count} ${unit}`}>
          <span className="bar" style={{ height: `${Math.max(d.count ? 6 : 0, (d.count / peak) * 100)}%` }} />
          <span className="sr-only">{shortDate(d.date, today)}: {d.count} {unit}.</span>
        </li>
      ))}
    </ol>
  );
}

/** Local-only study figures: how many cards are in each stage, what is coming, and how steady the habit is. */
export function StatsDialog() {
  const notes = useStore((s) => s.notes);
  const states = useStore((s) => s.cardStates);
  const log = useStore((s) => s.reviewLog);
  const focus = useStore((s) => s.focusLog);
  const today = dateKey();
  const d = useMemo(() => {
    const ids = allCards(Object.values(notes)).map((c) => c.id);
    const monthAgo = Date.now() - 30 * 86_400_000;
    return {
      b: breakdown(ids, states),
      last30: dailyCounts(log, today, 30),
      next14: forecast(ids, states, today, 14),
      streak: streak(log, today),
      retention: retentionRate(log, monthAgo),
      todayCount: log.filter((r) => dateKey(new Date(r.at)) === today).length,
      focusToday: focusMinutes(focus, today),
      focusWeek: Array.from({ length: 7 }, (_, i) => focusMinutes(focus, addDays(today, -i))).reduce((a, x) => a + x, 0),
    };
  }, [notes, states, log, focus, today]);
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const stat = (value: string, label: string) => <div className="stat"><strong>{value}</strong><span>{label}</span></div>;
  return (
    <Dialog title="Study statistics" size="md" onClose={closeDialog}>
      <div className="stats">
        {log.length === 0 && d.b.total === 0 ? (
          <p className="muted">Nothing to show yet. Write a flashcard and review it, and your figures appear here. They stay on this device.</p>
        ) : (
          <>
            <div className="stat-row">
              {stat(String(d.todayCount), 'answered today')}
              {stat(`${d.streak.current} day${d.streak.current === 1 ? '' : 's'}`, `current streak (best ${d.streak.best})`)}
              {stat(d.retention === null ? '–' : pct(d.retention), 'remembered, last 30 days')}
            </div>
            <h3>Your cards</h3>
            <p className="stat-line">{d.b.total} in total: <strong>{d.b.fresh}</strong> new, <strong>{d.b.learning}</strong> learning, <strong>{d.b.young}</strong> young (under 3 weeks), <strong>{d.b.mature}</strong> mature.</p>
            <h3>Answers per day, last 30 days</h3>
            <Bars data={d.last30} label="Answers per day over the last 30 days" unit="answers" today={today} />
            <h3>Due in the next 14 days</h3>
            <Bars data={d.next14} label="Cards due per day over the next 14 days" unit="due" today={today} />
          </>
        )}
        <h3>Focus time</h3>
        <p className="stat-line"><strong>{d.focusToday}</strong> minutes today, <strong>{d.focusWeek}</strong> in the last 7 days. <button type="button" className="link-btn" onClick={() => openDialog({ kind: 'timer' })}>Open the timer</button></p>
        <p className="muted small">Figures are kept only on this device and are included in your backup file.</p>
      </div>
    </Dialog>
  );
}
