import { Node, Extension, mergeAttributes } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { blockText, formatClock, matchMarks } from '../domain/audio';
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
      let last = ''; let shownVersion: number | undefined;
      const paint = () => {
        const m = store.get().files[id];
        if (m && shownVersion !== undefined && m.version !== shownVersion) { void fileUrl(id).then((u) => { if (u) img.src = u; }); }
        shownVersion = m?.version;
        if (m?.sketch) { ink.replaceChildren(); last = ''; dom.setAttribute('aria-label', `${alt ? `Handwriting: ${alt}` : 'Handwritten page'}. Press Enter to write on it.`); return; }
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
      let audioEl: HTMLAudioElement | null = null; let paintedAudio = '';
      const paint = () => {
        const m = store.get().files[id];
        if (m?.kind === 'audio') {
          // A recording: a native player (keyboard and screen reader friendly) plus a button for the transcript and typing marks.
          const key = `${m.name}|${m.duration}|${m.segments?.length ?? 0}|${m.marks?.length ?? 0}`;
          if (key === paintedAudio) return;
          paintedAudio = key; dom.className = 'attach-node audio-node'; dom.removeAttribute('role'); dom.removeAttribute('tabindex'); dom.removeAttribute('aria-label');
          const label = document.createElement('span'); label.className = 'attach-name'; label.textContent = m.name;
          const len = document.createElement('span'); len.className = 'attach-size'; len.textContent = m.duration ? formatClock(m.duration) : '';
          const more = document.createElement('button'); more.type = 'button'; more.className = 'link-btn audio-more';
          more.textContent = m.segments?.length ? 'Transcript and marks' : m.marks?.length ? 'Typing marks' : 'Details';
          more.addEventListener('click', (e) => { e.stopPropagation(); open(dom, id); });
          const keep = audioEl; const el = keep ?? document.createElement('audio');
          el.controls = true; el.preload = 'metadata'; el.setAttribute('data-file-id', id); el.setAttribute('aria-label', `Play ${m.name}`);
          if (!keep) { const now = fileUrlNow(id); if (now) el.src = now; else void fileUrl(id).then((u) => { if (u) el.src = u; }); }
          audioEl = el;
          const head = document.createElement('div'); head.className = 'audio-head'; head.append(label, len, more);
          dom.replaceChildren(head, el);
          return;
        }
        const name = m?.name ?? String(node.attrs.name);
        const size = m?.size ?? Number(node.attrs.size);
        const pdf = m?.kind === 'pdf'; const vid = m?.kind === 'video';
        dom.textContent = '';
        const icon = document.createElement('span'); icon.className = 'attach-ico'; icon.textContent = pdf ? 'PDF' : vid ? 'VIDEO' : 'FILE'; icon.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span'); label.className = 'attach-name'; label.textContent = name;
        const meta = document.createElement('span'); meta.className = 'attach-size'; meta.textContent = `${formatBytes(size)}${m ? '' : ' · not on this device'}`;
        dom.append(icon, label, meta);
        dom.setAttribute('aria-label', `${pdf ? 'PDF' : vid ? 'Video' : 'File'}: ${name}, ${formatBytes(size)}. Press Enter to ${pdf || vid ? 'open' : 'download'}.`);
      };
      paint();
      const off = store.subscribe(paint);
      dom.addEventListener('click', () => { if (store.get().files[id]?.kind !== 'audio') open(dom, id); });
      dom.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter' && store.get().files[id]?.kind !== 'audio') { e.preventDefault(); open(dom, id); } });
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

/** Little play buttons beside the blocks that were typed while a recording ran. Tapping one plays the recording from that moment. */
export const AudioMarks = Extension.create({
  name: 'audioMarks',
  addProseMirrorPlugins() {
    return [new Plugin({
      props: {
        decorations(state) {
          const files = store.get().files;
          const audio: string[] = [];
          state.doc.descendants((n) => { if (n.type.name === 'attachment' && files[n.attrs.fileId]?.kind === 'audio' && files[n.attrs.fileId]?.marks?.length) audio.push(String(n.attrs.fileId)); return false; });
          if (!audio.length) return null;
          const blocks: { pos: number; text: string }[] = [];
          state.doc.forEach((n, pos) => blocks.push({ pos, text: n.type.name === 'attachment' ? '' : blockText(n.toJSON()) }));
          const decos: Decoration[] = [];
          const used = new Set<number>();
          for (const fid of audio) {
            const hits = matchMarks(blocks.map((b, i) => (used.has(i) ? '' : b.text)), files[fid].marks ?? []);
            for (const { block, mark } of hits) {
              used.add(block);
              const b = blocks[block];
              decos.push(Decoration.widget(b.pos + 1, (view) => {
                const btn = document.createElement('button');
                btn.type = 'button'; btn.className = 'mark-badge'; btn.contentEditable = 'false';
                btn.textContent = `\u25B6 ${formatClock(mark.t)}`;
                btn.setAttribute('aria-label', `Play recording from ${formatClock(mark.t)}`);
                btn.addEventListener('mousedown', (e) => e.preventDefault());
                btn.addEventListener('click', (e) => {
                  e.preventDefault();
                  const el = view.dom.querySelector<HTMLAudioElement>(`audio[data-file-id="${fid}"]`);
                  if (el) { el.currentTime = mark.t; void el.play().catch(() => undefined); }
                });
                return btn;
              }, { side: -1, key: `mark-${fid}-${block}-${mark.t}` }));
            }
          }
          return DecorationSet.create(state.doc, decos);
        },
      },
      view(view) {
        let last = store.get().files;
        const off = store.subscribe(() => { const f = store.get().files; if (f !== last) { last = f; if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta('audioMarks', true)); } });
        return { destroy: off };
      },
    })];
  },
});
