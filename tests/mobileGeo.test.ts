import { describe, expect, it } from 'vitest';
import { createNote } from '../src/domain/notes';
import { placeOf, withPlace, regionsFor, distanceM, MAX_REGIONS } from '../mobile/src/geo';
const at = (title: string, lat: number, upd = 1, extra = {}) => { const n = createNote({ deviceId: 'd', title }); return { ...n, ...extra, updatedAt: upd, properties: withPlace(n, { lat, lng: 77.5, r: 200, name: 'Library' }) } as typeof n; };
describe('place reminders', () => {
  it('stores a valid place on the note and refuses nonsense', () => {
    const n = at('A', 12.9); expect(placeOf(n)).toEqual({ lat: 12.9, lng: 77.5, r: 200, name: 'Library' });
    expect(placeOf({ properties: { placeRemind: { lat: 99, lng: 0, r: 200 } } })).toBeNull(); expect(placeOf({ properties: { placeRemind: { lat: 1, lng: 1, r: 5 } } })).toBeNull(); expect(placeOf({ properties: {} })).toBeNull();
    expect(placeOf({ properties: withPlace(n, null) })).toBeNull(); expect(placeOf({ properties: withPlace(n, { lat: 500, lng: 0, r: 100, name: '' }) })).toBeNull();
  });
  it('watches only active notes, newest first, capped, with private titles for locked notes', () => {
    const many = Array.from({ length: 30 }, (_, i) => at(`n${i}`, 10 + i / 100, i)); const r = regionsFor([...many, at('gone', 1, 99, { state: 'trashed' }), at('lock', 2, 50, { lock: { v: 1 } })]);
    expect(r).toHaveLength(MAX_REGIONS); expect(r[0].title).toBe('A locked note'); expect(r.some((x) => x.title === 'gone')).toBe(false); expect(r.every((x) => x.notifyOnEnter && !x.notifyOnExit)).toBe(true);
  });
  it('measures distance', () => { expect(Math.round(distanceM({ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 }))).toBeGreaterThan(100); expect(distanceM({ lat: 12, lng: 77 }, { lat: 12, lng: 77 })).toBe(0); });
});
