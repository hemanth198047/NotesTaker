// Shared by the two Marginalia extensions (kept identical; a test checks it). No dependencies.

export const DEFAULTS = { server: '', token: '' };
export async function getSettings() { return { ...DEFAULTS, ...(await chrome.storage.local.get(['server', 'token'])) }; }
export async function saveSettings(server, token) {
  const u = new URL(server.trim()); if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) throw new Error('Use an https:// address (http only for localhost).');
  const origin = u.origin;
  if (!(await chrome.permissions.request({ origins: [`${origin}/*`] }))) throw new Error('Permission to reach your server was not given.');
  await chrome.storage.local.set({ server: origin, token: token.trim() }); return origin;
}

/** Sends one note to the server's token API. Returns the new note id. */
export async function sendNote({ title, markdown, text, tags = [], source, images }) {
  const { server, token } = await getSettings(); if (!server || !token) throw new Error('Set your server address and token first.');
  const body = { title: (title || 'Untitled').slice(0, 300), tags, ...(markdown ? { markdown: markdown.slice(0, 190000) } : { text: (text || '').slice(0, 190000) }), ...(source ? { source } : {}), ...(images?.length ? { images } : {}) };
  const r = await fetch(`${server}/api/v1/notes`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The server answered ${r.status}.`);
  return j.id;
}

/**
 * Runs inside the page (chrome.scripting.executeScript), so it must not use anything from this file.
 * mode: 'selection' | 'article' | 'page'. Returns { title, url, markdown, found }.
 */
export function clipPage(mode) {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'IFRAME', 'FORM', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'CANVAS', 'VIDEO', 'AUDIO', 'TEMPLATE']);
  const CHROME = new Set(['NAV', 'ASIDE', 'FOOTER', 'HEADER']);
  const hidden = (el) => { try { const s = getComputedStyle(el); return s.display === 'none' || s.visibility === 'hidden'; } catch { return false; } };
  const abs = (h) => { try { const u = new URL(h, location.href); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
  const clean = (t) => t.replace(/\s+/g, ' ');
  function inline(node) {
    let out = '';
    for (const c of node.childNodes) {
      if (c.nodeType === 3) out += clean(c.nodeValue);
      else if (c.nodeType === 1) {
        if (SKIP.has(c.tagName.toUpperCase()) || hidden(c)) continue;
        const t = c.tagName.toUpperCase(); const inner = inline(c);
        if (t === 'A') { const h = abs(c.getAttribute('href') || ''); out += h && inner.trim() ? `[${inner.trim()}](${h})` : inner; }
        else if (t === 'STRONG' || t === 'B') out += inner.trim() ? `**${inner.trim()}**` : '';
        else if (t === 'EM' || t === 'I') out += inner.trim() ? `_${inner.trim()}_` : '';
        else if (t === 'BR') out += '\n'; else out += inner;
      }
    }
    return out;
  }
  function blocks(node, skipChrome, out) {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { const t = clean(c.nodeValue).trim(); if (t) out.push(t); continue; }
      if (c.nodeType !== 1) continue;
      const t = c.tagName.toUpperCase(); if (SKIP.has(t) || hidden(c) || (skipChrome && CHROME.has(t))) continue;
      if (/^H[1-6]$/.test(t)) { const x = inline(c).trim(); if (x) out.push(`${'#'.repeat(Math.min(3, Number(t[1])))} ${x}`); }
      else if (t === 'P') { const x = inline(c).trim(); if (x) out.push(x); }
      else if (t === 'UL' || t === 'OL') { let i = 1; for (const li of c.children) if (li.tagName.toUpperCase() === 'LI') { const x = inline(li).trim(); if (x) out.push(t === 'OL' ? `${i++}. ${x}` : `- ${x}`); } }
      else if (t === 'BLOCKQUOTE') { const x = inline(c).trim(); if (x) out.push(`> ${x}`); }
      else if (t === 'PRE') { const x = (c.textContent || '').trim(); if (x) out.push(x); }
      else if (t === 'TABLE') { for (const tr of c.querySelectorAll('tr')) { const x = [...tr.children].map((td) => clean(td.textContent || '').trim()).filter(Boolean).join(' | '); if (x) out.push(x); } }
      else blocks(c, skipChrome, out);
    }
  }
  function mainElement() {
    const direct = document.querySelector('article') || document.querySelector('[role="main"]') || document.querySelector('main');
    if (direct && (direct.textContent || '').trim().length > 400) return direct;
    let best = null; let bestScore = 0;
    for (const el of document.body.querySelectorAll('div, section')) {
      let score = 0; for (const ch of el.children) if (ch.tagName === 'P') score += (ch.textContent || '').trim().length;
      if (score > bestScore) { best = el; bestScore = score; }
    }
    return best && bestScore > 200 ? best : document.body;
  }
  const out = [];
  if (mode === 'selection') {
    const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return { title: document.title, url: location.href, markdown: '', found: false };
    const box = document.createElement('div'); for (let i = 0; i < sel.rangeCount; i++) box.appendChild(sel.getRangeAt(i).cloneContents());
    blocks(box, false, out); if (!out.length) out.push(clean(String(sel)).trim());
  } else if (mode === 'article') {
    const el = mainElement(); const h1 = el.querySelector('h1') ? '' : (document.querySelector('h1')?.textContent || '').trim();
    if (h1) out.push(`# ${clean(h1)}`); blocks(el, true, out);
  } else blocks(document.body, false, out);
  const md = out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title: document.title || location.hostname, url: location.href, markdown: md, found: md.length > 0 };
}

/** The note body: where it came from, then the content. */
export const withSource = (clip) => `Source: [${clip.title.replace(/[\[\]]/g, '')}](${clip.url})\n\n${clip.markdown}`;
