// The page a share link opens. It does not start the app: no notes database, no service worker, no storage of any kind.
import { blocksToHtml } from '../domain/html';
import { fromPassword, openSealed, parseShareHash, type Snapshot, type PwParams } from '../sync/share';
import './share.css';

const view = document.getElementById('view')!;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function message(title: string, body: string) { view.innerHTML = `<section class="card"><h1>${esc(title)}</h1><p>${esc(body)}</p></section>`; document.title = `${title} · Marginalia`; }

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), referrerPolicy: 'no-referrer', credentials: 'omit' });
  let json: Record<string, unknown> = {}; try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

function render(s: Snapshot) {
  const notes: string[] = [];
  const body = blocksToHtml(s.doc.content ?? [], { notes, imageSrc: () => null });
  const fn = notes.length ? `<section class="footnotes"><h2>Notes</h2><ol>${notes.map((t, i) => `<li id="fn${i + 1}">${esc(t)}</li>`).join('')}</ol></section>` : '';
  const when = s.at ? new Date(s.at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
  view.innerHTML = `<article class="note"><h1 class="note-title">${esc(s.title.trim() || 'Untitled')}</h1>${body}${fn}</article><footer>Shared with Marginalia${when ? ` · saved ${esc(when)}` : ''} · read only · pictures and files are not included</footer>`;
  document.title = `${s.title.trim() || 'Untitled'} · Marginalia`;
}

async function load() {
  const p = parseShareHash(location.hash);
  if (!p) return message('This link is incomplete', 'Ask the person who shared it to send the whole link again.');
  const meta = await post('/api/share/meta', { id: p.id }).catch(() => null);
  if (!meta) return message('Cannot reach the server', 'Check your connection and reload.');
  if (meta.status === 429) return message('Too many requests', 'Wait a minute and reload.');
  if (meta.status !== 200) return message('This link is not available', 'It was turned off, or it never existed.');
  if (meta.json.password) return askPassword(p.id, meta.json.kdf as PwParams);
  if (!p.key) return message('This link is incomplete', 'The key is missing from the address. Ask for the whole link again.');
  const r = await post('/api/share/open', { id: p.id });
  if (r.status !== 200) return message('This link is not available', 'It was turned off, or it never existed.');
  try { render(await openSealed(String(r.json.ct), { key: p.key })); }
  catch { message('This link cannot be opened', 'The key does not fit this note. Ask for the whole link again.'); }
}

function askPassword(id: string, kdf: PwParams, wrong = false) {
  view.innerHTML = `<section class="card"><h1>This note has a password</h1><form id="pw"><label for="p">Password</label><input id="p" type="password" autocomplete="off" required />${wrong ? '<p class="err" role="alert">That password did not work.</p>' : ''}<button type="submit">Open note</button></form></section>`;
  document.title = 'Password needed · Marginalia';
  const form = document.getElementById('pw') as HTMLFormElement; const input = document.getElementById('p') as HTMLInputElement; input.focus();
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = form.querySelector('button')!; btn.disabled = true; btn.textContent = 'Opening…';
    try {
      const d = await fromPassword(input.value, kdf);
      const r = await post('/api/share/open', { id, verifier: d.verifier });
      if (r.status === 429) return message('Too many wrong passwords', 'Wait a minute and try again.');
      if (r.status !== 200) return askPassword(id, kdf, true);
      render(await openSealed(String(r.json.ct), { raw: d.key }));
    } catch { askPassword(id, kdf, true); }
  });
}

window.addEventListener('hashchange', () => { void load(); });
void load();
