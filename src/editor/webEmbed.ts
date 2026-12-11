import { Node, mergeAttributes } from '@tiptap/core';
import { store } from '../state/store';
import { isEmbedUrl } from '../domain/webEmbed';

/** A web page shown in the note (B07). Nothing is requested from the other site until the person presses Load. */
export const WebEmbed = Node.create({
  name: 'webEmbed', group: 'block', atom: true, selectable: true, draggable: true,
  addAttributes() {
    const a = (n: string) => ({ default: '', parseHTML: (el: HTMLElement) => el.getAttribute(`data-${n}`) ?? '', renderHTML: (x: Record<string, unknown>) => ({ [`data-${n}`]: String(x[n] ?? '') }) });
    return { url: a('url'), provider: a('provider'), link: a('link') };
  },
  parseHTML() { return [{ tag: 'div[data-web-embed]', getAttrs: (e) => (isEmbedUrl((e as HTMLElement).getAttribute('data-url')) ? null : false) }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-web-embed': '', class: 'web-embed' }), String(HTMLAttributes['data-provider'] || 'Web page')]; },
  renderText({ node }) { return String(node.attrs.link || ''); },
  addNodeView() {
    return ({ node }) => {
      const url = String(node.attrs.url), provider = String(node.attrs.provider || 'web page'), link = String(node.attrs.link);
      const dom = document.createElement('div'); dom.className = 'web-embed'; dom.contentEditable = 'false'; dom.setAttribute('role', 'group'); dom.setAttribute('aria-label', `Embedded ${provider}`);
      let loaded = false; let allowed = !!store.get().prefs.webEmbeds;
      const paint = () => {
        dom.replaceChildren();
        const ok = isEmbedUrl(url);
        const p = document.createElement('p'); p.className = 'we-text';
        if (!ok) { p.textContent = 'This embed address is not allowed.'; dom.append(p); return; }
        p.textContent = `${provider}. Loading it contacts ${new URL(url).hostname}, which can see that you opened this note.`; dom.append(p);
        const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary'; b.textContent = `Load ${provider}`;
        if (!store.get().prefs.webEmbeds) { b.disabled = true; b.title = 'Turn on web embeds in Settings first'; }
        b.addEventListener('click', () => {
          const f = document.createElement('iframe'); f.src = url; f.title = `${provider} embed`; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer';
          f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups'); f.setAttribute('allow', 'fullscreen; picture-in-picture'); f.className = 'we-frame';
          loaded = true; dom.replaceChildren(f);
        });
        const a = document.createElement('a'); a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Open in a new tab';
        dom.append(b, ' ', a);
      };
      paint();
      const off = store.subscribe(() => { const now = !!store.get().prefs.webEmbeds; if (now !== allowed) { allowed = now; if (!loaded) paint(); } });
      return { dom, destroy: off, stopEvent: () => true, ignoreMutation: () => true };
    };
  },
});
