import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { Icon, type IconName } from '../../ui/Icon';
import { editorCommand } from '../../state/actions';
import { MATH_EDIT_EVENT, type MathEditDetail } from '../../editor/math';

/** Inserts a footnote marker at the cursor and moves focus to its text field in the panel under the note. */
export function insertFootnote(e: Editor) {
  const at = e.state.selection.from;
  e.chain().focus().insertContent({ type: 'footnote', attrs: { text: '' } }).run();
  const tryFocus = (n: number) => {
    const el = document.querySelector<HTMLInputElement>(`.fn-input[data-pos="${at}"]`);
    if (el) el.focus(); else if (n > 0) requestAnimationFrame(() => tryFocus(n - 1));
  };
  requestAnimationFrame(() => tryFocus(5));
}

export interface BlockItem { id: string; label: string; hint: string; icon: IconName; keywords: string; run: (e: Editor) => void }

/** Position of the first formula that has no LaTeX yet: the one that was just inserted. */
function openNewMath(editor: Editor) {
  let found: { pos: number; block: boolean } | null = null;
  editor.state.doc.descendants((n, pos) => {
    if (!found && (n.type.name === 'mathInline' || n.type.name === 'mathBlock') && !n.attrs.latex) found = { pos, block: n.type.name === 'mathBlock' };
    return !found;
  });
  const f = found as { pos: number; block: boolean } | null;
  if (f) editor.view.dom.dispatchEvent(new CustomEvent<MathEditDetail>(MATH_EDIT_EVENT, { bubbles: true, detail: { pos: f.pos, latex: '', block: f.block } }));
}

