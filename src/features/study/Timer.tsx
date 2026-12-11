import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, finishTimer, openDialog, setTimerLengths, startTimer, stopTimer } from '../../state/actions';
import { dateKey } from '../../domain/dates';
import { focusMinutes } from '../../domain/stats';

export const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Re-renders every second while a timer runs, and finishes it when the time is up (also after a reload). */
function useRemaining(): number | null {
  const timer = useStore((s) => s.timer);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timer) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [timer]);
  useEffect(() => { if (timer && now >= timer.endsAt) finishTimer(); }, [timer, now]);
  return timer ? timer.endsAt - now : null;
}

/** A small floating clock that is visible whenever a session is running. */
export function TimerPill() {
  const timer = useStore((s) => s.timer);
  const left = useRemaining();
  if (!timer || left === null) return null;
  return (
    <button type="button" className={`timer-pill ${timer.mode}`} onClick={() => openDialog({ kind: 'timer' })} aria-label={`${timer.mode === 'focus' ? 'Focus session' : 'Break'}: ${clock(left)} left. Open the timer.`}>
      <Icon name="timer" size={16} /> <span role="timer" aria-live="off">{clock(left)}</span> <span className="timer-mode">{timer.mode === 'focus' ? 'Focus' : 'Break'}</span>
    </button>
  );
}

export function TimerDialog() {
  const timer = useStore((s) => s.timer);
  const prefs = useStore((s) => s.prefs);
  const focus = useStore((s) => s.focusLog);
  const left = useRemaining();
  const [f, setF] = useState(String(prefs.focusMin));
  const [b, setB] = useState(String(prefs.breakMin));
  const apply = () => setTimerLengths(Number(f), Number(b));
  const today = focusMinutes(focus, dateKey());
  return (
    <Dialog title="Study timer" size="sm" onClose={closeDialog}>
      <div className="timer-body">
        <p className="timer-readout" role="timer" aria-label={timer ? `${clock(left ?? 0)} left` : 'No session running'}>{timer && left !== null ? clock(left) : '–:––'}</p>
        <p className="muted timer-state">{timer ? (timer.mode === 'focus' ? 'Focus session running' : 'Break running') : 'No session running'}</p>
        <div className="timer-lengths">
          <label>Focus (minutes)<input className="field" type="number" min={1} max={180} value={f} onChange={(e) => setF(e.target.value)} onBlur={apply} disabled={!!timer} /></label>
          <label>Break (minutes)<input className="field" type="number" min={1} max={60} value={b} onChange={(e) => setB(e.target.value)} onBlur={apply} disabled={!!timer} /></label>
        </div>
        <div className="timer-actions">
          {timer ? <button type="button" className="btn btn-secondary" onClick={stopTimer}>{t('Stop')}</button> : (
            <>
              <button type="button" className="btn btn-primary" data-autofocus onClick={() => { apply(); startTimer('focus'); }}>Start focus</button>
              <button type="button" className="btn btn-secondary" onClick={() => { apply(); startTimer('break'); }}>Start break</button>
            </>
          )}
        </div>
        <p className="muted small">Focused today: {today} minutes. A session counts only when the time runs out. The clock keeps running if you close the page.</p>
      </div>
    </Dialog>
  );
}
