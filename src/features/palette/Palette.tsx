import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../../state/store';
import { closeDialog, index, goView } from '../../state/actions';
import { getCommands, scoreMatch } from '../../app/commands';
import { displayTitle } from '../../domain/notes';
import { Icon, type IconName } from '../../ui/Icon';
import { formatWhen } from '../../ui/format';

interface Item { key: string; kind: 'command' | 'note'; label: string; sub?: string; icon: IconName; shortcut?: string; run: () => void }

export function Palette() {
  const state = useStore((s) => s);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    input.current?.focus();
    document.body.classList.add('scroll-lock');
    return () => { document.body.classList.remove('scroll-lock'); prev?.focus?.(); };
  }, []);

  const items = useMemo<Item[]>(() => {
    const noteItem = (id: string): Item | null => {
      const n = state.notes[id];
      if (!n || n.state === 'trashed') return null;
      return { key: `n:${id}`, kind: 'note', label: displayTitle(n), sub: formatWhen(n.updatedAt), icon: 'notes', run: () => goView({ kind: n.state === 'archived' ? 'archive' : 'all' }, id) };
    };
    const cmds: Item[] = getCommands(state)
      .map((c) => ({ c, s: scoreMatch(q, `${c.title} ${c.keywords ?? ''}`) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, q ? 6 : 8)
      .map(({ c }) => ({ key: `c:${c.id}`, kind: 'command' as const, label: c.title, icon: c.icon, shortcut: c.shortcut, run: c.run }));
    const noteIds = q.trim()
      ? index.search(q).slice(0, 8).map((h) => h.id)
      : Object.values(state.notes).filter((n) => n.state === 'active').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5).map((n) => n.id);
    const notes = noteIds.map(noteItem).filter((x): x is Item => !!x);
    return q.trim() ? [...notes, ...cmds] : [...notes, ...cmds];
  }, [q, state]);

  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const run = (it?: Item) => { if (!it) return; closeDialog(); setTimeout(it.run, 0); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
    else if (e.key === 'Tab') e.preventDefault();
  };

  return createPortal(
    <div className="scrim scrim-top" onMouseDown={(e) => { if (e.target === e.currentTarget) closeDialog(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown={onKey}>
        <div className="palette-input">
          <Icon name="search" size={20} />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a note or run a command" role="combobox" aria-expanded="true"
            aria-controls="palette-list" aria-activedescendant={items[active] ? `pal-${active}` : undefined} aria-autocomplete="list" autoComplete="off" spellCheck={false} />
          <kbd className="kbd">Esc</kbd>
        </div>
        <ul id="palette-list" ref={list} role="listbox" aria-label="Results" className="palette-list">
          {items.length === 0 && <li className="palette-empty" role="presentation">Nothing matches “{q}”.</li>}
          {items.map((it, i) => (
            <li key={it.key} id={`pal-${i}`} role="option" aria-selected={i === active} className={`pal-item${i === active ? ' active' : ''}`}
              onMouseMove={() => setActive(i)} onClick={() => run(it)}>
              <Icon name={it.icon} size={18} />
              <span className="pal-label">{it.label}</span>
              <span className="pal-kind">{it.kind === 'note' ? it.sub : it.shortcut ? <kbd className="kbd">{it.shortcut}</kbd> : 'Command'}</span>
            </li>
          ))}
        </ul>
        <div className="palette-foot"><span><kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> to move</span><span><kbd className="kbd">↵</kbd> to open</span></div>
      </div>
    </div>, document.body);
}
