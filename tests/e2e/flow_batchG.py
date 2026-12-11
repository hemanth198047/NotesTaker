"""Batch G: sub-notebook sharing and workspace switcher, same-paragraph merge, location reminder, calendar subscription, encryption off-switch. Own server on 4180 (npm run build first)."""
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
PW = 'correct horse battery'
async def main():
    subprocess.run(['pkill', '-f', 'server/index.mjs']); time.sleep(0.5)
    if os.path.exists(DB): os.remove(DB)
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        errs = []
        async def ctx(**kw): return await b.new_context(viewport={'width': 1400, 'height': 900}, **kw)
        A = await blank(await ctx(geolocation={'latitude': 10.0, 'longitude': 10.0}, permissions=['geolocation'])); B = await blank(await ctx())
        for pg in (A, B): pg.on('pageerror', lambda e: errs.append(str(e)))
        pid = os.getpid(); ea, eb = f'a{pid}@example.com', f'b{pid}@example.com'
        ok('two people signed in', all([await sign_in(A, 'register', ea, PW), await sign_in(B, 'register', eb, PW)]))

        # ---- H05: share a notebook with a sub-notebook
        await A.get_by_role('button', name='New notebook').click(); await A.wait_for_timeout(300)
        await A.locator('.dialog input').first.fill('Course'); await A.get_by_role('button', name='Create').click(); await A.wait_for_timeout(500)
        await A.get_by_role('button', name='Options for Course').click(); await A.get_by_role('menuitem', name='Add sub-notebook').click(); await A.wait_for_timeout(300)
        await A.locator('.dialog input').first.fill('Week 1'); await A.get_by_role('button', name='Create').click(); await A.wait_for_timeout(500)
        await A.locator('.nb-tree .nav-link', has_text='Course').first.click(); await A.wait_for_timeout(300)
        await new_note(A, 'Top note', 'In the course')
        await A.locator('.nb-tree .nav-link', has_text='Week 1').click(); await A.wait_for_timeout(300)
        await new_note(A, 'Week note', 'In week one')
        await A.get_by_role('button', name='Options for Course').click(); await A.get_by_role('menuitem', name='Share with people…').click(); await A.wait_for_timeout(400)
        await A.get_by_role('button', name='Share this notebook').click(); await until(A, "() => !!document.querySelector('#inv-role')", 20000)
        await A.locator('#inv-role').select_option('edit'); await A.get_by_role('button', name='Create invite link').click()
        await A.locator('#inv-link').wait_for(timeout=10000); link = await A.locator('#inv-link').input_value(); await close_dialogs(A)
        d = json.loads(await dump(A)); nbs = {x['name']: x for x in d['notebooks']}
        ok('the sub-notebook is shared with its parent', nbs['Week 1'].get('spaceId') and nbs['Week 1'].get('spaceId') == nbs['Course'].get('spaceId'))
        # a new sub-notebook made later inherits
        await A.get_by_role('button', name='Options for Course').click(); await A.get_by_role('menuitem', name='Add sub-notebook').click(); await A.wait_for_timeout(300)
        await A.locator('.dialog input').first.fill('Week 2'); await A.get_by_role('button', name='Create').click(); await A.wait_for_timeout(800)
        d = json.loads(await dump(A)); nbs = {x['name']: x for x in d['notebooks']}
        ok('a sub-notebook made afterwards is shared too', nbs['Week 2'].get('spaceId') == nbs['Course'].get('spaceId') and nbs['Week 2'].get('spaceId'))
        await B.goto(link); await B.wait_for_timeout(300); await B.reload(); await B.wait_for_timeout(1800); await B.get_by_role('button', name='Join', exact=True).click()
        await until(B, "() => [...document.querySelectorAll('.nav-link')].some(e => e.textContent.includes('Week 1'))", 25000)
        ok('the other person gets the sub-notebook and both notes', await B.locator('.nb-tree .nav-link', has_text='Week 1').count() == 1 and set(await titles(B)) >= {'Top note', 'Week note'})
        # B has own notebook too, then uses the switcher
        await B.get_by_role('button', name='New notebook').click(); await B.wait_for_timeout(300)
        await B.locator('.dialog input').first.fill('Private'); await B.get_by_role('button', name='Create').click(); await B.wait_for_timeout(500)
        await B.locator('.nb-tree .nav-link', has_text='Private').click(); await B.wait_for_timeout(300); await new_note(B, 'My own', 'secret')
        await B.goto(URL + '#/all'); await B.wait_for_timeout(500)
        sw = B.locator('#workspace'); ok('the switcher appears once something is shared', await sw.count() == 1)
        await axe(B, 'sidebar with workspace switcher')
        await sw.select_option('mine'); await B.wait_for_timeout(500)
        txt = await B.locator('.list-pane').inner_text(); side = await B.locator('.nb-tree').first.inner_text()
        ok('"My notebooks" hides the shared notes and notebooks', 'My own' in txt and 'Top note' not in txt and 'Private' in side and 'Course' not in side)
        shared = await sw.locator('option').all_inner_texts(); val = [o for o in await sw.locator('option').evaluate_all("els => els.map(e => e.value)") if o not in ('all', 'mine')][0]
        await sw.select_option(val); await B.wait_for_timeout(500)
        txt = await B.locator('.list-pane').inner_text(); side = await B.locator('.nb-tree').first.inner_text()
        ok('a shared workspace shows only its notes and notebooks', 'Top note' in txt and 'Week note' in txt and 'My own' not in txt and 'Week 1' in side and 'Private' not in side)
        await B.reload(); await B.wait_for_timeout(1500)
        ok('the choice is remembered', await B.locator('#workspace').input_value() == val)
        await B.locator('#workspace').select_option('all'); await B.wait_for_timeout(300)

        # ---- H02: same paragraph, different places
        await B.locator('.nb-tree .nav-link', has_text='Course').first.click(); await B.wait_for_timeout(500); await open_note(B, 'Top note')
        await A.locator('.nb-tree .nav-link', has_text='Course').first.click(); await A.wait_for_timeout(500); await open_note(A, 'Top note')
        await B.locator('.prose').click(); await B.keyboard.press('Control+End'); await B.keyboard.type(' END-EDIT'); await B.wait_for_timeout(1200)
        await A.locator('.prose').click(); await A.keyboard.press('Control+End')
        for _ in range(13): await A.keyboard.press('ArrowLeft')
        await A.keyboard.type('START-EDIT '); await A.wait_for_timeout(1200)
        await sync(B); await sync(A); await A.wait_for_timeout(1000); await sync(B); await B.wait_for_timeout(800)
        for nm, pg in (('A', A), ('B', B)):
            body = await pg.locator('.prose').inner_text(); print('BODY', nm, repr(body), await titles(pg))
            ok(f'{nm}: edits at both ends of one paragraph are kept', 'START-EDIT' in body and 'END-EDIT' in body)
        ok('no conflict copy was made', not any('conflict' in t.lower() for t in await titles(A)))

        # ---- G05: reminder near a place
        await A.goto(URL + '#/all'); await A.wait_for_timeout(400); await new_note(A, 'Buy stamps', 'at the post office')
        await menu(A, 'Remind me')
        await A.locator('#geo-radius').select_option('250'); await A.get_by_role('button', name='Use where I am now').click(); await A.wait_for_timeout(1200)
        ok('the place reminder is shown', 'You will be reminded within 250 m' in await A.get_by_role('dialog').inner_text())
        await axe(A, 'remind dialog with a place')
        await close_dialogs(A)
        await A.context.set_geolocation({'latitude': 10.02, 'longitude': 10.0}); await A.wait_for_timeout(1500)
        ok('nothing at 2 km away', 'Near ' not in await A.locator('body').inner_text())
        await A.context.set_geolocation({'latitude': 10.0005, 'longitude': 10.0}); await A.wait_for_timeout(2500)
        ok('arriving shows the reminder', await until(A, "() => /Near where you are now: Buy stamps/.test(document.body.innerText)", 8000))
        await A.wait_for_timeout(500)

        # ---- J09: calendar subscription
        await A.goto(URL + '#/all'); await A.wait_for_timeout(300)
        await A.get_by_role('button', name='Settings').first.click(); await A.wait_for_timeout(300)
        await A.locator('.set-row', has_text='Connections').get_by_role('button', name='Open').click(); await A.wait_for_timeout(700)
        await A.get_by_role('button', name='Make my calendar address').click(); await A.locator('#cal-url').wait_for(timeout=10000); await A.wait_for_timeout(800)
        url = await A.locator('#cal-url').input_value()
        ok('a private address is shown', '/api/calendar/feed/' in url and url.endswith('.ics'))
        await axe(A, 'connections with calendar address')
        r = await A.request.get(url); body = await r.text()
        ok('the calendar address serves a calendar', r.status == 200 and body.startswith('BEGIN:VCALENDAR') and 'END:VCALENDAR' in body)
        await A.get_by_role('button', name='Turn off').last.click(); await A.wait_for_timeout(700)
        ok('turning it off removes the address', (await A.request.get(url)).status == 404)
        await close_dialogs(A)

        # ---- K01: encryption off
        E = await blank(await ctx()); E.on('pageerror', lambda e: errs.append(str(e))); E.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        ok('a third person signed in', await sign_in(E, 'register', f'e{pid}@example.com', PW))
        await new_note(E, 'Sealed note', 'SEAL-MARKER')
        await open_sync(E); await E.locator('#enc-pp1').fill('long passphrase here'); await E.locator('#enc-pp2').fill('long passphrase here')
        await E.get_by_role('button', name='Turn on encryption').click(); await E.locator('#recovery-key').wait_for(timeout=90000)
        import sqlite3 as _s; ok('encryption is on', 'SEAL-MARKER' not in json.dumps(_s.connect(DB).execute("select data from records").fetchall()))
        await E.get_by_label('I have saved my recovery key somewhere safe').check(); await E.get_by_role('button', name='Done').click(); await E.wait_for_timeout(500)
        await E.locator('#kp-cur').fill('long passphrase here'); await E.locator('#kp-pw').fill(PW)
        await E.get_by_role('button', name='Turn encryption off').click()
        await until(E, "() => !document.querySelector('#kp-cur')", 120000); await E.wait_for_timeout(1500)
        import sqlite3
        rows = sqlite3.connect(DB).execute("select count(*) from records where data like '%SEAL-MARKER%'").fetchone()[0]
        enc = sqlite3.connect(DB).execute("select count(*) from enc").fetchone()[0]
        ok('the server holds the note readable again and has no key bundle', rows >= 1 and enc == 0)
        ok('the encryption form is gone', await E.locator('#kp-cur').count() == 0)
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    failed = [n for n, c in res if not c]; print(f'{len(res) - len(failed)}/{len(res)} passed')
    if failed: print('FAILED:', failed); sys.exit(1)
asyncio.run(main())
