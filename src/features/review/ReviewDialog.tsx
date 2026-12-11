import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, fileUrl, gradeCard, newCardsLeftToday, openNote } from '../../state/actions';
import { allCards } from '../../state/cardsCache';
import { buildQueue, previewLabels, formatInterval, type Grade } from '../../domain/srs';
import { studyPlan } from '../../domain/exam';
import { dateKey } from '../../domain/dates';
import { courseCards } from '../../state/courses';
import type { Card, Part } from '../../domain/cards';
import { displayTitle } from '../../domain/notes';

/** Picture with every box drawn; the one being asked about stays solid until the answer is shown. */
function OcclusionFace({ card, shown }: { card: Card; shown: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const img = card.image!;
  useEffect(() => { let live = true; void fileUrl(img.fileId).then((u) => { if (live) setUrl(u); }); return () => { live = false; }; }, [img.fileId]);
  return (
    <div className="occ-face">
      {url ? <img src={url} alt="Study picture with hidden labels" /> : <div className="occ-loading">Loading picture…</div>}
      {img.rects.map((r, i) => {
        const target = i === img.target;
        if (shown && target) return <span key={i} className="occ-box occ-reveal" style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }} />;
        return <span key={i} className={`occ-box${target ? ' occ-target' : ''}`} style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}>{target ? '?' : ''}</span>;
      })}
    </div>
  );
}

function Parts({ parts }: { parts: Part[] }) {
  return <>{parts.map((p, i) => (p.kind === 'hidden' ? <span key={i} className="cloze-hidden">{p.text}</span> : p.kind === 'answer' ? <strong key={i} className="cloze-answer">{p.text}</strong> : <span key={i}>{p.text}</span>))}</>;
}

const GRADES: { g: Grade; label: string; key: string }[] = [
  { g: 1, label: 'Again', key: '1' }, { g: 2, label: 'Hard', key: '2' }, { g: 3, label: 'Good', key: '3' }, { g: 4, label: 'Easy', key: '4' },
];

/** A study session: show the front, reveal the answer, grade yourself, and the scheduler sets the next date. */
export function ReviewDialog({ noteId, notebookId }: { noteId?: string; notebookId?: string }) {
  const notes = useStore((s) => s.notes);
  const notebooks = useStore((s) => s.notebooks);
  const algo = useStore((s) => s.prefs.srsAlgo);
  const retention = useStore((s) => s.prefs.desiredRetention);
  const states = useStore((s) => s.cardStates);
  // The queue is fixed when the session starts, so answering a card does not reshuffle what is left.
  const initial = useMemo(() => {
    const nb = notebookId ? notebooks[notebookId] : undefined;
    const cards = nb ? courseCards(nb.id, Object.values(notes), Object.values(notebooks)) : allCards(Object.values(notes), noteId);
    let allowed = noteId ? 9999 : newCardsLeftToday();
    if (nb) {
      // A course with an exam date uses its own daily plan; without one it follows the global daily limit.
      const ids = cards.map((c) => c.id);
      const plan = studyPlan(ids, states, nb.examDate, dateKey());
      if (plan.status === 'active') {
        const today = dateKey();
        const startedToday = ids.filter((id) => { const st = states[id]; return st && st.reps === 1 && dateKey(new Date(st.last)) === today; }).length;
        allowed = Math.max(0, plan.perDay - startedToday);
      }
    }
    const q = buildQueue(cards, states, Date.now(), allowed);
    return { queue: [...q.due, ...q.fresh], total: cards.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [queue, setQueue] = useState<Card[]>(initial.queue);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const card = queue[0];
  const stateOf = card ? states[card.id] ?? null : null;
  const labels = useMemo(() => (card ? previewLabels(algo, stateOf, Date.now(), card.id, retention) : null), [card, stateOf, algo, retention]);
  const answerRef = useRef<HTMLButtonElement>(null);

  const answer = (g: Grade) => {
    if (!card) return;
    const next = gradeCard(card, g);
    setDone((d) => d + 1);
    setShown(false);
    setQueue((q) => (g === 1 && next.due - Date.now() < 60 * 60_000 ? [...q.slice(1), card] : q.slice(1)));
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (!card) return;
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true); }
      else if (shown && ['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); answer(Number(e.key) as Grade); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  useEffect(() => { if (!shown) answerRef.current?.focus(); }, [card, shown]);

  const next = useMemo(() => {
    const dueTimes = Object.values(states).map((s) => s.due).filter((d) => d > Date.now());
    return dueTimes.length ? Math.min(...dueTimes) - Date.now() : null;
  }, [states, done]);
  const src = card ? notes[card.noteId] : undefined;

  return (
    <Dialog title={noteId && notes[noteId] ? `Review: ${displayTitle(notes[noteId])}` : notebookId && notebooks[notebookId] ? `Review: ${notebooks[notebookId].name}` : 'Review cards'} size="md" onClose={closeDialog}>
      {!card ? (
        <div className="empty review-empty">
          <div className="empty-art" aria-hidden="true"><Icon name={initial.total ? 'check' : 'notes'} size={28} /></div>
          {initial.total === 0 ? (
            <>
              <h2>No cards yet</h2>
              <p>Write a line like <code>Capital of France:: Paris</code>, or select text in a note and press the cloze button. Cards appear here automatically.</p>
            </>
          ) : (
            <>
              <h2>{done ? 'Session complete' : 'Nothing due right now'}</h2>
              <p>{done ? `You answered ${done} card${done === 1 ? '' : 's'}.` : 'Come back when more cards are due.'}{next !== null && ` The next card is due in ${formatInterval(next)}.`}</p>
            </>
          )}
          <button type="button" className="btn btn-primary" onClick={closeDialog}>{t('Close')}</button>
        </div>
      ) : (
        <div className="review">
          <p className="review-progress" aria-live="polite">{queue.length} left · {done} answered</p>
          <div className="card-face" aria-label={shown ? 'Answer side' : 'Question side'}>
            {card.kind === 'occlusion' && card.image ? <OcclusionFace card={card} shown={shown} /> : null}
            <p className="card-front"><Parts parts={shown ? card.back : card.front} /></p>
            {shown && card.kind === 'basic' && <p className="card-question"><span className="sr-only">Question: </span><Parts parts={card.front} /></p>}
          </div>
          {src && <button type="button" className="link-btn card-source" onClick={() => { closeDialog(); openNote(src.id); }}>From {displayTitle(src)}</button>}
          {!shown ? (
            <button ref={answerRef} type="button" className="btn btn-primary btn-lg review-show" onClick={() => setShown(true)}>Show answer <kbd className="kbd">Space</kbd></button>
          ) : (
            <div className="grade-row" role="group" aria-label="How well did you remember?">
              {GRADES.map(({ g, label, key }) => (
                <button key={g} type="button" className={`btn grade grade-${g}`} onClick={() => answer(g)}>
                  <span>{label}</span><small>{labels?.[g]}</small><kbd className="kbd">{key}</kbd>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
