"""H02 on the phone: two copies of the phone's editor page edit one shared note at once through the real sync server (port 4182).
The page runs exactly as in the phone; the part the phone app plays (holding the connection and passing bytes) is played here by a few lines of script
that do what mobile/src/EditorView.tsx does. Needs `npm run build:editor` first."""
import asyncio, json, os, re, subprocess, sys, time, urllib.request
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
U = 'http://127.0.0.1:4182/'; DB = f'/tmp/plive-{os.getpid()}.sqlite'
srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=dict(os.environ, SYNC_DB=DB, PORT='4182'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try: urllib.request.urlopen(U + 'api/health', timeout=1); break
    except Exception: time.sleep(0.1)
res = []
def ok(n, c, extra=''): res.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (f'  {extra}' if (extra and not c) else ''))
src = open('mobile/src/editorHtml.ts', encoding='utf8').read()
HTML = json.loads(re.search(r'EDITOR_HTML = (".*");\s*$', src, re.S).group(1))
P = lambda t: {'type': 'paragraph', 'content': [{'type': 'text', 'text': t}]}
DOC = {'type': 'doc', 'content': [{'type': 'heading', 'attrs': {'level': 1}, 'content': [{'type': 'text', 'text': 'Cell biology'}]}, P('Mitochondria make ATP.')]}
def api(path, body, token=None):
    r = urllib.request.Request(U + path, data=json.dumps(body).encode(), headers={'authorization': f'Bearer {token}'} if token else {}); return json.loads(urllib.request.urlopen(r).read())
t0 = int(time.time()); users = {}
for n in ('ana', 'ben', 'cy'): users[n] = api('api/register', {'email': f'{n}{t0}@example.com', 'password': 'correct horse battery'})['token']
space = api('api/spaces/create', {'name': 'Bio'}, users['ana'])['id']
for n, role in (('ben', 'edit'), ('cy', 'view')): api('api/spaces/join', {'token': api('api/spaces/invite', {'id': space, 'role': role, 'uses': 1}, users['ana'])['token']}, users[n])
# the part the phone app plays
NATIVE = """
window.__out = []; window.__sock = null;
const b64 = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const toPage = (m) => window.NC.receive(JSON.stringify(m));
window.ReactNativeWebView = { postMessage: (s) => {
  const m = JSON.parse(s); window.__out.push(m);
  if (m.t === 'live-open') { const w = new WebSocket(m.url); w.binaryType = 'arraybuffer'; window.__sock = w;
    w.onopen = () => setTimeout(() => toPage({ t: 'live-status', open: true }), window.__delayOpen || 0);
    w.onmessage = (e) => { if (typeof e.data === 'string') toPage({ t: 'live-data', text: e.data }); else toPage({ t: 'live-data', bin: b64(new Uint8Array(e.data)) }); };
    w.onclose = (e) => toPage({ t: 'live-status', open: false, code: e.code }); }
  else if (m.t === 'live-send' && window.__sock && window.__sock.readyState === 1) { if (m.text !== undefined) window.__sock.send(m.text); else window.__sock.send(unb64(m.bin)); }
  else if (m.t === 'live-close' && window.__sock) { window.__sock.onclose = null; window.__sock.close(); window.__sock = null; }
} };
"""
async def page(b, token, note='note-phone-1', space_id=None, url=None, delay=0):
    pg = await (await b.new_context(viewport={'width': 390, 'height': 800}, has_touch=True)).new_page(); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e)))
    await pg.add_init_script(f'window.__delayOpen = {delay};'); await pg.add_init_script(NATIVE); await pg.route('http://127.0.0.1:4182/phone-editor-test', lambda r: r.fulfill(status=200, content_type='text/html', body=HTML)); await pg.goto('http://127.0.0.1:4182/phone-editor-test'); await pg.wait_for_timeout(600)
    await pg.evaluate('(m) => window.NC.receive(JSON.stringify(m))', {'t': 'init', 'doc': DOC, 'theme': 'light', 'editable': True, 'notes': {}}); await pg.wait_for_timeout(400)
    await pg.evaluate('(m) => window.NC.receive(JSON.stringify(m))', {'t': 'live-start', 'url': url or 'ws://127.0.0.1:4182/api/live', 'token': token, 'space': space_id or space, 'note': note})
    return pg
