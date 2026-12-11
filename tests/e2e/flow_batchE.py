"""Batch E: browser extensions, email-in (SMTP), Slack webhook format, markdown notes through the API. Own server on 4180 (npm run build first)."""
import asyncio, json, os, subprocess, sys, time
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4180/'
DB = f'/tmp/e2e-sync-{os.getpid()}.sqlite'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

srv = None
def start_server():
    global srv
    env = dict(os.environ, SYNC_DB=DB, PORT='4180', INBOUND_SMTP_PORT='2525', INBOUND_DOMAIN='mail.test', INBOUND_HOST='127.0.0.1', ALLOW_PRIVATE_WEBHOOKS='1')
    srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try:
            import urllib.request; urllib.request.urlopen(URL + 'api/health', timeout=1); return
        except Exception: time.sleep(0.1)
    raise RuntimeError('server did not start')
import atexit
def stop_server():
    global srv
    if srv: srv.kill(); srv.wait(); srv = None

atexit.register(lambda: stop_server())
async def until(pg, js, timeout=15000, arg=None):
    t0 = time.time()
    while (time.time() - t0) * 1000 < timeout:
        try:
            if await pg.evaluate(js, arg): return True
        except Exception: pass
        await pg.wait_for_timeout(120)
    return False

DUMP = """() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const db = r.result; const out = {}; let n = 0;
  for (const s of ['notes', 'notebooks']) { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { out[s] = q.result; if (++n === 2) { db.close(); res(out); } }; } }; })"""
async def dump(pg):
    d = await pg.evaluate(DUMP)
    for n in d['notes']: n.pop('rev', None); n.pop('deviceId', None)
    d['notes'].sort(key=lambda n: n['id']); d['notebooks'].sort(key=lambda n: n['id'])
    return json.dumps(d, sort_keys=True)
async def titles(pg): return sorted(n['title'] for n in json.loads(await dump(pg))['notes'])
async def texts(pg): return sorted(n['text'] for n in json.loads(await dump(pg))['notes'])

async def blank(ctx):
    pg = await ctx.new_page(); await pg.goto(URL); await pg.wait_for_timeout(500)
    await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400); return pg
async def new_note(pg, title, body=''):
    await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
    if body: await pg.keyboard.type(body)
    await pg.wait_for_timeout(900)
async def open_sync(pg):
    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
    await pg.get_by_role('button', name='Sync settings').or_(pg.get_by_role('button', name='Set up sync')).click(); await pg.wait_for_timeout(300)
async def close_dialogs(pg):
    for _ in range(3):
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
async def sign_in(pg, mode, email, pw):
    await open_sync(pg)
    await pg.get_by_role('radio', name='Create an account' if mode == 'register' else 'I have an account').click()
    await pg.get_by_label('Email').fill(email); await pg.get_by_label('Password').fill(pw)
    await pg.get_by_role('button', name='Create account and sync' if mode == 'register' else 'Sign in and sync').click()
    good = await until(pg, "() => !!document.querySelector('#sync-status') && /Up to date/.test(document.querySelector('#sync-status').textContent)")
    await close_dialogs(pg); return good
async def sync(pg):
    await open_sync(pg); await pg.get_by_role('button', name='Sync now').click(); await pg.wait_for_timeout(200)
    good = await until(pg, "() => /Up to date/.test(document.querySelector('#sync-status')?.textContent || '')")
    await close_dialogs(pg); await pg.wait_for_timeout(300); return good
async def open_note(pg, title):
    await pg.locator('.row', has_text=title).first.click(); await pg.wait_for_timeout(500)
async def type_end(pg, text):
    await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.type(text); await pg.wait_for_timeout(1200)




AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' ; ')))"
async def axe(pg, name):
    bad = []
    for th in ('light', 'dark'):
        await pg.evaluate(f"document.documentElement.dataset.theme='{th}'"); await pg.wait_for_timeout(450)
        if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
        bad += [f'{th}: {v}' for v in await pg.evaluate(RUN)]
    ok(f'accessibility: {name}', not bad)
    if bad: print(bad)
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(500)

