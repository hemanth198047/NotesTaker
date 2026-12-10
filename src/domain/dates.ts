/** Calendar dates as local `YYYY-MM-DD` keys, so "today" follows the person's own time zone. */
const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Date = new Date()): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isDateKey = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseKey(s).getTime()) && dateKey(parseKey(s)) === s;
export function parseKey(k: string): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0); // noon avoids daylight-saving edge cases
}
export const addDays = (k: string, n: number): string => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };
/** Adds months, clamping to the last day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(k: string, n: number): string {
  const d = parseKey(k);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return dateKey(d);
}
export function longDate(k: string, locale?: string): string {
  return parseKey(k).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
export function shortDate(k: string, today: string, locale?: string): string {
  if (k === today) return 'Today';
  if (k === addDays(today, 1)) return 'Tomorrow';
  if (k === addDays(today, -1)) return 'Yesterday';
  const d = parseKey(k);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(d.getFullYear() !== parseKey(today).getFullYear() ? { year: 'numeric' } : {}) });
}
