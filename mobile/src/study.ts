/** Study, tasks, calendar and course dashboard rules for the phone, as plain functions over stored data (tested in Node). */
import type { Note, Notebook, PMNode } from '../../src/domain/types';
import { extractCards, occlusionCards, imageIds, type Card } from '../../src/domain/cards';
import { schedule, buildQueue, previewLabels, type Algo, type CardState, type Grade } from '../../src/domain/srs';
import { dailyCounts, streak, retentionRate, breakdown, forecast, type ReviewLog } from '../../src/domain/stats';
import { extractTasks, completeTask, groupOf, setTaskDue, type Task, type TaskGroup } from '../../src/domain/tasks';
import { emptyDay, type DayItems } from '../../src/domain/calendar';
import { dateKey, isDateKey, addDays } from '../../src/domain/dates';
import { studyPlan, daysUntil } from '../../src/domain/exam';
import { displayTitle } from '../../src/domain/notes';
import { newId } from '../../src/domain/ids';
import type { FileMeta } from '../../src/domain/files';
import { touch } from './library';

export interface StudyPrefs { srsAlgo: Algo; newPerDay: number; desiredRetention: number; focusMin: number; breakMin: number }
export const DEFAULT_STUDY: StudyPrefs = { srsAlgo: 'fsrs', newPerDay: 20, desiredRetention: 0.9, focusMin: 25, breakMin: 5 };
export function cleanStudyPrefs(raw: unknown): StudyPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<StudyPrefs>; const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return { srsAlgo: r.srsAlgo === 'sm2' ? 'sm2' : 'fsrs', newPerDay: Math.round(num(r.newPerDay, 0, 200, 20)), desiredRetention: num(r.desiredRetention, 0.7, 0.97, 0.9), focusMin: Math.round(num(r.focusMin, 1, 180, 25)), breakMin: Math.round(num(r.breakMin, 1, 60, 5)) };
}

/** Cards written in notes ({{c1::cloze}}, Q/A lines) plus picture-occlusion cards. */
export function cardsFrom(notes: Note[], files: Record<string, Pick<FileMeta, 'occlusions' | 'name'>> = {}, onlyNote?: string): Card[] {
  return notes.filter((n) => n.state === 'active' && !n.lock && (!onlyNote || n.id === onlyNote)).flatMap((n) => [...extractCards(n.id, n.doc), ...occlusionCards(n.id, imageIds(n.doc), files)]);
}
export const statesById = (list: CardState[]) => Object.fromEntries(list.map((s) => [s.id, s]));

export function newLeftToday(prefs: StudyPrefs, used: { date: string; count: number } | null, today = dateKey()) { return Math.max(0, prefs.newPerDay - (used && used.date === today ? used.count : 0)); }
export function queue(cards: Card[], states: Record<string, CardState>, now: number, newLeft: number) { const q = buildQueue(cards, states, now, newLeft); return [...q.due, ...q.fresh]; }

/** One answer: the new schedule for the card, the log entry, and whether it was the card's first ever answer. */
export function answer(card: Card, prev: CardState | null, g: Grade, prefs: StudyPrefs, now = Date.now()) {
  const next = schedule(prefs.srsAlgo, prev, g, now, card.id, prefs.desiredRetention);
  return { state: next, log: { id: newId(now), cardId: card.id, at: now, grade: g } as ReviewLog, wasNew: !prev || prev.reps === 0 };
}
export const labelsFor = (card: Card, prev: CardState | null, prefs: StudyPrefs, now = Date.now()) => previewLabels(prefs.srsAlgo, prev, now, card.id, prefs.desiredRetention);

export function studyStats(cards: Card[], states: Record<string, CardState>, log: ReviewLog[], today = dateKey()) {
  const ids = cards.map((c) => c.id);
  return { streak: streak(log, today), retention: retentionRate(log, Date.now() - 30 * 86_400_000), last14: dailyCounts(log, today, 14), breakdown: breakdown(ids, states), forecast: forecast(ids, states, today, 14), total: cards.length };
}