import sqlite3, socket, urllib.request, shutil, threading, http.server, re
PW = 'correct horse battery'
def docof(nid):
    con = sqlite3.connect(DB); r = con.execute("SELECT data FROM records WHERE coll='notes' AND id=?", (nid,)).fetchone(); con.close(); return json.loads(r[0])['doc']
def api(path, body=None, token=None, method='POST'):
    req = urllib.request.Request('http://localhost:4180' + path, data=None if method == 'GET' else json.dumps(body or {}).encode(), method=method, headers={'content-type': 'application/json', **({'authorization': 'Bearer ' + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=10) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
def smtp(lines, port=2525):
    s = socket.create_connection(('127.0.0.1', port), timeout=5); f = s.makefile('rwb', buffering=0); out = [f.readline().decode().strip()]
    for l in lines:
        f.write((l + '\r\n').encode())
        if l == '.':  # end of data
            out.append(f.readline().decode().strip()); continue
        if getattr(smtp, 'in_data', False): continue
        resp = f.readline().decode().strip()
        while resp[3:4] == '-': resp = f.readline().decode().strip()
        out.append(resp)
    s.close(); return out
def mail(to, subject, body, frm='sam@example.com'):
    s = socket.create_connection(('127.0.0.1', 2525), timeout=5); f = s.makefile('rwb', buffering=0); r = []
    rd = lambda: (lambda x: x)(f.readline().decode().strip())
    r.append(rd())
    def cmd(c):
        f.write((c + '\r\n').encode()); x = rd()
        while x[3:4] == '-': x = rd()
        r.append(x)
    cmd('EHLO test'); cmd(f'MAIL FROM:<{frm}>'); cmd(f'RCPT TO:<{to}>')
    if r[-1].startswith('250'):
        cmd('DATA'); f.write((f'From: Sam <{frm}>\r\nSubject: {subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{body}\r\n.\r\n').encode()); r.append(rd())
    cmd('QUIT'); s.close(); return r

ARTICLE = """<!doctype html><html><head><title>How cells divide</title></head><body>
<nav><a href="/home">Home</a> <a href="/about">About</a></nav>
<main><article><h1>How cells divide</h1><p>Mitosis is the process by which <strong>one cell</strong> becomes two. See <a href="https://example.org/mitosis">the full guide</a> for more detail than fits here, including the stages of prophase and metaphase.</p>
<h2>Stages</h2><ul><li>Prophase</li><li>Metaphase</li></ul><blockquote>Cells come only from cells. This is a very important idea in biology.</blockquote>
<p>Chromosomes line up in the middle of the cell before they are pulled apart into two identical sets, one for each new cell.</p></article></main>
<aside>SIDEBAR-NOISE advertisement</aside><footer>FOOTER-NOISE</footer><script>var x = 'SCRIPT-NOISE';</script></body></html>"""
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self): self.send_response(200); self.send_header('content-type', 'text/html'); self.end_headers(); self.wfile.write(ARTICLE.encode())
    def log_message(self, *a): pass

async def main():
    subprocess.run(['pkill', '-f', 'server/index.mjs']); time.sleep(0.5)
    if os.path.exists(DB): os.remove(DB)
    start_server()
    pid = os.getpid()
    st, r = api('/api/register', {'email': f'e{pid}@example.com', 'password': PW}); sess = r['token']
    st, r = api('/api/tokens/create', {'name': 'clipper', 'scope': 'write'}, sess); tok = r['token']
    st, r = api('/api/tokens/create', {'name': 'inbox only', 'scope': 'inbox'}, sess); tok_inbox = r['token']

    # ---- J02 mail in
    st, a = api('/api/alias/get', {}, sess); ok('mail is switched on and no address exists yet', a.get('on') and a.get('domain') == 'mail.test' and a.get('alias') is None)
    st, a = api('/api/alias/new', {}, sess); addr = a['address']; local = a['alias']
    ok('a personal address is made', addr == f"{local}@mail.test" and local.startswith('in-'))
    r = mail(addr, 'Reading list', 'Read chapter 4\nThen chapter 5')
    ok('mail to the address is accepted', r[-2].startswith('250') and any(x.startswith('250 Saved') for x in r))
    st, lst = api('/api/v1/notes', None, tok, 'GET'); mine = [n for n in lst['notes'] if n['title'] == 'Reading list']
    ok('it became a note tagged email with the sender and text', len(mine) == 1 and 'email' in mine[0].get('tags', []) and 'Sam <sam@example.com>' in mine[0].get('text', '') and 'chapter 5' in mine[0].get('text', ''))
    ok('mail to an unknown address is refused', mail('in-nobody@mail.test', 'x', 'y')[3].startswith('550'))
    ok('mail for another domain is refused', mail('x@elsewhere.org', 'x', 'y')[3].startswith('550'))
    st, a = api('/api/alias/allow', {'list': ['teacher@school.org']}, sess)
    r = mail(addr, 'Not allowed', 'spam body'); st, lst = api('/api/v1/notes', None, tok, 'GET')
    ok('with an allow list, other senders are refused', any(x.startswith('550') for x in r) and not any(n['title'] == 'Not allowed' for n in lst['notes']))
    r = mail(addr, 'Homework', 'Page 12', frm='teacher@school.org'); st, lst = api('/api/v1/notes', None, tok, 'GET')
    ok('an allowed sender gets through', any(n['title'] == 'Homework' for n in lst['notes']))
    st, bad = api('/api/alias/allow', {'list': ['not an address']}, sess); ok('a bad allow-list entry is refused', st == 400)
    st, a2 = api('/api/alias/new', {}, sess); ok('a new address replaces the old one', a2['alias'] != local and mail(addr, 'old', 'x', frm='teacher@school.org')[3].startswith('550'))

    # ---- markdown through the API and Slack webhook format
    st, r = api('/api/v1/notes', {'title': 'Clip test', 'markdown': '# Heading\n\n- one\n- two\n\nSee [site](https://example.org) and **bold**.', 'tags': ['clip'], 'source': 'https://example.org/x'}, tok)
    st, one = api('/api/v1/notes/' + r['id'], None, tok, 'GET'); doc = docof(r['id']); types = [b['type'] for b in doc['content']]
    ok('markdown becomes headings, lists and links', types[:2] == ['heading', 'bulletList'] and 'https://example.org' in json.dumps(doc) and '**' not in one['text'])
    got = []
    class S(http.server.BaseHTTPRequestHandler):
        def do_POST(self): n = int(self.headers.get('content-length', 0)); got.append((self.path, self.headers.get('x-marginalia-signature'), self.rfile.read(n).decode())); self.send_response(200); self.end_headers(); self.wfile.write(b'ok')
        def log_message(self, *a): pass
    # a normal webhook gets the signed JSON; the Slack form is only for hooks.slack.com, which we cannot reach here, so check the choice in unit tests.
    sv = http.server.HTTPServer(('127.0.0.1', 4199), S); threading.Thread(target=sv.serve_forever, daemon=True).start()
    st, h = api('/api/hooks/create', {'url': 'http://127.0.0.1:4199/hook'}, sess)
    api('/api/v1/notes', {'title': 'Hook me', 'text': 'x'}, tok); time.sleep(1)
    ok('a normal webhook still gets signed JSON', got and got[0][1] and '"event":"note.changed"' in got[0][2]); sv.shutdown()

    # ---- extensions in a real Chrome
    art = http.server.HTTPServer(('127.0.0.1', 4198), H); threading.Thread(target=art.serve_forever, daemon=True).start()
    work = f'/tmp/ext-{pid}'; shutil.rmtree(work, ignore_errors=True)
    for name in ('clipper', 'newtab'):
        shutil.copytree(f'extensions/{name}', f'{work}/{name}'); m = json.load(open(f'{work}/{name}/manifest.json')); m['host_permissions'] = ['http://localhost/*', 'http://127.0.0.1/*']; json.dump(m, open(f'{work}/{name}/manifest.json', 'w'))
    ok('the two copies of the shared code are identical', open('extensions/clipper/lib.js').read() == open('extensions/newtab/lib.js').read())
    for name in ('clipper', 'newtab'):
        m = json.load(open(f'extensions/{name}/manifest.json')); ok(f'{name} manifest is MV3 with no broad host permission requested up front', m['manifest_version'] == 3 and 'host_permissions' not in m)
    async with async_playwright() as p:
        errs = []
        ctx = await p.chromium.launch_persistent_context(f'/tmp/extprofile-{pid}', executable_path=CHROME, headless=False if os.environ.get('HEADED') else True, args=['--no-sandbox', '--headless=new', f'--disable-extensions-except={work}/clipper,{work}/newtab', f'--load-extension={work}/clipper,{work}/newtab'], viewport={'width': 900, 'height': 700})
        await asyncio.sleep(2)
        sws = ctx.service_workers; ok('the clipper background worker runs', len(sws) >= 1)
        cid = sws[0].url.split('/')[2] if sws else None
        page = await ctx.new_page(); await page.goto('http://127.0.0.1:4198/'); await page.wait_for_timeout(300)
        tabid = await ctx.service_workers[0].evaluate("async () => (await chrome.tabs.query({url: 'http://127.0.0.1:4198/*'}))[0].id") if sws else 0
        pop = await ctx.new_page(); pop.on('pageerror', lambda e: errs.append(str(e)))
        await pop.goto(f'chrome-extension://{cid}/popup.html?tabId={tabid}'); await pop.wait_for_timeout(500)
        ok('the popup asks for settings first', await pop.locator('#set').evaluate('e => e.open'))
        await pop.evaluate("([s, t]) => chrome.storage.local.set({server: s, token: t})", ['http://localhost:4180', tok]); await pop.reload(); await pop.wait_for_timeout(400)
        await axe(pop, 'extension popup')
        await pop.locator('#art').click(); await pop.wait_for_timeout(1500)
        ok('the popup reports the article was saved', 'Saved' in await pop.locator('#msg').inner_text())
        st, lst = api('/api/v1/notes?limit=100', None, tok, 'GET'); n = [x for x in lst['notes'] if x['title'] == 'How cells divide']
        ok('the article is a note tagged clip', len(n) == 1 and 'clip' in n[0]['tags'])
        txt = n[0]['text']; dj = json.dumps(docof(n[0]['id']))
        ok('it keeps the text, the link, the headings and the list', 'Mitosis is the process' in txt and 'https://example.org/mitosis' in dj and '"heading"' in dj and 'bulletList' in dj and 'Source:' in txt)
        ok('it leaves out navigation, sidebar, footer and scripts', not any(w in txt for w in ('SIDEBAR-NOISE', 'FOOTER-NOISE', 'SCRIPT-NOISE', 'Home About')))
        await pop.locator('#sel').click(); await pop.wait_for_timeout(800)
        ok('clipping with nothing selected says so', 'Select some text' in await pop.locator('#msg').inner_text())
        await page.bring_to_front(); await page.evaluate("() => { const p = document.querySelector('article p'); const r = document.createRange(); r.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(r); }")
        await pop.bring_to_front(); await pop.locator('#sel').click(); await pop.wait_for_timeout(1500)
        st, lst = api('/api/v1/notes?limit=100', None, tok, 'GET'); sel = [x for x in lst['notes'] if x['title'] == 'How cells divide' and 'chromosomes' not in x['text'].lower()]
        ok('clipping a selection saves just the selection', len(sel) >= 1 and any('Mitosis is the process' in x['text'] and 'Stages' not in x['text'] for x in sel))
        # new tab page
        nt = await ctx.new_page(); nt.on('pageerror', lambda e: errs.append(str(e)))
        ids = [w.url.split('/')[2] for w in ctx.service_workers]; await nt.goto(f'chrome-extension://{cid}/popup.html')
        nid = None
        for e in ctx.background_pages if hasattr(ctx, 'background_pages') else []: pass
        # the new-tab extension has no worker; find its id from the extensions page
        ext = await ctx.new_page(); await ext.goto('chrome://extensions'); await ext.wait_for_timeout(500)
        nid = await ext.evaluate("""() => { const m = document.querySelector('extensions-manager'); const items = m.shadowRoot.querySelector('extensions-item-list').shadowRoot.querySelectorAll('extensions-item'); for (const i of items) if (i.shadowRoot.textContent.includes('Marginalia New Tab')) return i.data.id; return null; }""")
        ok('the new-tab extension is installed', bool(nid))
        if nid:
            await nt.goto(f'chrome-extension://{nid}/newtab.html'); await nt.evaluate("([s, t]) => chrome.storage.local.set({server: s, token: t})", ['http://localhost:4180', tok_inbox]); await nt.reload(); await nt.wait_for_timeout(400)
            await axe(nt, 'new tab page')
            await nt.locator('#title').fill('Quick idea'); await nt.locator('#body').fill('Ask about the exam format'); await nt.keyboard.press('Control+Enter'); await nt.wait_for_timeout(1200)
            ok('Ctrl+Enter saves the quick note', 'Saved' in await nt.locator('#msg').inner_text() and await nt.locator('#body').input_value() == '')
            st, lst = api('/api/v1/notes?limit=100', None, tok, 'GET'); ok('it reached the server as a note', any(x['title'] == 'Quick idea' and 'exam format' in x['text'] for x in lst['notes']))
            await nt.locator('#body').fill('x'); await nt.evaluate("() => chrome.storage.local.set({token: 'mrg_wrong'})"); await nt.locator('button[type=submit]').click(); await nt.wait_for_timeout(1000)
            ok('a wrong token gives a plain message', 'valid token' in await nt.locator('#msg').inner_text())
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await ctx.close()

    # ---- the settings screens in the app itself
    async with async_playwright() as p2:
        b2 = await p2.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = await blank(await b2.new_context(viewport={'width': 1400, 'height': 900})); uerrs = []
        pg.on('pageerror', lambda e: uerrs.append(str(e)))
        ok('signed in to the app', await sign_in(pg, 'login', f'e{pid}@example.com', PW))
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
        # themes
        good = '/tmp/theme-good.json'; bad = '/tmp/theme-bad.json'
        json.dump({'marginaliaTheme': 1, 'name': 'Forest', 'light': {'accent': '#0B6B3A', 'accent-soft': '#E3F5EA'}}, open(good, 'w')); json.dump({'marginaliaTheme': 1, 'light': {'accent': '#FFEE99'}}, open(bad, 'w'))
        await pg.get_by_label('Theme file').set_input_files(bad); await pg.wait_for_timeout(500)
        ok('a theme with unreadable text is refused with the reason', 'too hard to read' in await pg.locator('.field-error').first.inner_text())
        await pg.get_by_label('Theme file').set_input_files(good); await pg.wait_for_timeout(600)
        ok('a readable theme is applied', await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toUpperCase()") == '#0B6B3A' and 'Using “Forest”' in await pg.locator('body').inner_text())
        await axe(pg, 'settings with a custom theme')
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok('the theme is still there after a reload', await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toUpperCase()") == '#0B6B3A')
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Remove the theme').click(); await pg.wait_for_timeout(400)
        ok('removing it brings back the original colours', await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().toUpperCase()") == '#5B35E8')
        # connections
        await pg.locator('.set-row', has_text='Connections').get_by_role('button', name='Open').click(); await pg.wait_for_timeout(600)
        d = pg.get_by_role('dialog')
        old = await d.locator('#mail-addr').input_value(); ok('the existing address is shown', old.endswith('@mail.test'))
        await d.get_by_role('button', name='Make a new address').click(); await pg.wait_for_timeout(700)
        addr = await d.locator('#mail-addr').input_value(); ok('making a new address replaces it', addr.endswith('@mail.test') and addr != old)
        await d.get_by_label('Only accept mail from').fill('sam@example.com'); await d.get_by_role('button', name='Save the list').click(); await pg.wait_for_timeout(500)
        ok('the allow list is saved', 'sam@example.com' in await d.get_by_label('Only accept mail from').input_value())
        r = mail(addr, 'From the dialog', 'Visible now'); ok('mail to the shown address is accepted', any(x.startswith('250 Saved') for x in r))
        await d.get_by_label('Only accept mail from').fill('oops'); await d.get_by_role('button', name='Save the list').click(); await pg.wait_for_timeout(500)
        ok('a bad entry shows a message', await d.get_by_role('alert').count() >= 1)
        ok('the extension and Shortcuts guidance is present', 'Load unpacked' in await d.inner_text() and 'Get Contents of URL' in await d.inner_text())
        await axe(pg, 'connections dialog')
        ok('no page errors in the app', not uerrs)
        await b2.close()
    art.shutdown(); stop_server()
    bad = [n for n, c in res if not c]; print(f'\n{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
