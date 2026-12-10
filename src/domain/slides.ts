import type { PMNode } from './types';

export interface Slide { title: string | null; nodes: PMNode[] }

const headingText = (n: PMNode): string => (n.content ?? []).map((c) => (c.type === 'text' ? c.text ?? '' : c.type === 'wikiLink' ? String(c.attrs?.title ?? '') : '')).join('').trim();

/**
 * Turns a note into slides. A new slide starts at every heading of level 1 or 2 and at every horizontal rule (the rule itself
 * is not shown). Anything before the first heading becomes the opening slide, headed by the note title.
 */
export function splitSlides(doc: PMNode, noteTitle: string): Slide[] {
  const slides: Slide[] = [];
  let cur: Slide = { title: noteTitle.trim() || null, nodes: [] };
  let started = false;
  const flush = () => { if (cur.nodes.length || (cur.title && !started)) slides.push(cur); };
  for (const n of doc.content ?? []) {
    if (n.type === 'horizontalRule') { flush(); cur = { title: null, nodes: [] }; started = true; continue; }
    if (n.type === 'heading' && Number(n.attrs?.level) <= 2) {
      // A heading that opens the note while the opening slide is empty simply becomes that slide's heading.
      if (!started && !cur.nodes.length) { slides.push({ title: noteTitle.trim() || null, nodes: [] }); }
      else flush();
      cur = { title: headingText(n) || null, nodes: [n] }; started = true; continue;
    }
    cur.nodes.push(n);
  }
  flush();
  const kept = slides.filter((s) => s.nodes.some((n) => n.type !== 'paragraph' || (n.content?.length ?? 0) > 0) || s.title);
  return kept.length ? kept : [{ title: noteTitle.trim() || null, nodes: [] }];
}
