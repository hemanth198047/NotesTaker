// G05: "remind me near this place". Browsers cannot watch a place while the app is closed, so this works only while Marginalia is
// open on a device that is allowed to see its position. The place is kept in the note's properties; the position of the person is never stored.
export interface GeoRemind { lat: number; lon: number; radius: number; label: string }
export const RADII = [100, 250, 500, 1000] as const;

export function distanceM(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371000; const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat); const dLon = rad(bLon - aLon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function geoRemindOf(n: { properties?: Record<string, unknown> }): GeoRemind | null {
  const g = n.properties?.geoRemind as Partial<GeoRemind> | undefined;
  if (!g || typeof g !== 'object') return null;
  const lat = Number(g.lat); const lon = Number(g.lon); const radius = Number(g.radius);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isFinite(radius)) return null;
  return { lat, lon, radius: Math.min(5000, Math.max(50, Math.round(radius))), label: typeof g.label === 'string' ? g.label.slice(0, 80) : '' };
}
export const withGeoRemind = (n: { properties?: Record<string, unknown> }, g: GeoRemind | null): Record<string, unknown> => {
  const { geoRemind: _g, ...rest } = n.properties ?? {}; return g ? { ...rest, geoRemind: g } : rest;
};
/** Which notes' places were just entered. `inside` is kept in memory by the caller (not in the note, so nothing is saved or synced each time you walk past); leaving re-arms a place, with some slack so a jittery fix does not fire twice. It is changed in place. */
export function geoStep(notes: { id: string; state?: string; properties?: Record<string, unknown> }[], lat: number, lon: number, acc: number | null, inside: Set<string>): { id: string; g: GeoRemind }[] {
  const fire: { id: string; g: GeoRemind }[] = [];
  if (acc !== null && acc > 1500) return fire; // a very rough fix says nothing about being near a place
  const live = new Set<string>();
  for (const n of notes) {
    if (n.state === 'trashed') continue;
    const g = geoRemindOf(n); if (!g) continue; live.add(n.id);
    const d = distanceM(lat, lon, g.lat, g.lon);
    if (!inside.has(n.id) && d <= g.radius) { inside.add(n.id); fire.push({ id: n.id, g }); }
    else if (inside.has(n.id) && d > g.radius * 1.5 + (acc ?? 0)) inside.delete(n.id);
  }
  for (const id of [...inside]) if (!live.has(id)) inside.delete(id);
  return fire;
}
export const armedGeo = (notes: { state?: string; properties?: Record<string, unknown> }[]) => notes.filter((n) => n.state !== 'trashed' && geoRemindOf(n)).length;
