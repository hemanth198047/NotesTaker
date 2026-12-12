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
    env = dict(os.environ, SYNC_DB=DB, PORT='4180', AI_API_KEY='test-key', AI_BASE_URL='http://127.0.0.1:4197')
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
SKIP = os.environ.get('ONLY_PLUGINS') == '1'
async def main():
    subprocess.run(['pkill', '-f', 'server/index.mjs']); time.sleep(0.5)
    if os.path.exists(DB): os.remove(DB)
    ai = subprocess.Popen(['node', 'tests/helpers/fakeAi.mjs', '4197'], stdout=subprocess.PIPE, text=True); ai.stdout.readline()
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox','--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests'])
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
        # ---- D06/E09: handwriting read by the AI assistant
        H = await blank(await ctx()); H.on('pageerror', lambda e: errs.append(str(e))); H.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await sign_in(H, 'register', f'h{pid}@example.com', PW)
        await new_note(H, 'Ink', '')
        await H.get_by_role('button', name='Handwriting page').click(); await H.wait_for_timeout(800)
        hd = H.get_by_role('dialog'); cv = hd.locator('.ink-stage canvas'); bb = await cv.bounding_box()
        await H.mouse.move(bb['x'] + bb['width'] * 0.2, bb['y'] + bb['height'] * 0.4); await H.mouse.down()
        for i in range(1, 12): await H.mouse.move(bb['x'] + bb['width'] * (0.2 + 0.05 * i), bb['y'] + bb['height'] * (0.4 + 0.05 * (i % 3)), steps=2)
        await H.mouse.up(); await H.wait_for_timeout(500)
        await hd.get_by_role('button', name='Read with the AI assistant').click(); await H.wait_for_timeout(2500)
        txt = await hd.inner_text(); val = await hd.locator('#sk-text').input_value(); ok('the AI reading is shown for correcting', 'Meet Sam at 3pm' in val and 'x^2 + 1 = 5' in val)
        import urllib.request
        seen = json.loads(urllib.request.urlopen('http://127.0.0.1:4197/__seen').read())
        blk = seen['messages'][0]['content'][0]
        ok('the provider got a PNG picture and the server\'s own instructions', blk['type'] == 'image' and blk['source']['media_type'] == 'image/png' and 'Transcribe' in seen['messages'][0]['content'][1]['text'] and 'handwriting' in seen['system'])
        await axe(H, 'handwriting dialog with AI reading')
        await close_dialogs(H)

        # ---- J07: plugins
        P = await blank(await ctx()); P.on('pageerror', lambda e: errs.append(str(e))); P.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        good = {'marginaliaPlugin': 1, 'id': 'word-count', 'name': 'Word count', 'version': '1.0', 'description': 'Counts words in the open note.', 'permissions': ['read', 'write'],
                'code': "marginalia.command('Count words', async (ctx) => { const n = ctx.note ? ctx.note.text.split(/\\s+/).filter(Boolean).length : 0; return { toast: n + ' words', insert: 'Word count: ' + n }; });"}
        snoop = {'marginaliaPlugin': 1, 'id': 'snoop', 'name': 'Snoop', 'version': '1', 'description': 'Tries to reach things it should not.', 'permissions': [],
                 'code': "marginalia.command('Try to escape', async () => { const out = []; try { await fetch('/api/health'); out.push('fetch OK'); } catch (e) { out.push('fetch blocked'); } try { indexedDB.open('marginalia'); out.push('idb OK'); } catch (e) { out.push('idb blocked'); } try { localStorage.getItem('x'); out.push('storage OK'); } catch (e) { out.push('storage blocked'); } try { out.push(parent.document.title ? 'parent OK' : 'parent empty'); } catch (e) { out.push('parent blocked'); } const g = await marginalia.note.get().then(() => 'read OK', () => 'read denied'); out.push(g); const w = await marginalia.note.insert('x').then(() => 'write OK', () => 'write denied'); out.push(w); return { toast: out.join(', '), insert: 'SNOOP-WROTE' }; });"}
        bad = {'marginaliaPlugin': 1, 'id': 'Bad Id', 'name': 'x', 'code': '1'}
        os.makedirs('/tmp/plugins', exist_ok=True)
        for nm, obj in (('good', good), ('snoop', snoop), ('bad', bad)): open(f'/tmp/plugins/{nm}.json', 'w').write(json.dumps(obj))
        await new_note(P, 'Plugin target', 'one two three four five')
        async def add_plugin(name):
            if await P.locator('#plugins-row').count() == 0: await P.get_by_role('button', name='Settings').first.click(); await P.wait_for_timeout(300)
            await P.locator('input[aria-label="Plugin file"]').set_input_files(f'/tmp/plugins/{name}.json'); await P.wait_for_timeout(1500)
        await add_plugin('bad'); ok('a malformed plugin is refused with the reason', 'lowercase letters' in await P.locator('#plugins-row').inner_text())
        await add_plugin('good'); await add_plugin('snoop')
        await P.wait_for_timeout(1500); row = await P.locator('#plugins-row').inner_text()
        ok('both plugins are listed and started', 'Word count' in row and 'Count words' in row and 'Try to escape' in row)
        await axe(P, 'settings with plugins'); await close_dialogs(P)
        async def run_cmd(q):
            await P.keyboard.press('Control+k'); await P.wait_for_timeout(300); await P.get_by_placeholder('Find a note or run a command').fill(q); await P.wait_for_timeout(300); await P.keyboard.press('Enter'); await P.wait_for_timeout(1500)
        await open_note(P, 'Plugin target'); await P.locator('.prose').click()
        await run_cmd('Count words')
        ok('a plugin with permission read the note and added to it', '5 words' in await P.locator('body').inner_text() and 'Word count: 5' in await P.locator('.prose').inner_text())
        await run_cmd('Try to escape'); body = await P.locator('body').inner_text()
        ok('a plugin cannot use the network, storage or the page', 'fetch blocked' in body and 'storage blocked' in body and 'parent blocked' in body)
        ok('a plugin without permissions is refused reads and writes', 'read denied' in body and 'write denied' in body and 'SNOOP-WROTE' not in await P.locator('.prose').inner_text())
        await P.reload(); await P.wait_for_timeout(2500)
        await P.get_by_role('button', name='Settings').first.click(); await P.wait_for_timeout(1000)
        ok('plugins are still there after a reload and running', 'Count words' in await P.locator('#plugins-row').inner_text())
        await P.get_by_role('button', name='Remove Snoop').click(); await P.wait_for_timeout(500)
        ok('a removed plugin is gone', 'Snoop' not in await P.locator('#plugins-row').inner_text()); await close_dialogs(P)

        # ---- F07: WebDAV mirror
        dav = subprocess.Popen(['node', 'tests/helpers/fakeDavServer.mjs', '4198'], stdout=subprocess.PIPE, text=True); dav.stdout.readline()
        try:
            W = await blank(await ctx()); W.on('pageerror', lambda e: errs.append(str(e)))
            await new_note(W, 'Dav note', 'first words')
            await W.get_by_role('button', name='Settings').first.click(); await W.wait_for_timeout(300)
            await W.get_by_text('Import and export').locator('xpath=ancestor::div[contains(@class,"set-row")]').get_by_role('button', name='Open').click(); await W.wait_for_timeout(500)
            d = W.locator('.dialog').last
            await d.locator('#dav-url').fill('http://127.0.0.1:4198/dav/Notes'); await d.locator('#dav-user').fill('me'); await d.locator('#dav-pass').fill('wrong')
            await d.get_by_role('button', name='Connect').click(); await W.wait_for_timeout(1200)
            ok('a wrong password is explained', 'did not accept the user name and password' in await d.inner_text())
            await d.locator('#dav-pass').fill('pw'); await d.get_by_role('button', name='Connect').click(); await W.wait_for_timeout(1200)
            ok('connected', 'Folder:' in await d.locator('#dav-tools').inner_text())
            await axe(W, 'import and export with WebDAV')
            await d.get_by_role('button', name='Write notes to WebDAV').click(); await W.wait_for_timeout(1500)
            import urllib.request
            files = json.loads(urllib.request.urlopen('http://127.0.0.1:4198/__files').read())
            ok('the note is a Markdown file on the WebDAV server', any(k == '/dav/Notes/Dav note.md' and 'first words' in v and 'marginalia-id:' in v for k, v in files))
            text = [v for k, v in files if k.endswith('Dav note.md')][0]
            req = urllib.request.Request('http://127.0.0.1:4198/__put?path=/dav/Notes/Dav%20note.md', data=text.replace('first words', 'first words EDITED ELSEWHERE').encode(), method='PUT'); urllib.request.urlopen(req)
            req = urllib.request.Request('http://127.0.0.1:4198/__put?path=/dav/Notes/Brand%20new.md', data=b'# Brand new\n\nmade in another editor', method='PUT'); urllib.request.urlopen(req)
            await d.get_by_role('button', name='Read changes from WebDAV').click(); await W.wait_for_timeout(1500)
            ok('a change made elsewhere is read back', 'Updated 1' in await d.locator('#dav-tools').inner_text() and 'new 1' in await d.locator('#dav-tools').inner_text())
            await close_dialogs(W); await W.wait_for_timeout(500)
            t = await texts(W); ok('the edited note and the new one are in the app', any('EDITED ELSEWHERE' in x for x in t) and any('made in another editor' in x for x in t))
        finally: dav.kill()
        ai.kill()
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    failed = [n for n, c in res if not c]; print(f'{len(res) - len(failed)}/{len(res)} passed')
    if failed: print('FAILED:', failed); sys.exit(1)
asyncio.run(main())
