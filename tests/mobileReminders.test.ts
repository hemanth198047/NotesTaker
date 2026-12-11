import { describe, expect, it } from 'vitest';


import { createNote } from '../src/domain/notes';
import { withReminder } from '../src/domain/reminders';
import { toSchedule, idFor, MAX_SCHEDULED } from '../mobile/src/remindersPlan';

const at = (title: string, when: number | null, extra = {}) => { const n = createNote({ deviceId: 'd', title }); return { ...n, ...extra, properties: when === null ? {} : withReminder(n, when) } as typeof n; };
describe('phone reminders', () => {
  const now = 1_000_000;
  it('schedules future reminders soonest first and skips past, done, trashed and unset ones', () => {
    const a = at('A', now + 90_000), b = at('B', now + 10_000), past = at('P', now - 1), none = at('N', null), gone = at('T', now + 50_000, { state: 'trashed' });
    const done = { ...at('D', now + 20_000) }; done.properties = { ...done.properties, remindedAt: now + 20_000 };
    expect(toSchedule([a, b, past, none, gone, done], now).map((r) => r.title)).toEqual(['B', 'A']);
  });
  it('keeps locked titles private, uses a stable id, and caps the list', () => {
    const l = at('Secret title', now + 60_000, { lock: { v: 1 } });
    expect(toSchedule([l], now)[0].title).toBe('A locked note'); expect(toSchedule([l], now)[0].id).toBe(idFor(l));
    const many = Array.from({ length: 80 }, (_, i) => at(`n${i}`, now + 10_000 + i * 1000)); expect(toSchedule(many, now)).toHaveLength(MAX_SCHEDULED);
  });
});
import { syncMessage, isOffline } from '../mobile/src/connection';
describe('sync wording', () => {
  it('says offline for network failures and keeps other messages', () => {
    expect(isOffline(syncMessage(new TypeError('Network request failed')))).toBe(true); expect(syncMessage(new Error('Network error'))).toMatch(/saved on this phone/);
    expect(syncMessage(new Error('Wrong password'))).toBe('Wrong password'); expect(syncMessage(null)).toMatch(/safe on this phone/);
  });
});
