import { useEffect, useState } from 'react';
import { t } from '../../i18n';
import type { Editor } from '@tiptap/react';
import { extractOutline, type OutlineItem } from '../../domain/outline';
import { Icon } from '../../ui/Icon';
import type { PMNode } from '../../domain/types';

export function useOutline(editor: Editor | null): OutlineItem[] {
  const [items, setItems] = useState<OutlineItem[]>([]);
  useEffect(() => {
    if (!editor) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => setItems(extractOutline(editor.getJSON() as PMNode));
    const later = () => { clearTimeout(t); t = setTimeout(refresh, 250); };
    refresh();
    editor.on('update', later);
    return () => { clearTimeout(t); editor.off('update', later); };
  }, [editor]);
  return items;
}

export function jumpToHeading(editor: Editor, index: number) {
  let n = 0;
  let target = -1;
  editor.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') { if (n === index) target = pos; n++; } return target === -1; });
  if (target < 0) return;
  editor.chain().focus().setTextSelection(target + 1).scrollIntoView().run();
  const dom = editor.view.nodeDOM(target) as HTMLElement | null;
  dom?.scrollIntoView({ block: 'start', behavior: 'auto' });
}

export function OutlineList({ editor, items, onJump }: { editor: Editor; items: OutlineItem[]; onJump?: () => void }) {
  if (!items.length) return <p className="outline-empty">Headings you add will appear here. Try “/” then Heading 1.</p>;
  const base = Math.min(...items.map((i) => i.level));
  return (
    <ol className="outline-list">
      {items.map((it) => (
        <li key={it.index} style={{ paddingLeft: (it.level - base) * 14 }}>
          <button type="button" className="outline-item" onClick={() => { jumpToHeading(editor, it.index); onJump?.(); }}>{it.text || <em>Untitled heading</em>}</button>
        </li>
      ))}
    </ol>
  );
}

export function OutlinePanel({ editor, items, onClose }: { editor: Editor; items: OutlineItem[]; onClose: () => void }) {
  return (
    <aside className="outline-panel" aria-label="Outline">
      <div className="outline-head"><h2>{t('Outline')}</h2><button type="button" className="icon-btn small" aria-label="Close outline" onClick={onClose}><Icon name="x" size={16} /></button></div>
      <OutlineList editor={editor} items={items} />
    </aside>
  );
}
