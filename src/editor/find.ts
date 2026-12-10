import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findInText } from '../domain/find';

export interface FindState { query: string; caseSensitive: boolean; matches: { from: number; to: number }[]; index: number }
export const findKey = new PluginKey<FindState>('find');
const empty: FindState = { query: '', caseSensitive: false, matches: [], index: -1 };

function compute(doc: import('@tiptap/pm/model').Node, query: string, caseSensitive: boolean) {
  const matches: { from: number; to: number }[] = [];
  if (!query) return matches;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // Map text offsets back to document positions, treating non-text inline nodes (formulas) as a single gap.
    let text = '';
    const map: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText) for (let i = 0; i < child.text!.length; i++) { text += child.text![i]; map.push(pos + 1 + offset + i); }
      else { text += '￼'; map.push(pos + 1 + offset); }
    });
    for (const m of findInText(text, query, caseSensitive)) matches.push({ from: map[m.from], to: map[m.to - 1] + 1 });
    return false;
  });
  return matches;
}

export const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins() {
    return [new Plugin<FindState>({
      key: findKey,
      state: {
        init: () => empty,
        apply(tr, prev) {
          const meta = tr.getMeta(findKey) as Partial<FindState> | undefined;
          if (!meta && !tr.docChanged) return prev;
          const query = meta?.query ?? prev.query;
          const caseSensitive = meta?.caseSensitive ?? prev.caseSensitive;
          const matches = compute(tr.doc, query, caseSensitive);
          let index = meta?.index ?? prev.index;
          if (!matches.length) index = -1;
          else if (index < 0 || index >= matches.length) index = 0;
          return { query, caseSensitive, matches, index };
        },
      },
      props: {
        decorations(state) {
          const s = findKey.getState(state);
          if (!s || !s.matches.length) return null;
          return DecorationSet.create(state.doc, s.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === s.index ? 'find-match find-current' : 'find-match' })));
        },
      },
    })];
  },
});
