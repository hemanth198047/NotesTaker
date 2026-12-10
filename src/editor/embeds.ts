import { Node, mergeAttributes } from '@tiptap/core';
import { store } from '../state/store';
import { openNote } from '../state/actions';
import { resolveEmbed, runEmbedQuery, cleanEmbedAttrs, MAX_QUERY, type EmbedAttrs } from '../domain/embeds';
import { fieldsOf, showValue } from '../domain/props';
import { displayTitle } from '../domain/notes';

const attr = (name: string) => ({ default: '', parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? '', renderHTML: (a: Record<string, unknown>) => ({ [`data-${name}`]: String(a[name] ?? '') }) });
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

/** Another note's block shown here (C08). It follows the source; if the source is gone it shows the last text it saw and says so. */
export const BlockEmbed = Node.create({
  name: 'blockEmbed', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes() { return { noteId: attr('note-id'), blockId: attr('block-id'), title: attr('title'), text: attr('text') }; },
  parseHTML() { return [{ tag: 'div[data-block-embed]', getAttrs: (e) => (cleanEmbedAttrs({ noteId: (e as HTMLElement).getAttribute('data-note-id'), blockId: (e as HTMLElement).getAttribute('data-block-id') }) ? null : false) }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-block-embed': '', class: 'embed-node' })]; },
  renderText({ node }) { return String(node.attrs.text || ''); },
  addNodeView() {
    return ({ node }) => {
      const a: EmbedAttrs = { noteId: String(node.attrs.noteId), blockId: String(node.attrs.blockId), title: String(node.attrs.title), text: String(node.attrs.text) };
      const dom = el('div', 'embed-node'); dom.contentEditable = 'false'; dom.setAttribute('role', 'group');
      let last: unknown;
      const paint = () => {
        const s = store.get();
        const sig = s.notes[a.noteId];
        if (sig === last && dom.firstChild) return; last = sig;
        const host = dom.closest('[data-note-id]')?.getAttribute('data-note-id') ?? s.route.noteId ?? undefined;
        const r = resolveEmbed(s.notes, a, host ?? undefined);
        dom.replaceChildren();
        dom.setAttribute('aria-label', `Embedded block from ${r.title || 'another note'}`);
        const body = el('div', 'embed-body');
        if (r.state === 'ok') body.innerHTML = r.html; // built by blocksToHtml, which escapes all text
        else {
          const why = { 'note-missing': 'The note this came from has been deleted.', 'note-trashed': 'The note this came from is in the trash.', 'block-missing': 'This block is no longer in its note.', self: 'This block contains the embed itself, so it is not repeated here.' }[r.state];
          body.append(el('p', 'embed-gone', why));
          if (r.text) body.append(el('blockquote', 'embed-last', r.text));
        }
        const foot = el('div', 'embed-foot');
        foot.append('From ');
        if (r.state === 'ok' || r.state === 'note-trashed') { const b = el('button', 'link-btn', r.title || 'Untitled'); b.type = 'button'; b.addEventListener('click', () => openNote(a.noteId)); foot.append(b); } else foot.append(r.title || 'a deleted note');
        dom.append(body, foot);
      };
      paint();
      const off = store.subscribe(paint);
      return { dom, stopEvent: () => false, ignoreMutation: () => true, destroy: off };
    };
  },
});

/** A live list of notes that match a query (D07). Edited in place. */
export const QueryBlock = Node.create({
  name: 'queryBlock', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes() { return { q: attr('q') }; },
  parseHTML() { return [{ tag: 'div[data-query-block]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-query-block': '', class: 'query-node' })]; },
  renderText({ node }) { return `Query: ${String(node.attrs.q || '')}`; },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let q = String(node.attrs.q); let editing = !q.trim(); let last: unknown;
      const dom = el('div', 'query-node'); dom.contentEditable = 'false'; dom.setAttribute('role', 'group'); dom.setAttribute('aria-label', 'Query results');
      const save = (v: string) => { const pos = getPos(); if (typeof pos !== 'number') return; q = v.trim().slice(0, MAX_QUERY); editing = false; last = undefined; editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, q })); };
      const paint = () => {
        const s = store.get();
        const sig = [s.notes, s.propDefs, s.notebooks, editing, q] as const;
        if (last && (last as typeof sig).every((x, i) => x === sig[i])) return; last = sig;
        dom.replaceChildren();
        const head = el('div', 'query-head');
        if (editing) {
          const form = el('form', 'query-form'); const lab = el('label', undefined, 'Query'); const input = el('input'); input.value = q; input.maxLength = MAX_QUERY; input.placeholder = 'Status=Doing tag:biology notebook:Biology words';
          input.setAttribute('aria-label', 'Query'); lab.append(input);
          const ok = el('button', 'btn btn-primary btn-sm', 'Show results'); ok.type = 'submit'; form.append(lab, ok);
          form.addEventListener('submit', (e) => { e.preventDefault(); save(input.value); });
          form.addEventListener('keydown', (e) => { e.stopPropagation(); });
          head.append(form); dom.append(head);
          const hint = el('p', 'muted', 'Words match titles and text. name=value, name!=value, name>5, name~part match properties. tag:x and notebook:Name narrow further.'); dom.append(hint);
          return;
        }
        const host = dom.closest('[data-note-id]')?.getAttribute('data-note-id') ?? s.route.noteId ?? undefined;
        const rows = runEmbedQuery(Object.values(s.notes), Object.values(s.notebooks), s.propDefs, q, host ?? undefined);
        head.append(el('span', 'query-q', `Query: ${q}`), el('span', 'muted', ` · ${rows.length}${rows.length === 50 ? '+' : ''} ${rows.length === 1 ? 'note' : 'notes'}`));
        const edit = el('button', 'link-btn', 'Edit query'); edit.type = 'button'; edit.addEventListener('click', () => { editing = true; last = undefined; paint(); (dom.querySelector('input') as HTMLInputElement | null)?.focus(); }); head.append(edit);
        dom.append(head);
        if (!rows.length) { dom.append(el('p', 'muted', 'No notes match this query.')); return; }
        const ul = el('ul', 'query-list');
        for (const n of rows) {
          const li = el('li'); const b = el('button', 'link-btn', displayTitle(n)); b.type = 'button'; b.addEventListener('click', () => openNote(n.id)); li.append(b);
          const f = fieldsOf(n); const vals = s.propDefs.map((d) => (f[d.id] === undefined ? '' : `${d.name}: ${showValue(f[d.id])}`)).filter(Boolean).slice(0, 3);
          if (vals.length) li.append(el('span', 'muted', ` — ${vals.join(' · ')}`));
          ul.append(li);
        }
        dom.append(ul);
      };
      paint();
      const off = store.subscribe(paint);
      return { dom, stopEvent: (e) => dom.contains(e.target as globalThis.Node) && (e.target as HTMLElement).tagName !== 'DIV', ignoreMutation: () => true, destroy: off };
    };
  },
});
