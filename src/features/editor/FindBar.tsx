import { useEffect, useRef, useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { Icon } from '../../ui/Icon';
import { findKey } from '../../editor/find';
import { stepIndex } from '../../domain/find';

/** Opens any collapsed section around the match, selects it and scrolls it into view without taking focus from the search box. */
function reveal(editor: Editor, index: number) {
  const st = findKey.getState(editor.state);
  const m = st?.matches[index];
  if (!m) return;
  const $pos = editor.state.doc.resolve(m.from);
  const tr = editor.state.tr;
  let changed = false;
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name === 'details' && !node.attrs.open) { tr.setNodeMarkup($pos.before(d), undefined, { ...node.attrs, open: true }); changed = true; }
  }
  if (changed) editor.view.dispatch(tr);
  editor.chain().setTextSelection({ from: m.from, to: m.to }).scrollIntoView().run();
  const el = editor.view.dom.querySelector('.find-current');
  el?.scrollIntoView({ block: 'center', behavior: 'auto' });
}

export function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [cs, setCs] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const st = useEditorState({ editor, selector: ({ editor: e }) => { const s = findKey.getState(e.state); return { count: s?.matches.length ?? 0, index: s?.index ?? -1 }; } });

  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  useEffect(() => () => { editor.view.dispatch(editor.state.tr.setMeta(findKey, { query: '', index: -1 })); }, [editor]);

  const run = (query: string, caseSensitive: boolean, index = 0) => {
    editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, caseSensitive, index }));
    if (query) reveal(editor, index);
  };
  const step = (dir: 1 | -1) => {
    const s = findKey.getState(editor.state);
    if (!s?.matches.length) return;
    const next = stepIndex(s.index, s.matches.length, dir);
    editor.view.dispatch(editor.state.tr.setMeta(findKey, { index: next }));
    reveal(editor, next);
  };
  const close = () => { onClose(); editor.commands.focus(); };

  return (
    <div className="find-bar" role="search" aria-label="Find in note">
      <Icon name="search" size={16} className="find-ico" />
      <input ref={input} type="search" className="find-input" placeholder="Find in note" aria-label="Find in note" value={q} autoComplete="off" spellCheck={false}
        onChange={(e) => { setQ(e.target.value); run(e.target.value, cs); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }} />
      <span className="find-count" aria-live="polite">{q ? (st.count ? `${st.index + 1} of ${st.count}` : 'No matches') : ''}</span>
      <button type="button" className={`icon-btn small${cs ? ' on' : ''}`} aria-pressed={cs} aria-label="Match case" title="Match case" onClick={() => { setCs(!cs); run(q, !cs); }}><span className="aa" aria-hidden="true">Aa</span></button>
      <button type="button" className="icon-btn small" aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!st.count} onClick={() => step(-1)}><Icon name="chevD" size={16} className="flip" /></button>
      <button type="button" className="icon-btn small" aria-label="Next match" title="Next (Enter)" disabled={!st.count} onClick={() => step(1)}><Icon name="chevD" size={16} /></button>
      <button type="button" className="icon-btn small" aria-label="Close find" title="Close (Esc)" onClick={close}><Icon name="x" size={16} /></button>
    </div>
  );
}
