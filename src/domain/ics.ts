// Calendar export (J09): tasks with due dates, note reminders and exam dates as an .ics file any calendar app can subscribe to or import.
import type { Note, Notebook } from './types';
import { extractTasks } from './tasks';
import { reminderOf } from './reminders';
import { isDateKey, addDays } from './dates';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** Lines longer than 75 bytes are folded, with a space starting each continuation (RFC 5545). Splits only between characters. */
export function fold(line: string): string {
  const enc = new TextEncoder(); if (enc.encode(line).length <= 75) return line;
  const out: string[] = []; let cur = ''; let bytes = 0; let limit = 75;
  for (const ch of line) { const n = enc.encode(ch).length; if (bytes + n > limit) { out.push(cur); cur = ''; bytes = 0; limit = 74; } cur += ch; bytes += n; }
  out.push(cur); return out.join('\r\n ');
}
const stamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const day = (k: string) => k.replace(/-/g, '');
const uid = (kind: string, id: string, extra = '') => `${kind}-${id}${extra}@marginalia`.replace(/[^\w@.-]/g, '');

export function buildIcs(notes: Note[], notebooks: Notebook[], now = Date.now()): { text: string; events: number } {
  const L: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Marginalia//Notes//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Marginalia']; let events = 0;
  const ev = (lines: string[]) => { L.push('BEGIN:VEVENT', ...lines, 'END:VEVENT'); events++; };
  for (const n of notes) {
    if (n.state === 'trashed' || n.lock) continue;
    const title = n.title.trim() || 'Untitled';
    const r = reminderOf(n);
    if (r && !r.done) ev([`UID:${uid('remind', n.id)}`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(r.at)}`, `DTEND:${stamp(r.at + 15 * 60_000)}`, `SUMMARY:${esc(`Reminder: ${title}`)}`]);
    extractTasks(n.doc).forEach((t, i) => {
      if (t.checked || !t.due || !isDateKey(t.due)) return;
      ev([`UID:${uid('task', n.id, `-${i}`)}`, `DTSTAMP:${stamp(now)}`, `DTSTART;VALUE=DATE:${day(t.due)}`, `DTEND;VALUE=DATE:${day(addDays(t.due, 1))}`, `SUMMARY:${esc(t.text.trim() || 'Task')}`, `DESCRIPTION:${esc(`From the note “${title}”`)}`]);
    });
  }
  for (const b of notebooks) {
    if (b.state === 'trashed' || typeof b.examDate !== 'number') continue;
    const d = new Date(b.examDate); const k = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1); const nk = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
    ev([`UID:${uid('exam', b.id)}`, `DTSTAMP:${stamp(now)}`, `DTSTART;VALUE=DATE:${k}`, `DTEND;VALUE=DATE:${nk}`, `SUMMARY:${esc(`Exam: ${b.name}`)}`]);
  }
  L.push('END:VCALENDAR');
  return { text: L.map(fold).join('\r\n') + '\r\n', events };
}
