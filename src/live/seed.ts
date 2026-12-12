// H02: has anyone put the note into the shared document yet? A freshly made shared editor writes one empty paragraph into it, so "length is 0" is not a safe test.
import type * as Y from 'yjs';
export function fragmentIsBlank(frag: Y.XmlFragment): boolean {
  if (frag.length === 0) return true;
  for (const c of frag.toArray()) { const el = c as Y.XmlElement; if (el.nodeName !== 'paragraph' || el.length > 0) return false; }
  return true;
}
