import { dateLocale } from '../i18n';
const DAY = 86_400_000;

/** "9:41 AM", "Yesterday", "Tue", "12 Nov", "12 Nov 2024". */
export function formatWhen(ts: number, now = Date.now()): string {
  const d = new Date(ts), n = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(n) - startOf(d)) / DAY);
  if (diffDays <= 0) return d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' });
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return d.toLocaleDateString(dateLocale(), { weekday: 'short' });
  return d.toLocaleDateString(undefined, d.getFullYear() === n.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatFull(ts: number): string {
  return new Date(ts).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
}

export function daysLeft(trashedAt: number, retention: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((trashedAt + retention * DAY - now) / DAY));
}
