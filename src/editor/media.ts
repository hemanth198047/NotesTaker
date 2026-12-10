import { Node, Extension, mergeAttributes } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { store } from '../state/store';
import { fileUrl, fileUrlNow } from '../state/actions';
import { formatBytes, isFileId } from '../domain/files';

export const FILE_EVENT = 'marginalia:open-file';
export const DROP_EVENT = 'marginalia:drop-files';
export interface OpenFileDetail { fileId: string }

const attr = (name: string) => ({ default: '', parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? '', renderHTML: (a: Record<string, unknown>) => ({ [`data-${name}`]: String(a[name] ?? '') }) });

const open = (dom: HTMLElement, fileId: string) => dom.dispatchEvent(new CustomEvent<OpenFileDetail>(FILE_EVENT, { bubbles: true, detail: { fileId } }));

/** A picture stored with the note. Marks and drawings made over it are kept separately, so the original is never changed. */
export const ImageNode = Node.create({
  name: 'image',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() { return { fileId: attr('file-id'), alt: attr('alt') }; },
  parseHTML() { return [{ tag: 'figure[data-image]', getAttrs: (el) => (isFileId((el as HTMLElement).getAttribute('data-file-id')) ? null : false) }]; },
  renderHTML({ HTMLAttributes }) { return ['figure', mergeAttributes(HTMLAttributes, { 'data-image': '', class: 'img-node' })]; },
  renderText({ node }) { return String(node.attrs.alt || 'Picture'); },
  addNodeView() {
    return ({ node }) => {
      const id = String(node.attrs.fileId);
      const alt = String(node.attrs.alt);
      const dom = document.createElement('figure');
      dom.className = 'img-node'; dom.setAttribute('data-image', ''); dom.contentEditable = 'false'; dom.tabIndex = 0; dom.setAttribute('role', 'button');
      dom.setAttribute('aria-label', `${alt ? `Picture: ${alt}` : 'Picture'}. Press Enter to open, mark up or read its text.`);
      const img = document.createElement('img');
      img.alt = alt; img.draggable = false; img.decoding = 'async';
      const svgNS = 'http://www.w3.org/2000/svg';
      const ink = document.createElementNS(svgNS, 'svg');
      ink.setAttribute('class', 'img-ink'); ink.setAttribute('viewBox', '0 0 1 1'); ink.setAttribute('preserveAspectRatio', 'none'); ink.setAttribute('aria-hidden', 'true');
      dom.append(img, ink);
      const missing = () => { dom.classList.add('img-missing'); img.removeAttribute('src'); };
      const now = fileUrlNow(id);
      if (now) img.src = now; else void fileUrl(id).then((u) => { if (u) img.src = u; else missing(); });
      let last = '';
      const paint = () => {
        const m = store.get().files[id];
        const key = JSON.stringify(m?.ink ?? null) + (m?.w ?? '') + (m?.h ?? '');
        if (key === last) return;
        last = key;
        if (m?.w && m.h) img.style.aspectRatio = `${m.w} / ${m.h}`;
        ink.replaceChildren(...(m?.ink ?? []).map((s) => {
          const p = document.createElementNS(svgNS, 'polyline');
          p.setAttribute('points', s.points.map((q) => `${q[0]},${q[1]}`).join(' '));
          p.setAttribute('fill', 'none'); p.setAttribute('stroke', s.color); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
          p.setAttribute('stroke-width', String(s.width)); p.setAttribute('vector-effect', 'none');
          return p;
        }));
      };
      paint();
      const off = store.subscribe(paint);
      dom.addEventListener('click', () => open(dom, id));
      dom.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); open(dom, id); } });
      return { dom, destroy: off, stopEvent: () => true, ignoreMutation: () => true };
    };
  },
});

/** A file chip. Opening it shows a PDF, or downloads anything else. */
export const AttachmentNode = Node.create({
  name: 'attachment',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() { return { fileId: attr('file-id'), name: attr('name'), size: { default: 0, parseHTML: (el: HTMLElement) => Number(el.getAttribute('data-size')) || 0, renderHTML: (a: Record<string, unknown>) => ({ 'data-size': String(a.size ?? 0) }) } }; },
  parseHTML() { return [{ tag: 'div[data-attachment]', getAttrs: (el) => (isFileId((el as HTMLElement).getAttribute('data-file-id')) ? null : false) }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-attachment': '', class: 'attach-node' })]; },
  renderText({ node }) { return String(node.attrs.name); },
  addNodeView() {
    return ({ node }) => {
      const id = String(node.attrs.fileId);
      const dom = document.createElement('div');
      dom.className = 'attach-node'; dom.setAttribute('data-attachment', ''); dom.contentEditable = 'false'; dom.tabIndex = 0; dom.setAttribute('role', 'button');
      const paint = () => {
        const m = store.get().files[id];
        const name = m?.name ?? String(node.attrs.name);
        const size = m?.size ?? Number(node.attrs.size);
        const pdf = m?.kind === 'pdf';
        dom.textContent = '';
        const icon = document.createElement('span'); icon.className = 'attach-ico'; icon.textContent = pdf ? 'PDF' : 'FILE'; icon.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span'); label.className = 'attach-name'; label.textContent = name;
        const meta = document.createElement('span'); meta.className = 'attach-size'; meta.textContent = `${formatBytes(size)}${m ? '' : ' · not on this device'}`;
        dom.append(icon, label, meta);
        dom.setAttribute('aria-label', `${pdf ? 'PDF' : 'File'}: ${name}, ${formatBytes(size)}. Press Enter to ${pdf ? 'open' : 'download'}.`);
      };
      paint();
      const off = store.subscribe(paint);
      dom.addEventListener('click', () => open(dom, id));
      dom.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); open(dom, id); } });
      return { dom, destroy: off, stopEvent: () => true, ignoreMutation: () => true };
    };
  },
});

/** Files pasted or dropped onto the note are handed to the editor pane, which stores them and inserts the result. */
export const MediaDrop = Extension.create({
  name: 'mediaDrop',
  addProseMirrorPlugins() {
    const send = (view: { dom: HTMLElement }, files: File[]) => view.dom.dispatchEvent(new CustomEvent<File[]>(DROP_EVENT, { bubbles: true, detail: files }));
    return [new Plugin({
      props: {
        handlePaste(view, event) {
          const files = [...(event.clipboardData?.files ?? [])];
          if (!files.length) return false;
          // Text copied from a web page often comes with a picture of it as well; when there is text, paste the text.
          if (event.clipboardData?.getData('text/plain') && !files.every((f) => f.type.startsWith('image/') && !event.clipboardData?.getData('text/html'))) return false;
          send(view, files); return true;
        },
        handleDrop(view, event) {
          const files = [...(event.dataTransfer?.files ?? [])];
          if (!files.length) return false;
          event.preventDefault(); send(view, files); return true;
        },
      },
    })];
  },
});
