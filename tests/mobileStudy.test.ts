import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import type { Note, Notebook } from '../src/domain/types';
import { dateKey } from '../src/domain/dates';
import { cardsFrom, queue, answer, studyStats, allTasks, tickTask, retime, dayMap, dashboard, cleanStudyPrefs, DEFAULT_STUDY, newLeftToday, statesById, labelsFor } from '../mobile/src/study';

const P = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const task = (t: string, checked = false) => ({ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked }, content: [P(t)] }] });
const mk = (title: string, ...blocks: unknown[]): Note => createNote({ deviceId: 'd', title, doc: { type: 'doc', content: blocks } as never });
const nb = (id: string, name: string, extra: Partial<Notebook> = {}): Notebook => ({ id, name, emoji: null, hue: 1, parentId: null, sort: 0, examDate: null, createdAt: 1, updatedAt: 1, state: 'active', ...extra });
const today = dateKey();

describe('phone study rules', () => {
  const n = mk('Bio', P('The {{c1::mitochondrion}} makes {{c2::ATP}}.'));
  it('finds cloze cards in notes, skips locked and trashed notes', () => {
    expect(cardsFrom([n]).length).toBe(2); expect(cardsFrom([{ ...n, state: 'trashed' }])).toEqual([]);
  });
  it('answering schedules the card and logs it; Again keeps it soon, Easy pushes it out', () => {
    const [c] = cardsFrom([n]); const again = answer(c, null, 1, DEFAULT_STUDY, 1_000); const easy = answer(c, null, 4, DEFAULT_STUDY, 1_000);
    expect(again.wasNew).toBe(true); expect(again.log.cardId).toBe(c.id); expect(easy.state.due).toBeGreaterThan(again.state.due);
    const next = answer(c, easy.state, 3, DEFAULT_STUDY, easy.state.due + 1); expect(next.wasNew).toBe(false);
    expect(Object.keys(labelsFor(c, null, DEFAULT_STUDY))).toEqual(['1', '2', '3', '4']);
  });
  it('the queue shows due cards before new ones and respects the daily new-card limit', () => {
    const cards = cardsFrom([n]); const done = answer(cards[0], null, 3, DEFAULT_STUDY, 1_000).state;
    const q = queue(cards, statesById([done]), done.due + 1, 1); expect(q[0].id).toBe(cards[0].id); expect(q.length).toBe(2);
    expect(queue(cards, statesById([]), 5_000, 0)).toEqual([]);
  });
  it('counts new cards left today', () => { expect(newLeftToday(DEFAULT_STUDY, { date: today, count: 5 })).toBe(15); expect(newLeftToday(DEFAULT_STUDY, { date: '2000-01-01', count: 99 })).toBe(20); });
  it('summarises a streak and retention', () => {
    const cards = cardsFrom([n]); const a = answer(cards[0], null, 3, DEFAULT_STUDY, Date.now()); const s = studyStats(cards, statesById([a.state]), [a.log]);
    expect(s.streak.current).toBe(1); expect(s.total).toBe(2); expect(s.last14).toHaveLength(14);
  });
  it('cleans odd preference values', () => { expect(cleanStudyPrefs({ srsAlgo: 'x', newPerDay: 9999, desiredRetention: 2, focusMin: -3 })).toMatchObject({ srsAlgo: 'fsrs', newPerDay: 200, desiredRetention: 0.97, focusMin: 1 }); });
});

describe('phone tasks, calendar and dashboard', () => {
  it('lists tasks by group and ticks a repeating task forward instead of closing it', () => {
    const a = mk('Plan', task(`Read chapter 3 due:${today}`), task('Someday', false), task('Finished', true));
    const rows = allTasks([a], today); expect(rows.map((r) => r.group).sort()).toEqual(['done', 'nodate', 'today']);
    const ticked = tickTask(a, rows.find((r) => r.group === 'nodate')!.task.index, 'phone', today)!; expect(allTasks([ticked], today).filter((r) => r.group === 'done')).toHaveLength(2);
    const withDue = retime(a, rows.find((r) => r.group === 'nodate')!.task.index, '2030-01-02', 'phone')!; expect(allTasks([withDue], today).some((r) => r.task.due === '2030-01-02')).toBe(true);
    expect(tickTask(a, 99, 'phone', today)).toBeNull();
  });
  it('puts edited notes, daily notes, tasks due and exams on their days', () => {
    const exam = new Date(); exam.setHours(12, 0, 0, 0); const d = mk('Today', task(`Due thing due:${today}`)); const daily = { ...mk('Daily'), properties: { daily: today } }; const book = nb('b', 'Chemistry', { examDate: exam.getTime() });
    const m = dayMap([d, daily], [book], [today]); const day = m.get(today)!; expect(day.notes.length).toBe(2); expect(day.tasks[0].text).toContain('Due thing'); expect(day.exams[0].name).toBe('Chemistry');
  });
  it('the dashboard counts notes, cards and due cards per course and orders by exam date', () => {
    const soon = nb('soon', 'Maths', { examDate: Date.now() + 3 * 86_400_000 }); const later = nb('later', 'History', { examDate: Date.now() + 30 * 86_400_000 }); const none = nb('none', 'Art');
    const n1 = { ...mk('Limits', P('{{c1::derivative}} of x^2')), notebookId: 'soon' }; const rows = dashboard([n1], [none, later, soon], {});
    expect(rows.map((r) => r.notebook.name)).toEqual(['Maths', 'History', 'Art']); expect(rows[0].cards).toBe(1); expect(rows[0].notes).toBe(1); expect(rows[0].examInDays).toBe(3); expect(rows[0].plan.status).toBe('active');
  });
});
