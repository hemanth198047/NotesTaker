/** Pure parts of the AI helpers: what to send, how to read what comes back. */
import type { Note } from '../../src/domain/types';
import type { SearchIndex } from '../../src/domain/search';

export interface CardDraft { q: string; a: string; on: boolean }
export function readCards(data: unknown): CardDraft[] {
  const raw = (data as { cards?: unknown } | null)?.cards;
  return Array.isArray(raw) ? raw.flatMap((c) => (c && typeof (c as { q?: unknown }).q === 'string' && typeof (c as { a?: unknown }).a === 'string' ? [{ q: (c as { q: string }).q.trim().slice(0, 300), a: (c as { a: string }).a.trim().slice(0, 300), on: true }] : [])).filter((c) => c.q && c.a && !c.q.includes('::') && !c.a.includes('::')).slice(0, 10) : [];
}
export const cardLines = (cards: CardDraft[]) => cards.filter((c) => c.on).map((c) => `${c.q} :: ${c.a}`);
export function readTags(data: unknown): string[] {
  const raw = (data as { tags?: unknown } | null)?.tags;
  return [...new Set(Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase().replace(/[^\p{L}\p{N}/_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40)).filter(Boolean).slice(0, 5) : [])];
}
/** The notes most likely to hold the answer, with short passages. Locked and trashed notes are never sent. */
export function passages(notes: Note[], index: SearchIndex, question: string) {
  const by = new Map(notes.map((n) => [n.id, n]));
  return index.search(question).map((h) => by.get(h.id)).filter((n): n is Note => !!n && n.state !== 'trashed' && !n.lock).slice(0, 6).map((n) => ({ id: n.id, title: n.title || 'Untitled', text: n.text.slice(0, 1500) }));
}
export const vocab = (notes: Note[]) => [...new Set(notes.flatMap((n) => n.tags))].slice(0, 60);
export const WRITE_ACTIONS: { id: string; label: string }[] = [{ id: 'summarize', label: 'Summarise' }, { id: 'explain', label: 'Explain simply' }, { id: 'meeting', label: 'Meeting or lecture notes' }, { id: 'rewrite:simpler', label: 'Rewrite: simpler' }, { id: 'rewrite:shorter', label: 'Rewrite: shorter' }, { id: 'rewrite:formal', label: 'Rewrite: formal' }, { id: 'rewrite:fix', label: 'Fix spelling and grammar' }, { id: 'translate', label: 'Translate' }]
export const LANGS = ['English', 'Spanish', 'French', 'German', 'Hindi', 'Telugu', 'Tamil', 'Arabic', 'Chinese', 'Japanese', 'Portuguese'];;
export function requestFor(action: string, text: string, lang: string) { const [task, style] = action.split(':'); return (task === 'rewrite' ? { task: 'rewrite', text, style } : task === 'translate' ? { task: 'translate', text, lang } : { task, text }) as import('../../src/sync/engine').AiRequest; }
