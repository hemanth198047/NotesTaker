import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { useStore } from '../../state/store';
import { createNoteForLink } from '../../state/actions';
import { displayTitle } from '../../domain/notes';
import { Icon } from '../../ui/Icon';

type Trigger = { kind: 'tag' | 'link'; from: number; to: number; query: string; x: number; y: number };
interface Item { key: string; label: string; hint?: string; run: () => void; create?: boolean }

const TAG_BEFORE = /(?:^|[\s(])#(\p{L}[\p{L}\p{N}_/-]{0,48})$/u;
const LINK_BEFORE = /\[\[([^[\]\n]{0,60})$/;

/** “#” suggests existing tags; “[[” suggests notes to link to, or offers to create one. */
export function SuggestMenu({ editor, noteId }: { editor: Editor; noteId: string }) {
  const notes = useStore((s) => s.notes);
  const [trig, setTrig] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);

  let items: Item[] = [];
  if (trig?.kind === 'tag') {
    const q = trig.query.toLowerCase();
    const counts = new Map<string, number>();
    for (const n of Object.values(notes)) if (n.state !== 'trashed') for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    items = [...counts.entries()].filter(([t]) => t.startsWith(q) && t !== q).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6)
      .map(([t, c]) => ({ key: `t-${t}`, label: `#${t}`, hint: `${c} note${c === 1 ? '' : 's'}`, run: () => insertTag(t) }));
  } else if (trig?.kind === 'link') {
    const q = trig.query.trim().toLowerCase();
    const cands = Object.values(notes).filter((n) => n.state !== 'trashed' && n.id !== noteId && (!q || displayTitle(n).toLowerCase().includes(q)))
      .sort((a, b) => {
        const as = displayTitle(a).toLowerCase().startsWith(q) ? 0 : 1; const bs = displayTitle(b).toLowerCase().startsWith(q) ? 0 : 1;
        return as - bs || b.updatedAt - a.updatedAt;
      }).slice(0, 7);
    items = cands.map((n) => ({ key: n.id, label: displayTitle(n), run: () => insertLink(n.id, displayTitle(n)) }));
    const exact = cands.some((n) => displayTitle(n).toLowerCase() === q);
    if (trig.query.trim() && !exact) items.push({ key: 'create', label: `Create “${trig.query.trim()}”`, hint: 'New empty note', create: true, run: () => insertLink(createNoteForLink(trig.query), trig.query.trim()) });
  }

  const live = useRef({ trig, items, active });
  live.current = { trig, items, active };
  const sig = `${trig?.kind}|${trig?.query}`;
  useEffect(() => { setActive(0); }, [sig]);

  function insertTag(t: string) {
    const tr = live.current.trig; if (!tr) return;
    editor.chain().focus().insertContentAt({ from: tr.from, to: tr.to }, `#${t} `).run();
    setTrig(null);
  }
  function insertLink(id: string, title: string) {
    const tr = live.current.trig; if (!tr) return;
    editor.chain().focus().insertContentAt({ from: tr.from, to: tr.to }, [{ type: 'wikiLink', attrs: { noteId: id, title } }, { type: 'text', text: ' ' }]).run();
    setTrig(null);
  }

  useEffect(() => {
    const check = () => {
      const { selection } = editor.state;
      if (!selection.empty || !editor.isEditable) { setTrig(null); return; }
      const $f = selection.$from;
      if (!$f.parent.isTextblock || $f.parent.type.name === 'codeBlock' || $f.marks().some((m) => m.type.name === 'code' || m.type.name === 'link')) { setTrig(null); return; }
      const before = $f.parent.textBetween(0, $f.parentOffset, undefined, '￼');
      const to = selection.from;
      const lm = LINK_BEFORE.exec(before);
      const tm = lm ? null : TAG_BEFORE.exec(before);
      let t: Omit<Trigger, 'x' | 'y'> | null = null;
      if (lm) t = { kind: 'link', from: to - lm[0].length, to, query: lm[1] };
      else if (tm) t = { kind: 'tag', from: to - tm[1].length - 1, to, query: tm[1] };
      if (!t) { setTrig(null); return; }
      const c = editor.view.coordsAtPos(to);
      setTrig({ ...t, x: c.left, y: c.bottom });
    };
    editor.on('transaction', check);
    const blur = () => setTimeout(() => { if (!document.activeElement?.closest('.suggest-menu')) setTrig(null); }, 100);
    editor.on('blur', blur);
    const host = editor.view.dom.parentElement!;
    const onKey = (e: KeyboardEvent) => {
      const { trig: t, items: its, active: a } = live.current;
      if (!t) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setTrig(null); return; }
      if (!its.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setActive((a + 1) % its.length); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setActive((a - 1 + its.length) % its.length); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); its[a]?.run(); }
    };
    host.addEventListener('keydown', onKey, true);
    return () => { editor.off('transaction', check); editor.off('blur', blur); host.removeEventListener('keydown', onKey, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!trig || !items.length) return null;
  const left = Math.max(8, Math.min(trig.x, window.innerWidth - 300));
  const flip = trig.y + 300 > window.innerHeight && trig.y > 320;
  return createPortal(
    <div className="slash-menu suggest-menu" role="listbox" aria-label={trig.kind === 'tag' ? 'Tag suggestions' : 'Link to a note'} tabIndex={0}
      style={{ left, ...(flip ? { bottom: window.innerHeight - trig.y + 24 } : { top: trig.y + 6 }) }} onMouseDown={(e) => e.preventDefault()}>
      {items.map((it, i) => (
        <div key={it.key} role="option" aria-selected={i === active} className={`slash-item${i === active ? ' active' : ''}`} onMouseMove={() => setActive(i)} onClick={() => it.run()}>
          <span className="slash-ico"><Icon name={it.create ? 'plus' : trig.kind === 'tag' ? 'tag' : 'notes'} size={18} /></span>
          <span className="slash-text"><span className="slash-label">{it.label}</span>{it.hint && <span className="slash-hint">{it.hint}</span>}</span>
        </div>
      ))}
    </div>, document.body);
}

