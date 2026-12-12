/** The phone app's PDF page: reads a PDF the phone hands over and lets the reader highlight passages. The PDF is never changed; highlights go back to the phone as messages. */
import 'pdfjs-dist/web/pdf_viewer.css';
import * as pdfjs from 'pdfjs-dist';
import workerCode from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { HIGHLIGHT_COLORS, cleanRect, type PdfHighlight, type Rect } from '../domain/files';

pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
const post = (m: unknown) => (window as unknown as { ReactNativeWebView?: { postMessage(s: string): void } }).ReactNativeWebView?.postMessage(JSON.stringify(m));
const COLORS: Record<string, string> = { yellow: 'rgba(255,214,0,.4)', green: 'rgba(60,200,100,.4)', pink: 'rgba(255,90,150,.4)', blue: 'rgba(60,140,255,.4)' };
const css = document.createElement('style');
css.textContent = `body{margin:0;font-family:system-ui,sans-serif;background:#f4f1fb;color:#1b1535}[data-theme=dark] body{background:#17142a;color:#eee}
#bar,#tools{display:flex;gap:6px;align-items:center;padding:6px 8px;flex-wrap:wrap}#bar button,#tools button{min-height:40px;min-width:40px;border:1px solid #9a8fd0;border-radius:10px;background:#fff;color:#1b1535;font-size:15px}
#tools input{flex:1;min-width:120px;min-height:40px;border:1px solid #9a8fd0;border-radius:10px;padding:0 8px;font-size:15px}
#tools button.go{background:#5b3fd6;color:#fff;border-color:#5b3fd6}#tools button:disabled{opacity:.4}
#scroll{overflow:auto;height:calc(100vh - 150px);-webkit-overflow-scrolling:touch}
.wrap{position:relative;margin:0 auto;background:#fff}.hl{position:absolute;pointer-events:none;mix-blend-mode:multiply}
.sw{width:34px!important;min-width:34px!important;min-height:34px!important;border-radius:17px!important}.sw[aria-pressed=true]{outline:3px solid #1b1535}
#list{padding:6px 10px 30px;font-size:14px}#list li{margin:6px 0}#list button{border:0;background:none;color:#5b3fd6;text-decoration:underline;font-size:14px}`;
document.head.append(css);
const app = document.getElementById('app')!;
app.innerHTML = `<div id="bar"><button id="prev" aria-label="Previous page">‹</button><span id="pg" aria-live="polite">…</span><button id="next" aria-label="Next page">›</button><button id="zo" aria-label="Zoom out">−</button><button id="zi" aria-label="Zoom in">+</button></div>
<div id="scroll" role="region" aria-label="PDF page" tabindex="0"><div class="wrap" id="wrap" hidden><canvas id="cv" aria-hidden="true"></canvas><div id="hls" aria-hidden="true"></div><div class="textLayer" id="tx"></div></div><p id="msg" role="status">Opening PDF…</p></div>
<div id="tools"><span id="sws"></span><input id="note" maxlength="500" placeholder="Note (optional)" aria-label="Note for this highlight (optional)"><button class="go" id="add" disabled>Highlight selection</button></div><ul id="list"></ul>`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let doc: PDFDocumentProxy | null = null; let page = 1; let zoom = 1; let fitted = false; let color = 'yellow'; let hls: PdfHighlight[] = []; let sel: { rects: Rect[]; quote: string } | null = null; let task: RenderTask | null = null; let gen = 0;
const uid = () => Math.random().toString(36).slice(2, 10);

for (const c of HIGHLIGHT_COLORS) { const b = document.createElement('button'); b.className = 'sw'; b.style.background = COLORS[c].replace('.4', '.9'); b.setAttribute('aria-label', `Highlight ${c}`); b.setAttribute('aria-pressed', String(c === color)); b.onclick = () => { color = c; for (const x of $('sws').children) x.setAttribute('aria-pressed', String(x === b)); }; $('sws').append(b); }

