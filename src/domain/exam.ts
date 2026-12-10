import { addDays, dateKey, parseKey } from './dates';
import type { CardState } from './srs';

export interface PlanDay { date: string; newCards: number; due: number }
export interface StudyPlan {
  status: 'none' | 'past' | 'active';
  daysLeft: number;
  /** Cards never answered. */
  unseen: number;
  dueToday: number;
  /** New cards to start each day so everything has been seen once by the day before the exam. */
  perDay: number;
  days: PlanDay[];
}

/** Whole days from `today` to the exam day. 0 means the exam is today. */
export function daysUntil(examMs: number, today: string): number {
  const a = parseKey(today); const b = parseKey(dateKey(new Date(examMs)));
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/**
 * A daily plan for an exam: spread the cards you have not seen yet over the days before the last one (kept for revision),
 * and show how many already-learned cards fall due each day. It uses your real schedule, so it changes as you study.
 */
export function studyPlan(cardIds: string[], states: Record<string, CardState>, examMs: number | null, today: string, horizon = 14): StudyPlan {
  if (examMs === null) return { status: 'none', daysLeft: 0, unseen: 0, dueToday: 0, perDay: 0, days: [] };
  const daysLeft = daysUntil(examMs, today);
  const unseen = cardIds.filter((id) => !states[id] || states[id].reps === 0).length;
  const endToday = parseKey(today).getTime() + 12 * 3600_000;
  const dueDay = (s: CardState) => (s.due <= endToday ? 0 : Math.round((parseKey(dateKey(new Date(s.due))).getTime() - parseKey(today).getTime()) / 86_400_000));
  const dueToday = cardIds.filter((id) => { const s = states[id]; return s && s.reps > 0 && dueDay(s) === 0; }).length;
  if (daysLeft < 0) return { status: 'past', daysLeft, unseen, dueToday, perDay: 0, days: [] };
  const learnDays = Math.max(1, daysLeft); // the exam day itself is not a learning day; today counts when the exam is later
  const perDay = unseen === 0 ? 0 : Math.ceil(unseen / learnDays);
  const n = Math.min(horizon, daysLeft + 1);
  const days: PlanDay[] = [];
  let remaining = unseen;
  for (let i = 0; i < n; i++) {
    const take = i < daysLeft || daysLeft === 0 ? Math.min(perDay, remaining) : 0;
    remaining -= take;
    const due = cardIds.filter((id) => { const s = states[id]; return s && s.reps > 0 && dueDay(s) === i; }).length;
    days.push({ date: addDays(today, i), newCards: take, due });
  }
  return { status: 'active', daysLeft, unseen, dueToday, perDay, days };
}
