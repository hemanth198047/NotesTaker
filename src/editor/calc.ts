import { Extension, InputRule } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { calcAtEnd } from '../domain/calc';

/**
 * Math notes: type a calculation and then "=", and the answer appears: "2+3*4=" becomes "2+3*4 = 14".
 * Backspace straight afterwards puts back what you typed. Text that is not a calculation is left alone.
 */
export const InlineCalc = Extension.create({
  name: 'inlineCalc',
  addInputRules() {
    return [new InputRule({
      find: /[^\n]{1,200}=$/,
      handler: ({ state, range, match }) => {
        const before = match[0].slice(0, -1);
        const hit = calcAtEnd(before);
        if (!hit) return null;
        const text = `${before.endsWith(' ') ? '' : ' '}= ${hit.result}`;
        // Depending on how the text arrived, the typed "=" may already be in the document; replace it either way.
        const typed = state.doc.textBetween(Math.max(0, range.to - 1), range.to) === '=';
        const from = typed ? range.to - 1 : range.to;
        const tr = state.tr.insertText(text, from, range.to);
        tr.setSelection(TextSelection.create(tr.doc, from + text.length));
        return undefined;
      },
    })];
  },
});
