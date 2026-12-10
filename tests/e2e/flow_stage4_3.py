"""Stage 4.3a: two browser profiles, one sync server. Needs the server on 4180 serving dist/:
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
        ca = await b.new_context(viewport={'width': 1280, 'height': 860}); cb = await b.new_context(viewport={'width': 1280, 'height': 860})
        errs = []
        A = await blank(ca); B = await blank(cb)
        for pg in (A, B):
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        email = f'e2e{int(time.time())}@example.com'; pw = 'correct horse battery'

        # --- 1. first sign-in and the first note
        await new_note(A, 'Cells', 'Mitochondria make ATP')
        ok('A signs up and syncs', await sign_in(A, 'register', email, pw))
        ok('B signs in', await sign_in(B, 'login', email, pw))
        ok('the note made on A appears on B', await until(B, "() => [...document.querySelectorAll('.row')].some(r => r.textContent.includes('Cells'))"))
        ok('and its text arrived intact', 'Mitochondria make ATP' in ' '.join(await texts(B)))
        ok('A and B hold identical data', await dump(A) == await dump(B))

        # --- 2. an edit on A reaches an open editor on B without a reload
        await open_note(B, 'Cells')
        await A.locator('.title-input').fill('Cells and organelles'); await A.wait_for_timeout(1000)
        await sync(A)
        await open_sync(B); await B.get_by_role('button', name='Sync now').click(); await B.wait_for_timeout(300); await close_dialogs(B)
        ok('a title edited on A shows in the editor B has open', await until(B, "() => document.querySelector('.title-input')?.value === 'Cells and organelles'"))
        ok('after that, A and B are identical', await sync(B) and await sync(A) and await dump(A) == await dump(B))

        # --- 3. both offline, different fields of the same note
        await ca.set_offline(True); await cb.set_offline(True)
        await A.get_by_role('button', name='Pin').or_(A.get_by_role('button', name='Pin note')).first.click(); await A.wait_for_timeout(500)
        await open_note(B, 'Cells and organelles'); await B.locator('.tag-input').fill('exam'); await B.keyboard.press('Enter'); await B.wait_for_timeout(900)
        await ca.set_offline(False); await cb.set_offline(False)
        for pg in (A, B, A, B): await sync(pg)
        d = json.loads(await dump(A))['notes']; n = [x for x in d if x['title'] == 'Cells and organelles'][0]
        ok('offline edits to different fields are both kept', n['pinned'] is True and 'exam' in n['tags'])
        ok('and the devices agree', await dump(A) == await dump(B))

        # --- 4. both offline, same body
        await ca.set_offline(True); await cb.set_offline(True)
        await open_note(A, 'Cells and organelles'); await type_end(A, ' Typed on A.')
        await open_note(B, 'Cells and organelles'); await type_end(B, ' Typed on B.')
        await ca.set_offline(False); await cb.set_offline(False)
        for pg in (A, B, A, B): await sync(pg)
        t = await texts(A)
        ok('same-body conflict: both texts survive', any('Typed on A.' in x for x in t) and any('Typed on B.' in x for x in t))
        ok('one of them is a conflict copy', any('conflict copy' in x for x in await titles(A)) and len(await titles(A)) == 2)
        ok('both devices hold identical data after the conflict', await dump(A) == await dump(B))
        # the device that did the merge (whichever synced second; automatic syncs make it vary) lists it
        merger = None
        for pg in (A, B):
            await open_sync(pg); await pg.wait_for_timeout(400)
            if await pg.locator('.activity').count() and 'conflict copy' in await pg.locator('.activity').inner_text(): merger = pg
            await close_dialogs(pg)
        ok('the Activity list on the merging device explains the conflict', merger is not None)
        ok('typing on B was not lost from the editor', 'Typed on B.' in ' '.join(await texts(B)))

        # --- 5. delete versus edit
        await new_note(A, 'Doomed', 'to be deleted'); await sync(A); await sync(B)
        await ca.set_offline(True); await cb.set_offline(True)
        await open_note(B, 'Doomed'); await type_end(B, ' but edited on B')
        await open_note(A, 'Doomed'); await A.get_by_role('button', name='More actions').click(); await A.wait_for_timeout(300); await A.locator('.menu-item', has_text='Move to Trash').dispatch_event('click'); await A.wait_for_timeout(500)
        await ca.set_offline(False); await cb.set_offline(False)
        for pg in (A, B, A, B): await sync(pg)
        ok('trash on A versus edit on B: both devices agree', await dump(A) == await dump(B))
        ok('and the edited text was kept', any('edited on B' in x for x in await texts(A)))

        # --- 6. a pending change survives a reload, then syncs
        await ca.set_offline(True)
        await new_note(A, 'Written offline', 'before a reload'); await A.reload(); await A.wait_for_timeout(1200)
        pend = await A.evaluate("() => new Promise(res => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const q = r.result.transaction('sync').objectStore('sync').getAllKeys(); q.onsuccess = () => res(q.result.filter(k => k.startsWith('dirty/')).length); }; })")
        ok('after a reload, the offline note is still queued', pend >= 1)
        await ca.set_offline(False); await sync(A); await sync(B)
        ok('the queued note reaches B', 'Written offline' in await titles(B))

        # --- 7. server crash and restart: no duplicates, nothing lost
        await new_note(A, 'During outage', 'server is down'); stop_server()
        await A.get_by_role('button', name='Settings').first.click(); await A.get_by_role('button', name='Sync settings').click(); await A.get_by_role('button', name='Sync now').click(); await A.wait_for_timeout(1500)
        st = await A.locator('#sync-status').inner_text()
        ok('with the server down, sync reports a problem and keeps the change', ('Offline' in st or 'Problem' in st or 'reach' in st))
        await close_dialogs(A)
        start_server()
        ok('after the server returns, sync recovers', await sync(A) and await sync(B))
        tb = await titles(B)
        ok('the change made during the outage arrived once', tb.count('During outage') == 1)
        ok('devices agree after the outage', await dump(A) == await dump(B))

        # --- 8. accounts are separate
        cc = await b.new_context(viewport={'width': 1280, 'height': 860}); C = await blank(cc)
        ok('a second account signs up', await sign_in(C, 'register', f'other{int(time.time())}@example.com', pw))
        ok('the second account sees none of the first account\'s notes', await titles(C) == [])
        await open_sync(C)
        await C.get_by_role('button', name='Sign out').click(); await C.wait_for_timeout(500)
        await C.get_by_role('radio', name='I have an account').click(); await C.get_by_label('Email').fill(email); await C.get_by_label('Password').fill('wrong password!'); await C.get_by_role('button', name='Sign in and sync').click(); await C.wait_for_timeout(800)
        ok('a wrong password is refused with a message', 'Wrong email or password' in await C.locator('.field-error').inner_text())
        await close_dialogs(C)

        # --- 9. sign out keeps the notes
        await open_sync(B); await B.get_by_role('button', name='Sign out').click(); await B.wait_for_timeout(500); await close_dialogs(B)
        ok('after signing out the notes are still on the device', len(await titles(B)) >= 3)
        await B.get_by_role('button', name='Settings').first.click(); await B.wait_for_timeout(300)
        ok('Settings offers to set sync up again', await B.get_by_role('button', name='Set up sync').count() == 1)

        # --- 10. phone layout of the dialog
        ph = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); P = await blank(ph)
        await P.get_by_role('link', name='Library').click(); await P.wait_for_timeout(400) if False else None
        await P.get_by_role('button', name='Settings').first.click(); await P.wait_for_timeout(300)
        await P.get_by_role('button', name='Set up sync').click(); await P.wait_for_timeout(400)
        bb = await P.locator('.dialog').bounding_box()
        ok('phone: the sync dialog fits the screen', bb['x'] >= 0 and bb['x'] + bb['width'] <= 391)
        real = [e for e in errs if 'accounts.google' not in e and 'gvt1' not in e and 'ERR_' not in e and 'Failed to load resource' not in e and 'net::' not in e]
        ok('no console errors (apart from expected offline fetch failures)', not real)
        if real: print(real[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]
    print(f'\n{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
try: asyncio.run(main())
finally: stop_server()
