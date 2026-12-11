import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import type { Editor } from '@tiptap/react';
import { Dialog } from '../../ui/Dialog';
import { renderLatex } from '../../editor/math';
import { MAX_LATEX } from '../../domain/sanitize';

export function MathDialog({ editor, pos, initial, block, onClose }: { editor: Editor; pos: number; initial: string; block: boolean; onClose: () => void }) {
  const [latex, setLatex] = useState(initial);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => { if (preview.current) void renderLatex(preview.current, latex, true); }, [latex]);

  const exists = () => { const n = editor.state.doc.nodeAt(pos); return !!n && (n.type.name === 'mathInline' || n.type.name === 'mathBlock'); };
  const save = () => {
    const clean = latex.trim();
    if (!exists()) { onClose(); return; }
    if (!clean) { editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run(); onClose(); return; }
    editor.chain().command(({ tr }) => { tr.setNodeMarkup(pos, undefined, { latex: clean }); return true; }).focus().run();
    onClose();
  };
  const cancel = () => {
    // A formula that was just inserted and never filled in is removed instead of leaving an empty shell.
    if (!initial && exists()) editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run();
    onClose();
  };
  const remove = () => { if (exists()) editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run(); onClose(); };

  return (
    <Dialog title={block ? 'Formula (block)' : 'Formula'} size="md" onClose={cancel}
      footer={<>
        {initial && <button type="button" className="btn btn-quiet danger-text" onClick={remove}>{t('Remove')}</button>}
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={cancel}>{t('Cancel')}</button>
        <button type="button" className="btn btn-primary" onClick={save}>{t('Save')}</button>
      </>}>
      <label className="field-label" htmlFor="latex-src">LaTeX</label>
      <textarea id="latex-src" data-autofocus className="field mono" rows={4} value={latex} maxLength={MAX_LATEX} spellCheck={false} autoComplete="off"
        placeholder="\frac{-b \pm \sqrt{b^2-4ac}}{2a}" onChange={(e) => setLatex(e.target.value)}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); save(); } }} />
      <p className="field-label spaced">Preview</p>
      <div ref={preview} className="math-preview" aria-live="polite" />
    </Dialog>
  );
}
