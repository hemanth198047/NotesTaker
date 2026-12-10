import { describe, it, expect } from 'vitest';
import { addDays, addMonths, dateKey, isDateKey } from '../src/domain/dates';
import { extractTasks, setTaskDue, completeTask, nextDue, groupOf } from '../src/domain/tasks';
import { diffLines, versionsToPrune, shouldSnapshot, SNAPSHOT_INTERVAL_MS, MAX_VERSIONS_PER_NOTE } from '../src/domain/versions';
import type { PMNode } from '../src/domain/types';

const item = (text: string, checked = false, extra: PMNode[] = []): PMNode => ({ type: 'taskItem', attrs: { checked }, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }, ...extra] });
const doc = (...i: PMNode[]): PMNode => ({ type: 'doc', content: [{ type: 'taskList', content: i }] });

describe('dates', () => {
  it('formats local keys and validates them', () => {
    expect(dateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-02-28')).toBe(true);
    expect(isDateKey('nope')).toBe(false);
  });
  it('adds days and months with clamping, across years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
  });
});

describe('tasks', () => {
  const d = doc(item('Read ch 3 due:2026-12-15'), item('Done thing', true), item('Lab report due:2026-12-01 repeat:weekly', false, [{ type: 'taskList', content: [item('nested')] }]));
  it('extracts text without tokens, state, due and repeat, including nested', () => {
    const t = extractTasks(d);
    expect(t.map((x) => x.text)).toEqual(['Read ch 3', 'Done thing', 'Lab report', 'nested']);
    expect(t[0]).toMatchObject({ due: '2026-12-15', repeat: null, checked: false, index: 0 });
    expect(t[1].checked).toBe(true);
    expect(t[2]).toMatchObject({ due: '2026-12-01', repeat: 'weekly' });
    expect(t[3].index).toBe(3);
  });
  it('ignores invalid dates', () => expect(extractTasks(doc(item('x due:2026-13-45')))[0].due).toBeNull());
  it('changes, adds and removes a due date without touching the original', () => {
    const before = JSON.stringify(d);
    expect(extractTasks(setTaskDue(d, 0, '2027-01-02')!)[0].due).toBe('2027-01-02');
    expect(extractTasks(setTaskDue(d, 1, '2027-01-02')!)[1].due).toBe('2027-01-02');
    const removed = setTaskDue(d, 0, null)!;
    expect(extractTasks(removed)[0]).toMatchObject({ due: null, text: 'Read ch 3' });
    expect(setTaskDue(d, 99, null)).toBeNull();
    expect(JSON.stringify(d)).toBe(before);
  });
  it('adds a date to an empty task', () => expect(extractTasks(setTaskDue(doc(item('')), 0, '2026-12-20')!)[0].due).toBe('2026-12-20'));
  it('completing a plain task ticks it; a repeating one moves on and stays open', () => {
    const t = extractTasks(d);
    expect(extractTasks(completeTask(d, t[0], '2026-12-10')!.doc)[0].checked).toBe(true);
    const r = completeTask(d, t[2], '2026-12-10')!;
    expect(r.next).toBe('2026-12-15');
    expect(extractTasks(r.doc)[2]).toMatchObject({ checked: false, due: '2026-12-15' });
  });
  it('computes repeats and skips past dates', () => {
    expect(nextDue('2026-12-01', 'daily', '2026-12-10')).toBe('2026-12-10');
    expect(nextDue('2026-12-10', '2w', '2026-12-10')).toBe('2026-12-24');
    expect(nextDue('2026-01-31', 'monthly', '2026-01-31')).toBe('2026-02-28');
    expect(nextDue('2026-12-10', 'yearly', '2026-12-10')).toBe('2027-12-10');
  });
  it('groups', () => {
    const t = (o: object) => ({ index: 0, text: '', checked: false, due: null, repeat: null, ...o });
    expect(groupOf(t({ due: '2026-12-09' }), '2026-12-10')).toBe('overdue');
    expect(groupOf(t({ due: '2026-12-10' }), '2026-12-10')).toBe('today');
    expect(groupOf(t({ due: '2026-12-11' }), '2026-12-10')).toBe('upcoming');
    expect(groupOf(t({}), '2026-12-10')).toBe('nodate');
    expect(groupOf(t({ checked: true, due: '2026-12-09' }), '2026-12-10')).toBe('done');
  });
});

describe('versions', () => {
  it('snapshots at most once per interval', () => {
    expect(shouldSnapshot(null, 1)).toBe(true);
    expect(shouldSnapshot(1000, 1000 + SNAPSHOT_INTERVAL_MS - 1)).toBe(false);
    expect(shouldSnapshot(1000, 1000 + SNAPSHOT_INTERVAL_MS)).toBe(true);
  });
  it('prunes by age, and by count per note, and never when retention is forever and few', () => {
    const now = 100 * 86_400_000;
    const v = (noteId: string, ageDays: number) => ({ id: `${noteId}:${ageDays}`, noteId, savedAt: now - ageDays * 86_400_000 });
    expect(versionsToPrune([v('a', 1), v('a', 40), v('b', 31)], now, 30).sort()).toEqual(['a:40', 'b:31']);
    expect(versionsToPrune([v('a', 1), v('a', 4000)], now, 0)).toEqual([]);
    const many = Array.from({ length: MAX_VERSIONS_PER_NOTE + 5 }, (_, i) => ({ id: `n:${i}`, noteId: 'n', savedAt: now - i }));
    expect(versionsToPrune(many, now, 0).sort()).toHaveLength(5);
  });
  it('diffs lines', () => {
    expect(diffLines('a\nb\nc', 'a\nc\nd')).toEqual([{ kind: 'same', text: 'a' }, { kind: 'del', text: 'b' }, { kind: 'same', text: 'c' }, { kind: 'add', text: 'd' }]);
    expect(diffLines('x', 'x').every((l) => l.kind === 'same')).toBe(true);
  });
});
