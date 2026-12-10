import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { BLOCK_TYPES, isBlockId, isBlockType } from '../domain/blockIds';
import { newId } from '../domain/ids';

const key = new PluginKey('blockIds');

/** Every paragraph, heading, quote, code block and list item carries a stable id (attribute `bid`), kept through edits. */
export const BlockIds = Extension.create({
  name: 'blockIds',
  addGlobalAttributes() {
    return [{
      types: [...BLOCK_TYPES],
      attributes: {
        bid: {
          default: null,
          parseHTML: (el) => { const v = el.getAttribute('data-bid'); return isBlockId(v) ? v : null; },
          renderHTML: (a) => (a.bid ? { 'data-bid': a.bid } : {}),
        },
      },
    }];
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      appendTransaction(trs, _old, state) {
        // runs on edits, and once on load through the initial check in `view`
        if (!trs.some((t) => t.docChanged)) return null;
        return fix(state);
      },
      view(view) {
        const tr = fix(view.state);
        if (tr) { tr.setMeta('addToHistory', false); tr.setMeta('blockIdsInit', true); view.dispatch(tr); }
        return {};
      },
    })];
  },
});

function fix(state: import('@tiptap/pm/state').EditorState) {
  const seen = new Set<string>(); const todo: number[] = [];
  state.doc.descendants((n, pos) => {
    if (!isBlockType(n.type.name)) return true;
    const b = n.attrs.bid;
    if (!isBlockId(b) || seen.has(b)) todo.push(pos); else seen.add(b);
    return true;
  });
  if (!todo.length) return null;
  const tr = state.tr;
  for (const pos of todo) { let id = newId(); while (seen.has(id)) id = newId(); seen.add(id); const n = state.doc.nodeAt(pos)!; tr.setNodeMarkup(pos, undefined, { ...n.attrs, bid: id }); }
  return tr;
}
