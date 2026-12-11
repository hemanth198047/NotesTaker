"""Stage 4.5: locked notes, authenticator-app codes and passkeys (on http://localhost so WebAuthn works). Base: two browser profiles, one sync server. Needs the server on 4180 serving dist/:
   npm run build && SYNC_DB=/tmp/e2e.sqlite PORT=4180 node server/index.mjs     (the runner below restarts it for the crash test)"""
import asyncio, json, os, subprocess, sys, time, signal, hmac, hashlib, struct, base64
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4180/'
DB = f'/tmp/e2e-sync-{os.getpid()}.sqlite'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

srv = None
def start_server():
    global srv
    env = dict(os.environ, SYNC_DB=DB, PORT='4180')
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



import sqlite3
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(350)
async def share_link(pg):
    await menu(pg, 'Share a link'); d = pg.get_by_role('dialog')
    return d
async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ca = await b.new_context(viewport={'width': 1280, 'height': 860}); cb = await b.new_context(viewport={'width': 1280, 'height': 860}); cc = await b.new_context(viewport={'width': 1280, 'height': 860})
        errs = []
        A = await blank(ca); A.on('pageerror', lambda e: errs.append(str(e)))
        PW = 'correct horse battery'; ea = f'a{os.getpid()}@example.com'
        ok('owner account created', await sign_in(A, 'register', ea, PW))

        # ---------- share link, no password
        await new_note(A, 'Photosynthesis', 'SHARE-BODY-MARKER light reactions')
        await menu(A, 'Share a link')
        await A.get_by_role('button', name='Create link').click()
        await A.locator('#share-link').wait_for(timeout=15000)
        link = await A.locator('#share-link').input_value()
        ok('the link has an id and a key after the #', '/share.html#' in link and len(link.split('#')[1].split('.')) == 2)
        ok('the link does not contain the note text', 'SHARE-BODY' not in link and 'Photosynthesis' not in link)
        await close_dialogs(A)
        V = await cc.new_page(); verrs = []; V.on('pageerror', lambda e: verrs.append(str(e)))
        resp = await V.goto(link); await V.wait_for_timeout(1500)
        ok('a visitor sees the title', await V.locator('h1.note-title').inner_text() == 'Photosynthesis')
        ok('a visitor sees the text', 'SHARE-BODY-MARKER light reactions' in await V.locator('.note').inner_text())
        hdr = resp.headers
        ok('the viewer page is not indexable and cannot be framed', 'noindex' in hdr.get('x-robots-tag', '') and "frame-ancestors 'none'" in hdr.get('content-security-policy', ''))
        dbs = await V.evaluate("indexedDB.databases ? indexedDB.databases().then(d => d.map(x => x.name)) : []")
        regs = await V.evaluate("navigator.serviceWorker.getRegistrations().then(r => r.length)")
        ok('the viewer stores nothing and starts no service worker', dbs == [] and regs == 0)
        ok('the viewer has no editor or app chrome', await V.locator('.prose, .sidebar, [contenteditable=true]').count() == 0)
        con = sqlite3.connect(DB); cts = [bytes(r[0]) for r in con.execute('SELECT ct FROM shares')]; con.close()
        ok('the sealed copy on the server holds none of the note text', len(cts) >= 1 and all(b'SHARE-BODY-MARKER' not in c and b'Photosynthesis' not in c for c in cts))
        bad = link[:-3] + ('AAA' if not link.endswith('AAA') else 'BBB')
        await V.goto(bad); await V.wait_for_timeout(1200); await V.reload(); await V.wait_for_timeout(1200)
        ok('a link with a damaged key shows an error and no text', 'cannot be opened' in (await V.locator('body').inner_text()) and 'SHARE-BODY' not in await V.locator('body').inner_text())
        await V.goto(link.split('#')[0] + '#' + link.split('#')[1].split('.')[0]); await V.wait_for_timeout(1000); await V.reload(); await V.wait_for_timeout(1000)
        ok('a link without its key shows an error', 'incomplete' in (await V.locator('body').inner_text()))

        # update
        await type_end(A, ' UPDATED-LATER')
        await menu(A, 'Share a link'); await A.get_by_role('button', name='Update with latest text').click(); await A.wait_for_timeout(1200); await close_dialogs(A)
        await V.goto(link); await V.wait_for_timeout(300); await V.reload(); await V.wait_for_timeout(1200)
        ok('Update sends the latest text to the same link', 'UPDATED-LATER' in await V.locator('.note').inner_text())

        # hostile text stays text
        await new_note(A, 'Hostile', '<img src=x onerror=alert(1)> and <script>alert(2)</script>')
        await menu(A, 'Share a link'); await A.get_by_role('button', name='Create link').click(); await A.locator('#share-link').wait_for(timeout=15000)
        hostile = await A.locator('#share-link').input_value(); await close_dialogs(A)
        dialogs = []; V.on('dialog', lambda d: (dialogs.append(d.message), asyncio.ensure_future(d.dismiss())))
        await V.goto(hostile); await V.wait_for_timeout(300); await V.reload(); await V.wait_for_timeout(1200)
        ok('markup in a shared note is shown as text and never runs', await V.locator('.note img, .note script').count() == 0 and '<img src=x' in await V.locator('.note').inner_text() and not dialogs)

        # ---------- password link
        await new_note(A, 'Secret notes', 'PASSWORD-BODY-MARKER')
        await menu(A, 'Share a link'); await A.get_by_label('Ask for a password').check()
        await A.get_by_label('Password (at least 8 characters)').fill('short'); await A.wait_for_timeout(100)
        ok('a short password cannot be used', await A.get_by_role('button', name='Create link').is_disabled())
        await A.get_by_label('Password (at least 8 characters)').fill('open sesame 42'); await A.get_by_role('button', name='Create link').click()
        await A.locator('#share-link').wait_for(timeout=20000)
        plink = await A.locator('#share-link').input_value(); await close_dialogs(A)
        ok('a password link has no key in it', '.' not in plink.split('#')[1])
        await V.goto(plink); await V.wait_for_timeout(300); await V.reload(); await V.wait_for_timeout(1200)
        ok('the visitor is asked for the password and sees no text', await V.get_by_role('heading', name='This note has a password').count() == 1 and 'PASSWORD-BODY' not in await V.locator('body').inner_text())
        await V.get_by_label('Password').fill('wrong password!'); await V.get_by_role('button', name='Open note').click(); await V.wait_for_timeout(5000)
        ok('a wrong password is refused', 'did not work' in await V.locator('body').inner_text() and 'PASSWORD-BODY' not in await V.locator('body').inner_text())
        await V.get_by_label('Password').fill('open sesame 42'); await V.get_by_role('button', name='Open note').click()
        ok('the right password opens the note', await until(V, "() => document.querySelector('.note')?.textContent.includes('PASSWORD-BODY-MARKER')", 20000))
        con = sqlite3.connect(DB); cts = [bytes(r[0]) for r in con.execute('SELECT ct FROM shares')]; vs = [r[0] for r in con.execute('SELECT verifier FROM shares WHERE verifier IS NOT NULL')]; con.close()
        ok('the password link copy holds none of the text, and the server keeps only a hash of the verifier', all(b'PASSWORD-BODY-MARKER' not in c for c in cts) and all(len(v) == 64 for v in vs))

        # stop sharing
        await open_note(A, 'Photosynthesis'); await menu(A, 'Share a link')
        await A.get_by_role('button', name='Stop sharing').click(); await A.wait_for_timeout(1000)
        ok('after Stop sharing the dialog offers to create a link again', await A.get_by_role('button', name='Create link').count() == 1)
        await close_dialogs(A)
        await V.goto(link); await V.wait_for_timeout(300); await V.reload(); await V.wait_for_timeout(1200)
        ok('a turned-off link shows no text', 'not available' in await V.locator('body').inner_text() and 'SHARE-BODY' not in await V.locator('body').inner_text())

        # ---------- shared notebook
        await A.goto(URL + '#/all'); await A.wait_for_timeout(600)
        await A.get_by_role('button', name='New notebook').click(); await A.wait_for_timeout(300)
        await A.locator('.dialog input').first.fill('Biology'); await A.get_by_role('button', name='Create').click(); await A.wait_for_timeout(500)
        await A.locator('.nav-link', has_text='Biology').click(); await A.wait_for_timeout(400)
        await new_note(A, 'Cells', 'SPACE-NOTE-ONE membrane')
        await A.get_by_role('button', name='Options for Biology').click(); await A.get_by_role('menuitem', name='Share with people…').click(); await A.wait_for_timeout(400)
        await A.get_by_role('button', name='Share this notebook').click()
        ok('the owner can share a notebook', await until(A, "() => !!document.querySelector('#inv-role')", 20000))
        await A.locator('#inv-role').select_option('edit'); await A.get_by_role('button', name='Create invite link').click()
        await A.locator('#inv-link').wait_for(timeout=10000); edit_link = await A.locator('#inv-link').input_value()
        ok('the invite is a link with a one-time token', '/#/join/' in edit_link)
        await A.locator('#inv-role').select_option('view'); await A.get_by_role('button', name='Create invite link').click(); await A.wait_for_timeout(800)
        view_link = await A.locator('#inv-link').input_value()
        await close_dialogs(A)

        B = await blank(cb); B.on('pageerror', lambda e: errs.append(str(e)))
        await sign_in(B, 'register', f'b{os.getpid()}@example.com', PW)
        await B.goto(edit_link); await B.wait_for_timeout(300)
        await B.reload(); await B.wait_for_timeout(1800)
        ok('the invitation link opens a Join dialog', await B.get_by_role('heading', name='Join a shared notebook').count() == 1)
        await B.get_by_role('button', name='Join', exact=True).click()
        ok('the invited editor receives the notebook and its note', await until(B, "() => [...document.querySelectorAll('.nav-link')].some(e => e.textContent.includes('Biology'))", 25000))
        await B.locator('.nav-link', has_text='Biology').click(); await B.wait_for_timeout(600)
        await open_note(B, 'Cells')
        ok('the editor sees the owner text', 'SPACE-NOTE-ONE' in await B.locator('.prose').inner_text())
        await type_end(B, ' FROM-THE-EDITOR'); await sync(B); await sync(A)
        await A.goto(URL + '#/all'); await A.wait_for_timeout(500); await A.locator('.nav-link', has_text='Biology').click(); await A.wait_for_timeout(500); await open_note(A, 'Cells')
        ok('the owner receives the editor change', 'FROM-THE-EDITOR' in await A.locator('.prose').inner_text())

        C = await blank(await b.new_context(viewport={'width': 1280, 'height': 860})); C.on('pageerror', lambda e: errs.append(str(e)))
        await sign_in(C, 'register', f'c{os.getpid()}@example.com', PW)
        await C.goto(view_link); await C.wait_for_timeout(300); await C.reload(); await C.wait_for_timeout(1800)
        await C.get_by_role('button', name='Join', exact=True).click()
        await until(C, "() => [...document.querySelectorAll('.nav-link')].some(e => e.textContent.includes('Biology'))", 25000)
        await C.locator('.nav-link', has_text='Biology').click(); await C.wait_for_timeout(600); await open_note(C, 'Cells')
        ok('a reader sees the text', 'FROM-THE-EDITOR' in await C.locator('.prose').inner_text())
        ok('a reader is told the note is read-only', await C.get_by_text('You can read this note but not change it').count() == 1)
        ok('a reader cannot type in it', await C.locator('.prose').get_attribute('contenteditable') == 'false')
        # the role is remembered: offline, straight after a reload, a shared note is still read-only
        await C.context.set_offline(True); await C.reload(); await C.wait_for_timeout(300)
        await C.goto(URL + '#/all'); await C.wait_for_timeout(500); await open_note(C, 'Cells'); await C.wait_for_timeout(300)
        ok('a reader opening the app offline still cannot type', await C.locator('.prose').get_attribute('contenteditable') == 'false')
        await C.context.set_offline(False); await C.reload(); await C.wait_for_timeout(800)
        await open_note(C, 'Cells')
        # force a write past the interface: the server must still refuse
        await C.evaluate("""() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const db = r.result; const tx = db.transaction(['notes', 'sync'], 'readwrite'); const st = tx.objectStore('notes'); const g = st.getAll(); g.onsuccess = () => { const n = g.result.find(x => x.title === 'Cells'); n.title = 'DEFACED'; n.rev += 1; n.updatedAt += 99999; st.put(n); tx.objectStore('sync').put({ key: 'dirty/notes/' + n.id, value: { n: 999 } }); }; tx.oncomplete = () => { db.close(); res(true); }; }; })""")
        await sync(C)
        await sync(A); await A.goto(URL + '#/all'); await A.wait_for_timeout(500)
        ok('a write forced past the interface by a reader never reaches the owner', await A.locator('.row', has_text='DEFACED').count() == 0 and await A.locator('.row', has_text='Cells').count() >= 1)
        con = sqlite3.connect(DB); n = con.execute("SELECT COUNT(*) FROM records WHERE data LIKE '%DEFACED%'").fetchone()[0]; con.close()
        ok('and the server never stored it', n == 0)

        # owner removes the editor
        await A.get_by_role('button', name='Options for Biology').click(); await A.get_by_role('menuitem', name='Sharing…').click(); await A.wait_for_timeout(800)
        ok('the owner sees who has access', await A.locator('.plain-list li').count() >= 3)
        await A.get_by_role('button', name='Remove').first.click(); await A.wait_for_timeout(1200)
        ok('removing a person updates the list', await A.locator('.plain-list li').count() == 2)
        await close_dialogs(A)
        await sync(B); await B.wait_for_timeout(1000)
        await B.goto(URL + '#/all'); await B.wait_for_timeout(600)
        ok('a removed editor keeps their own copy', await B.locator('.row', has_text='Cells').count() == 1)
        await B.locator('.nav-link', has_text='Biology').click(); await B.wait_for_timeout(400); await open_note(B, 'Cells')
        ok('and can edit it again, as a private note', await B.locator('.prose').get_attribute('contenteditable') == 'true')

        ok('no page errors', not errs and not verrs)
        if errs or verrs: print((errs + verrs)[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