export const BLOCKS: BlockItem[] = [
  { id: 'h1', label: 'Heading 1', hint: 'Large section title', icon: 'h1', keywords: 'title header h1', run: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { id: 'h2', label: 'Heading 2', hint: 'Medium heading', icon: 'h2', keywords: 'subtitle header h2', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { id: 'h3', label: 'Heading 3', hint: 'Small heading', icon: 'h2', keywords: 'header h3', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { id: 'bullet', label: 'Bulleted list', hint: 'Simple list', icon: 'list', keywords: 'ul unordered bullets', run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: 'number', label: 'Numbered list', hint: 'Steps in order', icon: 'listOrdered', keywords: 'ol ordered steps', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: 'task', label: 'Checklist', hint: 'Tick things off', icon: 'checklist', keywords: 'todo task checkbox', run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: 'quote', label: 'Quote', hint: 'Set a passage apart', icon: 'quote', keywords: 'blockquote cite', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: 'code', label: 'Code block', hint: 'Monospaced text', icon: 'code', keywords: 'pre snippet', run: (e) => e.chain().focus().toggleCodeBlock().run() },
  { id: 'divider', label: 'Divider', hint: 'Horizontal line', icon: 'divider', keywords: 'hr rule line separator', run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: 'table', label: 'Table', hint: '3 by 3 with a header row', icon: 'table', keywords: 'grid rows columns', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'details', label: 'Collapsible section', hint: 'Hide detail until opened', icon: 'disclosure', keywords: 'toggle fold details spoiler hint', run: (e) => e.chain().focus().setDetails().run() },
  { id: 'math', label: 'Formula (inline)', hint: 'LaTeX inside a sentence', icon: 'sigma', keywords: 'latex katex equation maths', run: (e) => { e.chain().focus().insertContent({ type: 'mathInline', attrs: { latex: '' } }).run(); openNewMath(e); } },
  { id: 'footnote', label: 'Footnote', hint: 'A numbered note at the bottom', icon: 'footnote', keywords: 'reference citation source note', run: (e) => insertFootnote(e) },
  { id: 'image', label: 'Picture', hint: 'From your device', icon: 'image', keywords: 'photo image img upload', run: () => editorCommand('image') },
  { id: 'sketch', label: 'Handwriting', hint: 'A page to write or draw on', icon: 'pen', keywords: 'draw sketch stylus pencil write', run: () => editorCommand('sketch') },
  { id: 'scan', label: 'Scan document', hint: 'Photograph a page into a PDF', icon: 'scan', keywords: 'camera paper pdf crop', run: () => editorCommand('scan') },
  { id: 'embed', label: 'Embed a block', hint: 'Show a paragraph from another note', icon: 'link', keywords: 'transclusion reference block quote live', run: () => editorCommand('embed') },
  { id: 'query', label: 'Query', hint: 'A live list of matching notes', icon: 'search', keywords: 'database filter results dataview list', run: () => editorCommand('query') },
  { id: 'file', label: 'File or PDF', hint: 'Attach a document', icon: 'paperclip', keywords: 'attach attachment pdf upload', run: () => editorCommand('file') },
  { id: 'mathblock', label: 'Formula (block)', hint: 'Centred LaTeX display', icon: 'sigma', keywords: 'latex katex equation display maths', run: (e) => { e.chain().focus().insertContent({ type: 'mathBlock', attrs: { latex: '' } }).run(); openNewMath(e); } },
];

interface SlashState { from: number; to: number; query: string; x: number; y: number }

export function filterBlocks(query: string): BlockItem[] {
  const q = query.toLowerCase().trim();
  if (!q) return BLOCKS;
  return BLOCKS.filter((b) => b.label.toLowerCase().includes(q) || b.keywords.includes(q) || b.id.startsWith(q));
}

/** Type "/" at the start of a line or after a space to insert a block. */
export function SlashMenu({ editor }: { editor: Editor }) {
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [index, setIndex] = useState(0);
  const items = slash ? filterBlocks(slash.query) : [];
  const live = useRef({ slash, items, index });
  const query = slash?.query;
  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => { document.querySelector('.slash-item.active')?.scrollIntoView({ block: 'nearest' }); }, [index, query]);
  live.current = { slash, items, index };

  useEffect(() => {
    const check = () => {
      const { selection } = editor.state;
      if (!selection.empty || !editor.isEditable) { setSlash(null); return; }
      const $from = selection.$from;
      if (!$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') { setSlash(null); return; }
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
      const m = /(?:^|\s)\/([\w-]{0,20})$/.exec(before);
      if (!m) { setSlash(null); return; }
      const to = selection.from;
      const from = to - m[1].length - 1;
      const c = editor.view.coordsAtPos(to);
      setSlash({ from, to, query: m[1], x: c.left, y: c.bottom });
    };
    editor.on('transaction', check);
    editor.on('blur', () => setTimeout(() => { if (!document.activeElement?.closest('.slash-menu')) setSlash(null); }, 100));
    const host = editor.view.dom.parentElement!;
    const onKey = (e: KeyboardEvent) => {
      const { slash: s, items: its, index: i } = live.current;
      if (!s) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSlash(null); return; }
      if (!its.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setIndex((i + 1) % its.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setIndex((i - 1 + its.length) % its.length); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); pick(its[i], s); }
    };
    host.addEventListener('keydown', onKey, true);
    return () => { editor.off('transaction', check); host.removeEventListener('keydown', onKey, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const pick = (item: BlockItem, s: SlashState) => {
    editor.chain().focus().deleteRange({ from: s.from, to: s.to }).run();
    setSlash(null);
    item.run(editor);
  };

  if (!slash || !items.length) {
    return slash && slash.query.length > 0 ? createPortal(
      <div className="slash-menu" role="status" style={{ left: slash.x, top: slash.y + 6 }}><p className="slash-empty">No block matches “{slash.query}”</p></div>, document.body) : null;
  }
  const left = Math.min(slash.x, window.innerWidth - 300);
  const flip = slash.y + 330 > window.innerHeight && slash.y > 340;
  return createPortal(
    <div className="slash-menu" role="listbox" aria-label="Insert block" tabIndex={0} style={{ left: Math.max(8, left), ...(flip ? { bottom: window.innerHeight - slash.y + 24 } : { top: slash.y + 6 }) }}
      onMouseDown={(e) => e.preventDefault()}>
      {items.map((it, i) => (
        <div key={it.id} id={`slash-${it.id}`} role="option" aria-selected={i === index} className={`slash-item${i === index ? ' active' : ''}`} onMouseMove={() => setIndex(i)} onClick={() => pick(it, slash)}>
          <span className="slash-ico"><Icon name={it.icon} size={18} /></span>
          <span className="slash-text"><span className="slash-label">{it.label}</span><span className="slash-hint">{it.hint}</span></span>
        </div>
      ))}
    </div>, document.body);
}
