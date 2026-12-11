"""Stage 4.3b (canvases, attachments, account deletion). Stage 4.3a base: two browser profiles, one sync server. Needs the server on 4180 serving dist/:
   npm run build && SYNC_DB=/tmp/e2e.sqlite PORT=4180 node server/index.mjs     (the runner below restarts it for the crash test)"""
import asyncio, json, os, subprocess, sys, time, signal
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://127.0.0.1:4180/'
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
def stop_server():
    global srv
    if srv: srv.kill(); srv.wait(); srv = None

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

async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ca = await b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True); cb = await b.new_context(viewport={'width': 1280, 'height': 860})
        errs = []
        A = await blank(ca); B = await blank(cb)
        for pg in (A, B):
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        email = f'e2eb{int(time.time())}@example.com'; pw = 'correct horse battery'
        os.makedirs('/tmp/e2e43b', exist_ok=True); open('/tmp/e2e43b/notes.txt', 'w').write('plain text attachment')

        await new_note(A, 'Photosynthesis', 'Light makes sugar'); await new_note(A, 'Respiration', 'Sugar makes ATP')
        ok('A signs up', await sign_in(A, 'register', email, pw)); ok('B signs in', await sign_in(B, 'login', email, pw))
        await sync(B)

        # --- canvas made on A
        await A.goto(URL + '#/canvas'); await A.wait_for_timeout(600)
        await A.get_by_role('button', name='Create a canvas').click(); await A.wait_for_timeout(600)
        await A.get_by_label('Canvas name').fill('Energy map'); await A.get_by_label('Canvas name').blur(); await A.wait_for_timeout(300)
        for t in ['Photosynthesis', 'Respiration']:
            await A.locator('.cv-add summary').click(); await A.wait_for_timeout(150)
            await A.locator('.cv-add-box').get_by_role('button', name=t, exact=True).click(); await A.wait_for_timeout(300)
            await A.locator('.cv-add summary').click()
        ok('A has a canvas with two cards', await A.locator('.cv-card').count() == 2)
        await A.wait_for_timeout(900); ok('A syncs', await sync(A)); ok('B syncs', await sync(B))
        await B.goto(URL + '#/canvas'); await B.wait_for_timeout(700)
        ok('the canvas appears on B in its list', await B.locator('.pick-item', has_text='Energy map').count() == 1)
        await B.locator('.pick-item', has_text='Energy map').click(); await B.wait_for_timeout(600)
        ok('B opens it with both cards', await B.locator('.cv-card').count() == 2)

        # --- B adds a text card; it reaches A live while A has the canvas open
        await B.get_by_role('button', name='Add text card').click(); await B.wait_for_timeout(700)
        ok('B now has three cards', await B.locator('.cv-card').count() == 3)
        await sync(B); await sync(A)
        ok('the third card arrives on A without a reload', await until(A, "() => document.querySelectorAll('.cv-card').length === 3"))

        # --- attachment on A
        await A.goto(URL + '#/'); await A.wait_for_timeout(500); await open_note(A, 'Photosynthesis')
        await A.locator('.prose p').first.click(); await A.keyboard.press('Control+End')
        await A.locator('input[aria-label="Choose files to attach"]').set_input_files('/tmp/e2e43b/notes.txt'); await A.wait_for_timeout(1500)
        ok('A shows the attachment chip', await A.locator('.prose .attach-node').count() == 1)
        await A.wait_for_timeout(900); await sync(A); await sync(B)
        await open_note(B, 'Photosynthesis'); await B.wait_for_timeout(700)
        ok('the chip appears on B', await until(B, "() => document.querySelectorAll('.prose .attach-node').length === 1"))
        async with B.expect_download() as dd:
            await B.locator('.prose .attach-node').first.focus(); await B.keyboard.press('Enter')
        dl = await dd.value
        ok('B downloads the same bytes', dl.suggested_filename == 'notes.txt' and open(await dl.path()).read() == 'plain text attachment')

        D2 = "() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const db = r.result; const t = db.transaction(['settings','files']); const s = t.objectStore('settings').getAll(); const f = t.objectStore('files').getAll(); t.oncomplete = () => { db.close(); res({ canvas: s.result.filter(x => x.key.startsWith('canvas:') || x.key === 'canvasIds'), files: f.result.map(({ blob, ...m }) => m) }); }; }; })"
        await sync(A); await sync(B)
        da, db_ = await A.evaluate(D2), await B.evaluate(D2)
        key = lambda d: json.dumps(d, sort_keys=True)
        ok('A and B hold identical canvas records and file metadata', key(da) == key(db_) and len(da['canvas']) >= 2 and len(da['files']) == 1)

        # --- delete account from A
        await open_sync(A)
        await A.get_by_role('button', name='Delete account…').click(); await A.wait_for_timeout(300)
        await A.get_by_label('Type your password to confirm').fill('wrong password!!'); await A.get_by_role('button', name='Delete everything on the server').click(); await A.wait_for_timeout(800)
        ok('a wrong password is refused with a message', 'Wrong password' in await A.get_by_role('dialog').inner_text())
        ok('still signed in after that', 'Signed in as' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('Type your password to confirm').fill(pw); await A.get_by_role('button', name='Delete everything on the server').click(); await A.wait_for_timeout(1000)
        ok('the dialog returns to sign-in', await A.get_by_role('radio', name='Create an account').count() == 1)
        await close_dialogs(A)
        ok('notes stay on A', await A.locator('.row', has_text='Respiration').count() == 1)
        import urllib.request, urllib.error
        try:
            req = urllib.request.Request(URL + 'api/login', data=json.dumps({'email': email, 'password': pw}).encode(), method='POST'); urllib.request.urlopen(req); gone = False
        except urllib.error.HTTPError as e: gone = e.code in (400, 401, 403)
        ok('the server no longer accepts that login', gone)
        await open_sync(B); await B.get_by_role('button', name='Sync now').click(); await B.wait_for_timeout(1500)
        ok('B was signed out by the server and shows the sign-in form', await until(B, "() => !!document.querySelector('[role=radiogroup][aria-label=Account]')", 8000))
        ok('and keeps its notes', await open_note_exists(B))

        real = [e for e in errs if 'accounts.google' not in e and 'gvt1' not in e and 'ERR_' not in e and 'Failed to load resource' not in e and 'net::' not in e]
        ok('no console errors', not real)
        if real: print(real[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]
    print(f'\n{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
async def open_note_exists(pg): await close_dialogs(pg); return await pg.locator('.row', has_text='Respiration').count() == 1
try: asyncio.run(main())
finally: stop_server()
