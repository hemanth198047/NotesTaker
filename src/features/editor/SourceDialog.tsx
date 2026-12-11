import { useMemo, useState } from 'react';
import { t } from '../../i18n';
import type { Editor } from '@tiptap/react';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Dialog } from '../../ui/Dialog';
import { docToMarkdown, markdownLoss, markdownToDoc } from '../../domain/markdown';
import { carryBlockIds } from '../../domain/blockIds';
import { sanitizeDoc } from '../../domain/sanitize';

/** Markdown source mode (B02): edit the note as plain Markdown, then apply it back to the rich editor. */
export function SourceDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const initial = useMemo(() => docToMarkdown(editor.getJSON() as never), [editor]);
  const lost = useMemo(() => markdownLoss(editor.getJSON() as never), [editor]);
  const [text, setText] = useState(initial);
  const [confirm, setConfirm] = useState(false);
  const changed = text !== initial;

  const apply = () => {
    if (!changed) { onClose(); return; }
    if (lost.length && !confirm) { setConfirm(true); return; }
    const doc = carryBlockIds(editor.getJSON() as never, sanitizeDoc(markdownToDoc(text).doc) as never) as unknown as PMNode;
    editor.chain().focus().setContent(doc as never, { emitUpdate: true }).run();
    onClose();
  };

  return (
    <Dialog title="Markdown source" size="lg" onClose={onClose}>
      <p className="muted">Edit the note as Markdown. Nothing changes until you choose Apply.</p>
      <label className="sr-only" htmlFor="md-source">Markdown text</label>
      <textarea id="md-source" className="source-area" value={text} spellCheck={false} onChange={(e) => { setText(e.target.value); setConfirm(false); }} />
      {lost.length > 0 && changed && (
        <p className="banner banner-warn" role="alert">
          Markdown cannot hold {lost.join(', ')}. Applying will drop them from this note{confirm ? '. Choose Apply again to go ahead.' : '.'}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn btn-quiet" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className="btn btn-primary" onClick={apply}>{confirm ? 'Apply anyway' : 'Apply'}</button>
      </div>
    </Dialog>
  );
}
