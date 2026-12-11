"""Stage 4.4: end-to-end encryption between three browser profiles. Base: two browser profiles, one sync server. Needs the server on 4180 serving dist/:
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
        mk = lambda: b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True)
        ca, cb, cc = await mk(), await mk(), await mk()
        errs = []
        A = await blank(ca); B = await blank(cb); C = await blank(cc)
        for pg in (A, B, C):
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        email = f'e2e4{int(time.time())}@example.com'; pw = 'correct horse battery'; PP = 'violet lantern harbor 42'
        os.makedirs('/tmp/e2e44', exist_ok=True); open('/tmp/e2e44/att.txt', 'w').write('ATTACH-MARKER-EPSILON')

        await new_note(A, 'TITLE-MARKER-ALPHA', 'BODY-MARKER-BETA')
        await A.locator('.prose p').first.click(); await A.keyboard.press('Control+End')
        await A.locator('input[aria-label="Choose files to attach"]').set_input_files('/tmp/e2e44/att.txt'); await A.wait_for_timeout(1400)
        ok('A signs up and syncs', await sign_in(A, 'register', email, pw)); ok('B signs in', await sign_in(B, 'login', email, pw))
        await sync(A); await sync(B)
        ok('B has the readable note before encryption', 'TITLE-MARKER-ALPHA' in ' '.join(await titles(B)))

        # --- A turns encryption on
        await open_sync(A)
        ok('the dialog offers to turn encryption on and says the server can read notes now', 'the server can read your notes' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('Encryption passphrase').fill(PP); await A.get_by_label('Type it again').fill('something else 123')
        await A.get_by_role('button', name='Turn on encryption').click(); await A.wait_for_timeout(300)
        ok('mismatched passphrases are refused', 'do not match' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('Type it again').fill(PP); await A.get_by_role('button', name='Turn on encryption').click()
        ok('the recovery key is shown once', await until(A, "() => !!document.querySelector('#recovery-key')", 40000))
        rk = (await A.locator('#recovery-key').inner_text()).strip()
        ok('it looks like a recovery key (13 groups)', len(rk.split('-')) == 13)
        ok('Done stays disabled until the person confirms saving it', await A.get_by_role('button', name='Done').is_disabled())
        await A.get_by_label('I have saved my recovery key somewhere safe').check(); await A.get_by_role('button', name='Done').click(); await A.wait_for_timeout(300)
        ok('the dialog now says encryption is on', 'encrypted on this device' in await A.get_by_role('dialog').inner_text())
        await close_dialogs(A)

        # --- the server holds no readable text
        await A.wait_for_timeout(500)
        raw = b''.join(open(f, 'rb').read() for f in (DB, DB + '-wal') if os.path.exists(f))
        ok('the server database and its log hold none of the marker words', all(m.encode() not in raw for m in ['TITLE-MARKER-ALPHA', 'BODY-MARKER-BETA', 'ATTACH-MARKER-EPSILON']))

        # --- B is locked, then unlocks
        await open_sync(B); await B.get_by_role('button', name='Sync now').click()
        ok('B is told the account is encrypted and shows the unlock form', await until(B, "() => !!document.querySelector('form[aria-label=\\'Unlock encryption\\']')", 10000))
        await B.get_by_label('Passphrase').fill('not the passphrase'); await B.get_by_role('button', name='Unlock', exact=True).click(); await B.wait_for_timeout(1500)
        ok('a wrong passphrase is refused', 'not right' in await B.get_by_role('dialog').inner_text())
        await B.get_by_label('Passphrase').fill(PP); await B.get_by_role('button', name='Unlock', exact=True).click()
        ok('the right passphrase unlocks', await until(B, "() => /encrypted on this device/.test(document.querySelector('[role=dialog]')?.textContent || '')", 40000))
        await close_dialogs(B); await sync(B); await sync(A)
        ok('B still has the note', 'TITLE-MARKER-ALPHA' in ' '.join(await titles(B)))

        # --- an edit on B reaches A through ciphertext
        await open_note(B, 'TITLE-MARKER-ALPHA'); await B.locator('.title-input').fill('Edited on B'); await B.wait_for_timeout(1000)
        await sync(B); await sync(A)
        ok('the edit made on B arrives on A', 'Edited on B' in ' '.join(await titles(A)))
        ok('A and B hold identical notes', await dump(A) == await dump(B))

        # --- C joins with the recovery key
        await sign_in(C, 'login', email, pw) # ends locked, so its own success flag is not asserted
        await open_sync(C)
        ok('C is locked', await until(C, "() => !!document.querySelector('form[aria-label=\\'Unlock encryption\\']')", 10000))
        await C.get_by_role('button', name='Use my recovery key instead').click(); await C.get_by_label('Recovery key').fill(rk.lower()); await C.get_by_role('button', name='Unlock', exact=True).click()
        ok('the recovery key unlocks C', await until(C, "() => /encrypted on this device/.test(document.querySelector('[role=dialog]')?.textContent || '')", 40000))
        await close_dialogs(C); await sync(C)
        ok('C has the edited note and the attachment chip', 'Edited on B' in ' '.join(await titles(C)))
        await open_note(C, 'Edited on B'); await C.wait_for_timeout(800)
        async with C.expect_download() as dd: await C.locator('.prose .attach-node').first.focus(); await C.keyboard.press('Enter')
        dl = await dd.value
        ok('C downloads the attachment with identical bytes', open(await dl.path()).read() == 'ATTACH-MARKER-EPSILON')
        raw = b''.join(open(f, 'rb').read() for f in (DB, DB + '-wal') if os.path.exists(f))
        ok('still nothing readable on the server after more syncing', all(m.encode() not in raw for m in ['Edited on B', 'TITLE-MARKER-ALPHA', 'ATTACH-MARKER-EPSILON']))

        real = [e for e in errs if 'accounts.google' not in e and 'gvt1' not in e and 'ERR_' not in e and 'Failed to load resource' not in e and 'net::' not in e and 'status of 409' not in e]
        ok('no console errors', not real)
        if real: print(real[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]
    print(f'\n{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
try: asyncio.run(main())
finally: stop_server()
