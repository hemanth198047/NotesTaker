// Location tagging (E15): where a note was written, kept in the note's properties.
export interface Place { lat: number; lon: number; acc: number | null; at: number; label: string }
const r4 = (n: number) => Math.round(n * 1e4) / 1e4; // about 11 metres: enough to find the place, not to find the door
export function makePlace(lat: number, lon: number, acc: number | null, at: number, label = ''): Place | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: r4(lat), lon: r4(lon), acc: acc !== null && Number.isFinite(acc) ? Math.round(acc) : null, at, label: label.trim().slice(0, 80) };
}
export function placeOf(n: { properties?: Record<string, unknown> }): Place | null {
  const p = n.properties?.place as Partial<Place> | undefined;
  return p && typeof p === 'object' ? makePlace(Number(p.lat), Number(p.lon), typeof p.acc === 'number' ? p.acc : null, Number(p.at) || 0, typeof p.label === 'string' ? p.label : '') : null;
}
export const withPlace = (n: { properties?: Record<string, unknown> }, p: Place | null): Record<string, unknown> => { const { place: _p, ...rest } = n.properties ?? {}; return p ? { ...rest, place: p } : rest; };
/** A link to open in a map. Nothing is loaded from the map service until the person follows it. */
export const mapLink = (p: Place) => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}`;
