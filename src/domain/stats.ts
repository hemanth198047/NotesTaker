import { dateKey, addDays, parseKey } from './dates';
import type { CardState, Grade } from './srs';

/** One answer, kept so statistics can be shown. Stored on this device and included in backups. */
export interface ReviewLog { id: string; cardId: string; at: number; grade: Grade }

export function cleanReviewLog(v: unknown): ReviewLog[] {
  if (!Array.isArray(v)) return [];
  const out: ReviewLog[] = [];
  for (const r of v as Partial<ReviewLog>[]) {
    if (r && typeof r.id === 'string' && typeof r.cardId === 'string' && typeof r.at === 'number' && Number.isFinite(r.at) && [1, 2, 3, 4].includes(r.grade as number)) {
      out.push({ id: r.id.slice(0, 80), cardId: r.cardId.slice(0, 120), at: r.at, grade: r.grade as Grade });
    }
  }
  return out;
}

/** Answers per local day for the last `days` days, oldest first, ending today. */
export function dailyCounts(log: ReviewLog[], today: string, days: number): { date: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of log) { const k = dateKey(new Date(r.at)); counts.set(k, (counts.get(k) ?? 0) + 1); }
  return Array.from({ length: days }, (_, i) => { const date = addDays(today, i - (days - 1)); return { date, count: counts.get(date) ?? 0 }; });
}

/** Days in a row with at least one answer. Today may still be empty without breaking the streak. */
export function streak(log: ReviewLog[], today: string): { current: number; best: number } {
  const days = new Set(log.map((r) => dateKey(new Date(r.at))));
  let current = 0;
  let k = days.has(today) ? today : addDays(today, -1);
  while (days.has(k)) { current++; k = addDays(k, -1); }
  let best = 0; let run = 0; let prev: string | null = null;
  for (const d of [...days].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run); prev = d;
  }
  return { current, best };
}

/** Share of answers (since `since`) that were not "Again". Null when there were none. */
export function retentionRate(log: ReviewLog[], since = 0): number | null {
  const rs = log.filter((r) => r.at >= since);
  return rs.length ? rs.filter((r) => r.grade > 1).length / rs.length : null;
}

export interface Breakdown { total: number; fresh: number; learning: number; young: number; mature: number }
/** New (never answered), learning (interval under a day), young (under 21 days) and mature cards. */
export function breakdown(cardIds: string[], states: Record<string, CardState>): Breakdown {
  const b: Breakdown = { total: cardIds.length, fresh: 0, learning: 0, young: 0, mature: 0 };
  for (const id of cardIds) {
    const s = states[id];
    if (!s || s.reps === 0) b.fresh++;
    else if (s.interval < 1) b.learning++;
    else if (s.interval < 21) b.young++;
    else b.mature++;
  }
  return b;
}

/** How many cards fall due on each of the next `days` days (today includes everything overdue). */
export function forecast(cardIds: string[], states: Record<string, CardState>, today: string, days: number): { date: string; count: number }[] {
  const out = Array.from({ length: days }, (_, i) => ({ date: addDays(today, i), count: 0 }));
  const endToday = parseKey(today).getTime() + 12 * 3600_000; // noon + 12h is the end of the day, DST aside
  for (const id of cardIds) {
    const s = states[id];
    if (!s || s.reps === 0) continue;
    const dayIdx = s.due <= endToday ? 0 : Math.floor((dateStart(s.due) - dateStart(parseKey(today).getTime())) / 86_400_000);
    if (dayIdx >= 0 && dayIdx < days) out[dayIdx].count++;
  }
  return out;
}
const dateStart = (ms: number) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

/** Minutes of finished focus sessions per day, for the timer's history. */
export interface FocusLog { at: number; minutes: number }
export function cleanFocusLog(v: unknown): FocusLog[] {
  if (!Array.isArray(v)) return [];
  return (v as Partial<FocusLog>[]).filter((r) => r && typeof r.at === 'number' && typeof r.minutes === 'number' && r.minutes > 0 && r.minutes <= 600).map((r) => ({ at: r.at as number, minutes: Math.round(r.minutes as number) }));
}
export const focusMinutes = (log: FocusLog[], day: string) => log.filter((r) => dateKey(new Date(r.at)) === day).reduce((a, r) => a + r.minutes, 0);
