import type { Note } from '../domain/types';
import { extractCards, type Card } from '../domain/cards';

const cache = new WeakMap<object, Card[]>();
/** Cards written in a note, remembered per document object so typing elsewhere does not rescan every note. */
export function cardsOf(n: Note): Card[] {
  let c = cache.get(n.doc);
  if (!c) { c = extractCards(n.id, n.doc); cache.set(n.doc, c); }
  return c;
}
export const allCards = (notes: Note[], onlyNote?: string): Card[] =>
  notes.filter((n) => n.state === 'active' && (!onlyNote || n.id === onlyNote)).flatMap(cardsOf);
