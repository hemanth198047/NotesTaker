/** Place reminders (G05): a note can ask to be shown when the phone arrives at a place. The place is stored on the note, so it goes with the note when it syncs; only this phone watches for it. */
import type { Note } from '../../src/domain/types';

export interface PlaceRemind { lat: number; lng: number; r: number; name: string }
export const RADII = [100, 200, 500, 1000] as const;
export const MAX_REGIONS = 18; // iOS watches at most 20 places at once, Android 100; stay under both
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
export function placeOf(n: Pick<Note, 'properties'>): PlaceRemind | null {
  const p = n.properties?.placeRemind as Partial<PlaceRemind> | undefined; if (!p || typeof p !== 'object') return null;
  const lat = num(p.lat, -90, 90), lng = num(p.lng, -180, 180), r = num(p.r, 50, 5000); if (lat === null || lng === null || r === null) return null;
  return { lat, lng, r, name: typeof p.name === 'string' ? p.name.slice(0, 80) : '' };
}
export function withPlace(n: Pick<Note, 'properties'>, p: PlaceRemind | null): Record<string, unknown> {
  const { placeRemind: _x, ...rest } = n.properties ?? {};
  if (!p) return rest; const c = placeOf({ properties: { placeRemind: p } }); return c ? { ...rest, placeRemind: c } : rest;
}
/** The places to watch: active, unlocked notes, newest change first, capped. */
export function regionsFor(notes: Note[]): { identifier: string; latitude: number; longitude: number; radius: number; notifyOnEnter: boolean; notifyOnExit: boolean; name: string; title: string }[] {
  return notes.filter((n) => n.state === 'active').map((n) => ({ n, p: placeOf(n) })).filter((x): x is { n: Note; p: PlaceRemind } => !!x.p)
    .sort((a, b) => b.n.updatedAt - a.n.updatedAt).slice(0, MAX_REGIONS)
    .map(({ n, p }) => ({ identifier: n.id, latitude: p.lat, longitude: p.lng, radius: p.r, notifyOnEnter: true, notifyOnExit: false, name: p.name, title: n.lock ? 'A locked note' : n.title || 'Untitled' }));
}
/** Straight-line distance in metres. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, rad = (d: number) => (d * Math.PI) / 180; const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
