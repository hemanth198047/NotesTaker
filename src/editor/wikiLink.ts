import { Node, mergeAttributes } from '@tiptap/core';
import { NOTE_ID_RE } from '../domain/links';
import { isBlockId } from '../domain/blockIds';
import { gotoBlock } from '../state/actions';
import { displayTitle } from '../domain/notes';
import { store } from '../state/store';
import { routeHref } from '../app/route';

/** An inline link to another note. Shows that note's current title, so renaming it updates every link. */
export const WikiLink = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      noteId: { default: '', parseHTML: (el) => { const v = el.getAttribute('data-note-id') ?? ''; return NOTE_ID_RE.test(v) ? v : ''; }, renderHTML: (a) => ({ 'data-note-id': a.noteId }) },
      blockId: { default: '', parseHTML: (el) => { const v = el.getAttribute('data-block-id') ?? ''; return isBlockId(v) ? v : ''; }, renderHTML: (a) => (a.blockId ? { 'data-block-id': a.blockId } : {}) },
      title: { default: '', parseHTML: (el) => (el.getAttribute('data-title') ?? el.textContent ?? '').slice(0, 300), renderHTML: (a) => ({ 'data-title': a.title }) },
    };
  },
  parseHTML() { return [{ tag: 'a[data-wikilink]', getAttrs: (el) => (NOTE_ID_RE.test((el as HTMLElement).getAttribute('data-note-id') ?? '') ? null : false) }]; },
  renderHTML({ HTMLAttributes, node }) { return ['a', mergeAttributes(HTMLAttributes, { 'data-wikilink': '', class: 'wikilink' }), String(node.attrs.title)]; },
  renderText({ node }) { return `[[${String(node.attrs.title)}]]`; },
  addNodeView() {
    return ({ node }) => {
      const id = String(node.attrs.noteId);
      const fallback = String(node.attrs.title);
      const dom = document.createElement('a');
      dom.className = 'wikilink';
      dom.setAttribute('data-wikilink', '');
      dom.setAttribute('data-note-id', id);
      dom.contentEditable = 'false';
      dom.tabIndex = 0;
      let last = '';
      const paint = () => {
        const target = store.get().notes[id];
        const missing = !target;
        const trashed = target?.state === 'trashed';
        const text = (target ? displayTitle(target) : fallback || 'Missing note') + (node.attrs.blockId ? ' ¶' : '');
        const key = `${text}|${missing}|${trashed}`;
        if (key === last) return;
        last = key;
        dom.textContent = text;
        dom.classList.toggle('wl-missing', missing);
        dom.classList.toggle('wl-trashed', trashed);
        dom.setAttribute('aria-label', `Link to note ${text}${missing ? ' (not found)' : trashed ? ' (in Trash)' : ''}`);
        dom.title = missing ? 'This note no longer exists' : trashed ? 'This note is in Trash. Open it to restore it.' : 'Open linked note';
        if (missing) dom.removeAttribute('href'); else dom.setAttribute('href', routeHref(store.get().route.view, id));
      };
      paint();
      const off = store.subscribe(paint);
      const block = String(node.attrs.blockId || '');
      const open = (e: Event) => { e.preventDefault(); if (!store.get().notes[id]) return; if (block) gotoBlock(id, block); else location.hash = routeHref(store.get().route.view, id); };
      dom.addEventListener('click', open);
      dom.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') open(e); });
      return { dom, destroy: off, stopEvent: () => false, ignoreMutation: () => true };
    };
  },
});
