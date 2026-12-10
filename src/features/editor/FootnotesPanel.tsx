import type { Editor } from '@tiptap/react';
import { useEditorState } from '@tiptap/react';
import { footnotesIn, type FootnoteInfo } from '../../editor/footnote';
import { MAX_FOOTNOTE } from '../../domain/sanitize';
import { Icon } from '../../ui/Icon';

/** Under the note: the text of every footnote, numbered in reading order, editable in place. */
export function FootnotesPanel({ editor, readOnly }: { editor: Editor; readOnly: boolean }) {
  const list = useEditorState({
    editor,
    selector: ({ editor: e }) => footnotesIn(e.state.doc),
    equalityFn: (a: FootnoteInfo[] | null, b: FootnoteInfo[] | null) => !!a && !!b && a.length === b.length && a.every((x, i) => x.pos === b[i].pos && x.text === b[i].text),
  });
  if (!list?.length) return null;
  const set = (pos: number, text: string) => {
    const node = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'footnote') return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { text: text.slice(0, MAX_FOOTNOTE) }));
  };
  const remove = (pos: number) => { editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run(); };
  const jump = (pos: number) => { editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run(); };
  return (
    <section className="fn-panel" aria-label="Footnotes">
      <h2 className="fn-head"><Icon name="footnote" size={16} /> Footnotes</h2>
      <ol className="fn-list">
        {list.map((f, i) => (
          <li key={f.pos} className="fn-row">
            <button type="button" className="fn-num" aria-label={`Go to footnote ${i + 1} in the text`} onClick={() => jump(f.pos)}>{i + 1}</button>
            <input className="fn-input" data-pos={f.pos} value={f.text} readOnly={readOnly} maxLength={MAX_FOOTNOTE} placeholder="Write the footnote…" aria-label={`Footnote ${i + 1} text`}
              onChange={(e) => set(f.pos, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); jump(f.pos); } }} />
            {!readOnly && <button type="button" className="icon-btn small" aria-label={`Delete footnote ${i + 1}`} onClick={() => remove(f.pos)}><Icon name="x" size={14} /></button>}
          </li>
        ))}
      </ol>
    </section>
  );
}
