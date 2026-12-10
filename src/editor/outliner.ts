import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

const ITEMS = ['listItem', 'taskItem'];

/** Lets list items be folded, and adds commands to move an item up or down among its siblings. */
export const Outliner = Extension.create({
  name: 'outliner',
  addGlobalAttributes() {
    return [{
      types: ITEMS,
      attributes: {
        collapsed: {
          default: false,
          parseHTML: (el) => el.getAttribute('data-collapsed') === 'true',
          renderHTML: (a) => (a.collapsed ? { 'data-collapsed': 'true' } : {}),
        },
      },
    }];
  },
  addKeyboardShortcuts() {
    return {
      'Alt-ArrowUp': () => moveItem(this.editor, -1),
      'Alt-ArrowDown': () => moveItem(this.editor, 1),
      'Mod-Alt-.': () => toggleFold(this.editor),
    };
  },
});

function itemDepth(editor: Editor): number {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) if (ITEMS.includes($from.node(d).type.name)) return d;
  return -1;
}

export const inList = (editor: Editor) => itemDepth(editor) !== -1;

/** Swaps the list item holding the cursor with the one before (-1) or after (1) it, taking its sub-items along. */
export function moveItem(editor: Editor, dir: -1 | 1): boolean {
  const d = itemDepth(editor);
  if (d === -1) return false;
  const { state } = editor;
  const { $from } = state.selection;
  const parent = $from.node(d - 1);
  const index = $from.index(d - 1);
  const target = index + dir;
  if (target < 0 || target >= parent.childCount) return true; // already at the edge: swallow the key so the page does not scroll
  const node = $from.node(d);
  const start = $from.before(d);
  const end = $from.after(d);
  const offset = $from.pos - start;
  const sibling = parent.child(target);
  const tr = state.tr.delete(start, end);
  const insertAt = dir < 0 ? start - sibling.nodeSize : start + sibling.nodeSize;
  tr.insert(insertAt, node);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, insertAt + offset))));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/** Folds or unfolds the sub-items of the current item. Does nothing when it has none. */
export function toggleFold(editor: Editor): boolean {
  const d = itemDepth(editor);
  if (d === -1) return false;
  const { $from } = editor.state.selection;
  const node = $from.node(d);
  let hasKids = false;
  node.descendants((c) => { if (c.type.name === 'bulletList' || c.type.name === 'orderedList' || c.type.name === 'taskList') hasKids = true; return !hasKids; });
  if (!hasKids) return true;
  editor.view.dispatch(editor.state.tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, collapsed: node.attrs.collapsed !== true }));
  return true;
}
