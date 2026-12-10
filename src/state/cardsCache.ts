import type { Note } from '../domain/types';
import { extractCards, imageIds, occlusionCards, type Card } from '../domain/cards';
import { store } from './store';

const cache = new WeakMap<object, Card[]>();
/** Cards written in a note, remembered per document object so typing elsewhere does not rescan every note. */
export function cardsOf(n: Note): Card[] {
  let c = cache.get(n.doc);
  if (!c) { c = extractCards(n.id, n.doc); cache.set(n.doc, c); }
  return c;
}
const imgCache = new WeakMap<object, string[]>();
const imagesOf = (n: Note) => { let v = imgCache.get(n.doc); if (!v) { v = imageIds(n.doc); imgCache.set(n.doc, v); } return v; };
/** Written cards plus picture-occlusion cards for every live note (or just one). */
export const allCards = (notes: Note[], onlyNote?: string): Card[] => {
  const files = store.get().files;
  return notes.filter((n) => n.state === 'active' && (!onlyNote || n.id === onlyNote)).flatMap((n) => [...cardsOf(n), ...occlusionCards(n.id, imagesOf(n), files)]);
};
