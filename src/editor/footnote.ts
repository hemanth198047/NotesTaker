import { Node, mergeAttributes } from '@tiptap/core';
import { MAX_FOOTNOTE } from '../domain/sanitize';

/** A footnote marker inside a sentence. The note text is stored on the marker and edited in the panel under the note. */
export const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      text: { default: '', parseHTML: (el) => (el.getAttribute('data-footnote') ?? '').slice(0, MAX_FOOTNOTE), renderHTML: (a) => ({ 'data-footnote': a.text }) },
    };
  },
  parseHTML() { return [{ tag: 'sup[data-footnote]' }]; },
  renderHTML({ HTMLAttributes, node }) {
    const text = String(node.attrs.text);
    return ['sup', mergeAttributes(HTMLAttributes, { class: 'fn-ref', title: text || 'Empty footnote', 'aria-label': `Footnote: ${text || 'empty'}` })];
  },
  renderText({ node }) { return ` (${String(node.attrs.text)}) `; },
});

export interface FootnoteInfo { pos: number; text: string }
export function footnotesIn(doc: import('@tiptap/pm/model').Node): FootnoteInfo[] {
  const out: FootnoteInfo[] = [];
  doc.descendants((n, pos) => { if (n.type.name === 'footnote') out.push({ pos, text: String(n.attrs.text ?? '') }); return true; });
  return out;
}