body = lambda pg: pg.evaluate("() => [...document.querySelectorAll('.prose > *')].map(e => { const c = e.cloneNode(true); c.querySelectorAll('.collaboration-carets__caret').forEach(x => x.remove()); return c.textContent; }).join('|')")
state = lambda pg: pg.evaluate("() => { const s = window.__out.filter(m => m.t === 'live-state'); return s[s.length - 1] || null; }")
docs = lambda pg: pg.evaluate("() => window.__out.filter(m => m.t === 'doc')")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests'])
        A = await page(b, users['ana']); await A.wait_for_timeout(1200)
        B = await page(b, users['ben']); await B.wait_for_timeout(1500)
        sa, sb = await state(A), await state(B)
        ok('both pages join the live session', sa and sa['mode'] == 'live' and sb and sb['mode'] == 'live', (sa, sb))
        ok('the second person receives the note the first put in the room', (await body(B)) == (await body(A)) == 'Cell biology|Mitochondria make ATP.', (await body(A), await body(B)))
        ok('the note was put in the room once, not twice', (await body(B)).count('Mitochondria') == 1)
        ok('each page lists the other person by name', sa['others'] and sb['others'] and sa['others'][0]['name'].startswith('ben') and sb['others'][0]['name'].startswith('ana'), (sa, sb))
        ok('exactly one page is the one that saves', sa['writer'] != sb['writer'], (sa['writer'], sb['writer']))
        # type at once, in different paragraphs
        await B.locator('.prose p').last.click(); await B.keyboard.press('End'); await B.keyboard.press('Enter'); await B.wait_for_timeout(700)
        await A.locator('.prose h1').click(); await A.keyboard.press('End')
        await asyncio.gather(A.keyboard.type(' ANA-ON-PHONE', delay=60), B.keyboard.type('BEN-ON-PHONE', delay=70)); await A.wait_for_timeout(1500)
        ta, tb = await body(A), await body(B)
        ok('both pages end up identical after typing at once', ta == tb and 'ANA-ON-PHONE' in ta and 'BEN-ON-PHONE' in ta, (ta, tb))
        da, db = await docs(A), await docs(B)
        ok('the page that is not the saver marks its edits "do not save"', all(m.get('noSave') for m in (db if sa['writer'] else da)) and bool(db if sa['writer'] else da))
        saver = A if sa['writer'] else B; ds = await docs(saver)
        ok('the saver sends the full text, with both people\'s typing, for the phone to save', bool(ds) and not ds[-1].get('noSave') and 'ANA-ON-PHONE' in ds[-1]['text'] and 'BEN-ON-PHONE' in ds[-1]['text'], [(m.get('noSave'), m['text'][:60]) for m in ds[-3:]])
        await A.keyboard.type('!'); await B.wait_for_timeout(500)
        ok('a cursor with the other person\'s name is drawn', any(l.startswith('ana') for l in await B.locator('.collaboration-carets__label').all_inner_texts()))
        # hand-over
        await (A if sa['writer'] else B).close(); other = B if sa['writer'] else A; await other.wait_for_timeout(1500)
        so = await state(other); ok('when the saver leaves, the other page becomes the saver and sends the text', so['writer'] is True and any(not m.get('noSave') for m in (await docs(other))[-1:]), so)
        # read-only member and unreachable server fall back to the ordinary editor
        C = await page(b, users['cy']); await C.wait_for_timeout(1200); sc = await state(C)
        ok('a read-only member is refused and gets the ordinary editor', sc and sc['mode'] == 'none' and await C.locator('.prose[contenteditable="true"]').count() == 1, sc)
        D = await page(b, users['ben'], url='ws://127.0.0.1:9/api/live'); await D.wait_for_timeout(3600); sd = await state(D)
        ok('with no connection the ordinary editor is used after a moment', sd and sd['mode'] == 'none' and await D.locator('.prose[contenteditable="true"]').count() == 1, sd)
        await D.keyboard.type('x') if False else None
        # typing while the room is still answering is never thrown away
        E = await page(b, users['ana'], note='note-slow-1', delay=1200); await E.wait_for_timeout(500)
        await E.locator('.prose p').last.click(); await E.keyboard.type(' TYPED-EARLY'); await E.wait_for_timeout(1800)
        se = await state(E); F = await page(b, users['ben'], note='note-slow-1'); await F.wait_for_timeout(1500)
        ok('typing before the room answered is kept and becomes the shared text when the room was empty', se['mode'] == 'live' and 'TYPED-EARLY' in await body(E) and 'TYPED-EARLY' in await body(F), (se, await body(E), await body(F)))
        G = await page(b, users['ana'], note='note-slow-2'); await G.wait_for_timeout(1200)
        H = await page(b, users['ben'], note='note-slow-2', delay=1200); await H.wait_for_timeout(500)
        await H.locator('.prose p').last.click(); await H.keyboard.type(' TYPED-LATE'); await H.wait_for_timeout(1800)
        sh = await state(H); dh = await docs(H)
        ok('typing before the room answered is kept (ordinary editor) when the room already has other text', sh['mode'] == 'none' and 'TYPED-LATE' in await body(H) and any('TYPED-LATE' in m['text'] and not m.get('noSave') for m in dh), (sh, await body(H)))
        ok('no page errors', not any(pg.errs for pg in (A, B, C, D, E, F, G, H)), [pg.errs for pg in (A, B, C, D, E, F, G, H)])
        await b.close()
    print(f'{sum(res)}/{len(res)} passed'); sys.exit(0 if all(res) else 1)
try: asyncio.run(main())
finally: srv.kill()
