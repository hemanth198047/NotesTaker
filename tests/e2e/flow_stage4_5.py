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


def totp(secret_b32, at=None):
    key = base64.b32decode(secret_b32.upper() + '=' * (-len(secret_b32) % 8)); c = int((at or time.time()) // 30)
    h = hmac.new(key, struct.pack('>Q', c), hashlib.sha1).digest(); o = h[-1] & 15
    return str((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 10**6).zfill(6)
RAW = """() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const db = r.result; const out = []; const names = ['notes', 'versions', 'cards', 'files', 'settings'].filter(n => db.objectStoreNames.contains(n)); let n = 0;
  for (const s of names) { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => { out.push(JSON.stringify(q.result.map(x => { const { blob, ...rest } = x; return rest; }))); if (++n === names.length) { db.close(); res(out.join('')); } }; } }; })"""
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(350)
async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ca = await b.new_context(viewport={'width': 1280, 'height': 860}); cb = await b.new_context(viewport={'width': 1280, 'height': 860})
        errs = []
        A = await blank(ca); B = await blank(cb)
        for pg in (A, B):
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        PASS = 'moonlit garden 77'

        # ---------- locked notes
        await new_note(A, 'My diary', 'DIARY-BODY-MARKER first line')
        await menu(A, 'Lock this note')
        await A.get_by_label('Choose a passcode').fill(PASS); await A.get_by_label('Type it again').fill('different one'); await A.get_by_role('button', name='Lock note').click(); await A.wait_for_timeout(500)
        ok('mismatched passcodes are refused', 'do not match' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('Type it again').fill(PASS); await A.get_by_role('button', name='Lock note').click()
        ok('the lock is applied and the note stays open for editing', await until(A, "() => !!document.querySelector('.prose') && document.querySelector('.prose').textContent.includes('DIARY-BODY-MARKER')", 20000))
        await A.locator('.prose').click(); await A.keyboard.press('Control+End'); await A.keyboard.type(' EDITED-WHILE-OPEN'); await A.wait_for_timeout(1500)
        raw = await A.evaluate(RAW)
        ok('nothing readable is in the local database after locking and editing', 'DIARY-BODY-MARKER' not in raw and 'EDITED-WHILE-OPEN' not in raw and 'My diary' not in raw)
        await menu(A, 'Lock now')
        ok('Lock now shows the passcode prompt and no text', await A.get_by_role('heading', name='This note is locked').count() == 1 and 'DIARY-BODY-MARKER' not in await A.locator('body').inner_text())
        ok('the list shows only a generic title', await A.locator('.row', has_text='Locked note').count() == 1 and await A.locator('.row', has_text='My diary').count() == 0)
        await A.goto(URL + '#/search/DIARY-BODY-MARKER'); await A.wait_for_timeout(700)
        ok('search for its text finds nothing', await A.locator('.row', has_text='Locked note').count() == 0)
        await A.goto(URL + '#/'); await A.wait_for_timeout(500); await A.locator('.row', has_text='Locked note').first.click(); await A.wait_for_timeout(500)
        await A.get_by_label('Passcode').fill('wrong passcode!'); await A.get_by_role('button', name='Unlock', exact=True).click(); await A.wait_for_timeout(1500)
        ok('a wrong passcode is refused', 'not right' in await A.locator('.locked-card').inner_text())
        await A.get_by_label('Passcode').fill(PASS); await A.get_by_role('button', name='Unlock', exact=True).click()
        ok('the right passcode shows the edited text', await until(A, "() => !!document.querySelector('.prose') && document.querySelector('.prose').textContent.includes('EDITED-WHILE-OPEN')", 20000))
        ok('and the title', await A.locator('.title-input').input_value() == 'My diary')
        await A.reload(); await A.wait_for_timeout(1200)
        ok('after a reload the note is locked again', await A.get_by_role('heading', name='This note is locked').count() == 1 or await A.locator('.row', has_text='Locked note').count() == 1)

        # second note must use the same passcode
        await new_note(A, 'Second secret', 'SECOND-MARKER'); await menu(A, 'Lock this note')
        await A.get_by_label('Your passcode').fill('some other passcode'); await A.get_by_role('button', name='Lock note').click(); await A.wait_for_timeout(1500)
        ok('a second note refuses a different passcode', 'not the passcode you used' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('Your passcode').fill(PASS); await A.get_by_role('button', name='Lock note').click(); await A.wait_for_timeout(1500)
        ok('and accepts the same one', await A.get_by_role('dialog').count() == 0)

        # ---------- locked note syncs sealed
        email = f'e2e5{int(time.time())}@example.com'; pw = 'correct horse battery'
        ok('A signs up', await sign_in(A, 'register', email, pw)); ok('B signs in', await sign_in(B, 'login', email, pw))
        await sync(A); await sync(B)
        ok('B has the locked notes, sealed', await B.locator('.row', has_text='Locked note').count() == 2)
        rawB = await B.evaluate(RAW); ok('B holds no readable diary text', 'DIARY-BODY-MARKER' not in rawB and 'SECOND-MARKER' not in rawB)
        await B.locator('.row', has_text='Locked note').first.click(); await B.wait_for_timeout(500)
        await B.get_by_label('Passcode').fill(PASS); await B.get_by_role('button', name='Unlock', exact=True).click()
        ok('B opens a locked note with the same passcode', await until(B, "() => !!document.querySelector('.prose')", 20000))

        # ---------- authenticator app
        await open_sync(A)
        await A.get_by_role('button', name='Add an authenticator app').click(); await A.wait_for_timeout(600)
        secret = (await A.locator('#totp-secret').inner_text()).strip()
        await A.get_by_label('6-digit code').fill('000000'); await A.get_by_role('button', name='Turn on two-step').click(); await A.wait_for_timeout(600)
        ok('a wrong setup code is refused', 'not right' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('6-digit code').fill(totp(secret)); await A.get_by_role('button', name='Turn on two-step').click()
        ok('recovery codes are shown once', await until(A, "() => document.querySelectorAll('#recovery-codes li').length === 10"))
        codes = [t.strip() for t in await A.locator('#recovery-codes li').all_inner_texts()]
        ok('Done stays disabled until saved', await A.get_by_role('button', name='Done with recovery codes').is_disabled())
        await A.get_by_label('I have saved my recovery codes').check(); await A.get_by_role('button', name='Done with recovery codes').click(); await A.wait_for_timeout(300)
        ok('status says two-step is on', 'Signing in needs your password and a second step' in await A.get_by_role('dialog').inner_text())
        await A.get_by_role('button', name='Sign out', exact=True).click(); await A.wait_for_timeout(800); await close_dialogs(A)
        # sign in again: needs the second step
        await open_sync(A); await A.get_by_role('radio', name='I have an account').click(); await A.get_by_label('Email').fill(email); await A.get_by_label('Password').fill(pw); await A.get_by_role('button', name='Sign in and sync').click(); await A.wait_for_timeout(1000)
        ok('a correct password alone does not sign in', await A.get_by_label('6-digit code').count() == 1 and 'Signed in as' not in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('6-digit code').fill('123456'); await A.get_by_role('button', name='Continue').click(); await A.wait_for_timeout(700)
        ok('a wrong code is refused', 'not right' in await A.get_by_role('dialog').inner_text())
        await A.get_by_label('6-digit code').fill(totp(secret, time.time() + 30)); await A.get_by_role('button', name='Continue').click()
        ok('the right code signs in', await until(A, "() => /Signed in as/.test(document.querySelector('[role=dialog]')?.textContent || '')", 15000))
        await A.get_by_role('button', name='Sign out', exact=True).click(); await A.wait_for_timeout(800); await close_dialogs(A)
        await open_sync(A); await A.get_by_role('radio', name='I have an account').click(); await A.get_by_label('Email').fill(email); await A.get_by_label('Password').fill(pw); await A.get_by_role('button', name='Sign in and sync').click(); await A.wait_for_timeout(1000)
        await A.get_by_role('button', name='Use a recovery code').click(); await A.get_by_label('Recovery code').fill(codes[0]); await A.get_by_role('button', name='Continue').click()
        ok('a recovery code signs in', await until(A, "() => /Signed in as/.test(document.querySelector('[role=dialog]')?.textContent || '')", 15000))

        # ---------- passkey (a virtual authenticator, so no hardware is needed)
        cdp = await ca.new_cdp_session(A); await cdp.send('WebAuthn.enable')
        await cdp.send('WebAuthn.addVirtualAuthenticator', {'options': {'protocol': 'ctap2', 'transport': 'internal', 'hasResidentKey': True, 'hasUserVerification': True, 'isUserVerified': True, 'automaticPresenceSimulation': True}})
        await A.get_by_label('Name this passkey').fill('Test laptop'); await A.get_by_role('button', name='Add a passkey').click()
        ok('the passkey is added and listed', await until(A, "() => !!document.querySelector('ul[aria-label=Passkeys]') && document.querySelector('ul[aria-label=Passkeys]').textContent.includes('Test laptop')", 15000))
        await A.get_by_role('button', name='Sign out', exact=True).click(); await A.wait_for_timeout(800); await close_dialogs(A)
        await open_sync(A); await A.get_by_role('radio', name='I have an account').click(); await A.get_by_label('Email').fill(email); await A.get_by_label('Password').fill(pw); await A.get_by_role('button', name='Sign in and sync').click(); await A.wait_for_timeout(1000)
        await A.get_by_role('button', name='Use a passkey').click()
        ok('a passkey signs in', await until(A, "() => /Signed in as/.test(document.querySelector('[role=dialog]')?.textContent || '')", 15000))

        real = [e for e in errs if 'accounts.google' not in e and 'gvt1' not in e and 'ERR_' not in e and 'Failed to load resource' not in e and 'net::' not in e and 'status of 401' not in e and 'status of 400' not in e]
        ok('no console errors', not real)
        if real: print(real[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]
    print(f'\n{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
try: asyncio.run(main())
finally: stop_server()