export interface TaskRow { noteId: string; noteTitle: string; task: Task; group: TaskGroup }
export function allTasks(notes: Note[], today = dateKey()): TaskRow[] {
  return notes.filter((n) => n.state === 'active' && !n.lock).flatMap((n) => extractTasks(n.doc).map((t) => ({ noteId: n.id, noteTitle: displayTitle(n), task: t, group: groupOf(t, today) })));
}
export const TASK_GROUPS: { id: TaskGroup; label: string }[] = [{ id: 'overdue', label: 'Overdue' }, { id: 'today', label: 'Today' }, { id: 'upcoming', label: 'Upcoming' }, { id: 'nodate', label: 'No date' }, { id: 'done', label: 'Done' }];
/** Ticks a task (a repeating one moves to its next date instead). Returns the note to save, or null when the task no longer exists. */
export function tickTask(note: Note, index: number, deviceId: string, today = dateKey()): Note | null {
  const t = extractTasks(note.doc).find((x) => x.index === index); if (!t) return null;
  const r = completeTask(note.doc, t, today); return r ? touch({ ...note, text: note.text }, { doc: r.doc }, deviceId) : null;
}
export function retime(note: Note, index: number, due: string | null, deviceId: string): Note | null { const d = setTaskDue(note.doc, index, due); return d ? touch(note, { doc: d }, deviceId) : null; }

/** What is on each day of a month: notes edited, daily notes, tasks due, exams. */
export function dayMap(notes: Note[], notebooks: Notebook[], keys: string[]): Map<string, DayItems> {
  const range = new Set(keys); const map = new Map<string, DayItems>(); const get = (k: string) => { let v = map.get(k); if (!v) { v = emptyDay(); map.set(k, v); } return v; };
  for (const n of notes) {
    if (n.state === 'trashed') continue; const k = dateKey(new Date(n.updatedAt)); const daily = isDateKey(n.properties.daily) ? (n.properties.daily as string) : null;
    if (range.has(k)) get(k).notes.push({ id: n.id, title: displayTitle(n), daily: false });
    if (daily && range.has(daily) && daily !== k) get(daily).notes.push({ id: n.id, title: displayTitle(n), daily: true }); else if (daily && daily === k) { const e = get(k).notes.find((x) => x.id === n.id); if (e) e.daily = true; }
    if (!n.lock) for (const t of extractTasks(n.doc)) if (t.due && range.has(t.due)) get(t.due).tasks.push({ noteId: n.id, text: t.text, checked: t.checked });
  }
  for (const b of notebooks) { if (b.state !== 'active' || b.examDate === null) continue; const k = dateKey(new Date(b.examDate)); if (range.has(k)) get(k).exams.push({ notebookId: b.id, name: b.name }); }
  return map;
}

export interface CourseRow { notebook: Notebook; notes: number; cards: number; due: number; examInDays: number | null; plan: ReturnType<typeof studyPlan> }
export function dashboard(notes: Note[], notebooks: Notebook[], states: Record<string, CardState>, now = Date.now(), today = dateKey()): CourseRow[] {
  const live = notebooks.filter((b) => b.state === 'active');
  const under = (id: string) => { const ids = new Set([id]); for (let grew = true; grew;) { grew = false; for (const b of live) if (b.parentId && ids.has(b.parentId) && !ids.has(b.id)) { ids.add(b.id); grew = true; } } return ids; };
  return live.filter((b) => b.parentId === null || !live.some((x) => x.id === b.parentId)).map((nb) => {
    const ids = under(nb.id); const ns = notes.filter((n) => n.state === 'active' && n.notebookId && ids.has(n.notebookId)); const cs = cardsFrom(ns); const cardIds = cs.map((c) => c.id);
    return { notebook: nb, notes: ns.length, cards: cs.length, due: cs.filter((c) => states[c.id] && states[c.id].reps > 0 && states[c.id].due <= now).length, examInDays: nb.examDate === null ? null : daysUntil(nb.examDate, today), plan: studyPlan(cardIds, states, nb.examDate, today) };
  }).sort((a, b) => (a.examInDays ?? 9999) - (b.examInDays ?? 9999) || a.notebook.name.localeCompare(b.notebook.name));
}

/** A daily note for a date: the existing one, or a new one titled with the date. */
export function dailyFor(notes: Note[], key: string): Note | null { return notes.find((n) => n.state !== 'trashed' && n.properties.daily === key) ?? null; }
export const weekKeys = (from: string, n = 7) => Array.from({ length: n }, (_, i) => addDays(from, i));
export type { PMNode };