function paintHighlights() {
  const layer = $('hls'); layer.replaceChildren();
  for (const h of hls.filter((x) => x.page === page)) for (const r of h.rects) { const d = document.createElement('span'); d.className = 'hl'; d.style.cssText = `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%;background:${COLORS[h.color] ?? COLORS.yellow}`; layer.append(d); }
}
function paintList() {
  const ul = $('list'); ul.replaceChildren();
  if (!hls.length) { const li = document.createElement('li'); li.textContent = 'Select text on the page (press and hold a word), then tap Highlight selection.'; ul.append(li); return; }
  for (const h of hls) { const li = document.createElement('li'); const go = document.createElement('button'); go.textContent = `Page ${h.page}`; go.onclick = () => { page = h.page; void render(); };
    const q = document.createElement('span'); q.textContent = ` ${h.quote}${h.note ? ` — ${h.note}` : ''} `; const rm = document.createElement('button'); rm.textContent = 'Remove'; rm.setAttribute('aria-label', `Remove highlight on page ${h.page}`); rm.onclick = () => { hls = hls.filter((x) => x.id !== h.id); post({ t: 'highlights', list: hls }); paintHighlights(); paintList(); }; li.append(go, q, rm); ul.append(li); }
}
async function render() {
  if (!doc) return; const my = ++gen; task?.cancel(); $('pg').textContent = `Page ${page} of ${doc.numPages}`;
  const p = await doc.getPage(page); if (my !== gen) return;
  if (!fitted) { fitted = true; const avail = $('scroll').clientWidth - 16; zoom = Math.max(0.5, Math.min(2, avail / p.getViewport({ scale: 1 }).width)); }
  const vp = p.getViewport({ scale: zoom }); const dpr = window.devicePixelRatio || 1; const cv = $<HTMLCanvasElement>('cv'); const wrap = $('wrap'); const tx = $('tx');
  cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr); cv.style.width = `${vp.width}px`; cv.style.height = `${vp.height}px`; wrap.style.width = `${vp.width}px`; wrap.style.height = `${vp.height}px`;
  task = p.render({ canvas: cv, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined }); tx.replaceChildren(); pdfjs.setLayerDimensions(tx as HTMLDivElement, vp);
  const layer = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: tx, viewport: vp });
  try { await Promise.all([task.promise, layer.render()]); } catch { /* a newer render replaced this one */ }
  paintHighlights(); $<HTMLButtonElement>('prev').disabled = page <= 1; $<HTMLButtonElement>('next').disabled = page >= doc.numPages;
}
async function open(bytes: Uint8Array) {
  try { const t = pdfjs.getDocument({ data: bytes }); doc = await t.promise; $('wrap').hidden = false; $('msg').remove(); post({ t: 'pages', n: doc.numPages }); await render(); paintList(); }
  catch (e) { $('msg').textContent = `This PDF could not be opened: ${e instanceof Error ? e.message : 'unknown error'}.`; post({ t: 'error', message: String(e) }); }
}
$('prev').onclick = () => { if (page > 1) { page--; void render(); } }; $('next').onclick = () => { if (doc && page < doc.numPages) { page++; void render(); } };
$('zo').onclick = () => { zoom = Math.max(0.5, +(zoom - 0.2).toFixed(1)); void render(); }; $('zi').onclick = () => { zoom = Math.min(3, +(zoom + 0.2).toFixed(1)); void render(); };
document.addEventListener('selectionchange', () => {
  const s = window.getSelection(); const wrap = $('wrap'); if (!s || s.isCollapsed || !s.rangeCount || !wrap.contains(s.anchorNode)) return; const box = wrap.getBoundingClientRect();
  const rects = [...s.getRangeAt(0).getClientRects()].filter((r) => r.width > 1 && r.height > 1).map((r) => cleanRect({ x: (r.left - box.left) / box.width, y: (r.top - box.top) / box.height, w: r.width / box.width, h: r.height / box.height }));
  sel = rects.length ? { rects: rects.slice(0, 80), quote: s.toString().replace(/\s+/g, ' ').trim().slice(0, 1000) } : null; $<HTMLButtonElement>('add').disabled = !sel;
});
$('add').onclick = () => { if (!sel) return; const h: PdfHighlight = { id: uid(), page, rects: sel.rects, color: color as PdfHighlight['color'], note: $<HTMLInputElement>('note').value.trim().slice(0, 500), quote: sel.quote }; hls = [...hls, h].slice(-500);
  post({ t: 'highlights', list: hls }); sel = null; $<HTMLButtonElement>('add').disabled = true; $<HTMLInputElement>('note').value = ''; window.getSelection()?.removeAllRanges(); paintHighlights(); paintList(); };

const parts: string[] = [];
function receive(raw: string) {
  const m = JSON.parse(raw) as { t: string; [k: string]: unknown };
  if (m.t === 'init') { document.documentElement.dataset.theme = m.theme === 'dark' ? 'dark' : 'light'; hls = Array.isArray(m.highlights) ? (m.highlights as PdfHighlight[]) : []; parts.length = 0; }
  else if (m.t === 'chunk') { parts[Number(m.i)] = String(m.data); if (parts.filter(Boolean).length === Number(m.n)) { const bin = atob(parts.join('')); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); parts.length = 0; void open(bytes); } }
}
(window as unknown as { NC: { receive(s: string): void } }).NC = { receive };
window.addEventListener('message', (e) => { if (typeof e.data === 'string') { try { receive(e.data); } catch { /* ignore foreign messages */ } } });
post({ t: 'ready' });
