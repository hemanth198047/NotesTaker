import type { PMNode } from './types';

export interface OutlineItem { level: number; text: string; /** Order of this heading among all headings in the note. */ index: number }

/** Headings in document order, including those inside collapsible sections and quotes. */
export function extractOutline(doc: PMNode): OutlineItem[] {
  const out: OutlineItem[] = [];
  const walk = (n: PMNode) => {
    if (n.type === 'heading') {
      const text = (n.content ?? []).map((c) => c.text ?? '').join('').trim();
      out.push({ level: Math.min(6, Math.max(1, Number(n.attrs?.level ?? 1))), text, index: out.length });
      return;
    }
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return out;
}
