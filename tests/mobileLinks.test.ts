import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import { parseLink, QUICK_ACTIONS } from '../mobile/src/links';
import { widgetProps } from '../mobile/src/widgetData';
import { withReminder } from '../src/domain/reminders';
const task = (t: string) => ({ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const noteWith = (title: string, lines: string[]) => createNote({ deviceId: 'd', title, doc: { type: 'doc', content: [{ type: 'taskList', content: lines.map(task) }] } as never });
describe('app addresses', () => {
  it('understands the addresses the icon menu, widget and Shortcuts use', () => {
    expect(parseLink('notecary://new')).toEqual({ kind: 'new' }); expect(parseLink('notecary:///search')).toEqual({ kind: 'search' }); expect(parseLink('notecary://note/abc-123_X')).toEqual({ kind: 'note', id: 'abc-123_X' });
    expect(parseLink('notecary://tasks?x=1')).toEqual({ kind: 'tasks' }); expect(parseLink('notecary://review/')).toEqual({ kind: 'review' });
  });
  it('ignores anything else', () => { for (const u of [null, '', 'https://evil.example/new', 'notecary://note', 'notecary://note/../x', 'notecary://delete', 'javascript:alert(1)']) expect(parseLink(u)).toBeNull(); });
  it('every quick action points at a known address', () => { for (const a of QUICK_ACTIONS) expect(parseLink(a.params.href)).not.toBeNull(); expect(QUICK_ACTIONS.length).toBeLessThanOrEqual(4); });
});
describe('widget data', () => {
  const now = new Date(2026, 11, 12, 10, 0).getTime();
  it('counts tasks due today and overdue, and shows only counts and a time', () => {
    const n = noteWith('Secret title', ['call due:2026-12-12', 'old due:2026-12-01', 'later due:2027-01-01', 'no date']); const locked = { ...noteWith('L', ['x due:2026-12-12']), lock: { v: 1 } as never };
    const r = { ...createNote({ deviceId: 'd', title: 'Pay rent' }) }; r.properties = withReminder(r, now + 3_600_000);
    const w = widgetProps([n, locked, r], now); expect(w.dueToday).toBe(1); expect(w.overdue).toBe(1); expect(w.notes).toBe(3); expect(w.nextReminder).not.toBe(''); expect(JSON.stringify(w)).not.toContain('Secret'); expect(JSON.stringify(w)).not.toContain('Pay rent');
  });
  it('is quiet with nothing to do', () => { expect(widgetProps([], now)).toEqual({ dueToday: 0, overdue: 0, nextReminder: '', notes: 0 }); });
});
