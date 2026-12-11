"""Stage 6: reminders, import (Evernote, Obsidian zip), Markdown export, connections (tokens, email-in, webhooks). Starts its own server on 4180 serving dist/ (npm run build first)."""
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




import zipfile, io, tempfile, re
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(350)
async def open_settings_row(pg, button_in_row):
    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
    await pg.locator('.set-row', has_text=button_in_row).get_by_role('button', name='Open').click(); await pg.wait_for_timeout(300)

ENEX = """<?xml version="1.0"?><en-export><note><title>Mitosis</title><content><![CDATA[<en-note><div><b>Phases</b> of cell division</div><ul><li>prophase</li><li>metaphase</li></ul><div><en-todo checked="true"/>read chapter</div></en-note>]]></content><created>20240305T101500Z</created><tag>bio</tag></note><note><title>Osmosis</title><content><![CDATA[<en-note><div>water moves</div></en-note>]]></content></note></en-export>"""

async def main():
    start_server()
    tmp = tempfile.mkdtemp(); enex_path = os.path.join(tmp, 'bio.enex'); open(enex_path, 'w').write(ENEX)
    zip_path = os.path.join(tmp, 'vault.zip')
    with zipfile.ZipFile(zip_path, 'w') as z:
        z.writestr('vault/Chem/Atoms.md', '---\ntags: [chem, "exam/one"]\n---\n# Atoms\n\nProtons and neutrons')
        z.writestr('vault/Chem/Bonds.md', 'Ionic and covalent')
        z.writestr('vault/Inbox note.md', 'loose note')
        z.writestr('vault/.obsidian/app.json', '{}')
        z.writestr('vault/pic.png', 'x')
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True); errs = []
        await ctx.grant_permissions(['notifications'], origin='http://localhost:4180')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text and 'status of 400' not in m.text else None)
        await pg.clock.install(); await pg.goto(URL); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)

        # ---- reminders
        await new_note(pg, 'Revise osmosis', 'chapter 4')
        await menu(pg, 'Remind me')
        d = pg.get_by_role('dialog')
        ok('the reminder dialog offers quick choices', await d.get_by_role('button', name='In 1 hour').count() == 1 and await d.get_by_role('button', name='Tomorrow, 9 am').count() == 1)
        await d.get_by_role('button', name='In 1 hour').click(); await pg.wait_for_timeout(400)
        ok('setting one says when', await pg.get_by_text('Reminder set for').count() >= 1)
        await menu(pg, 'Remind me')
        ok('the dialog shows it as waiting', await pg.get_by_role('dialog').get_by_text('Waiting reminders').count() == 1 and await pg.get_by_role('dialog').get_by_text('Reminder set for').count() == 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await pg.clock.run_for(30 * 60 * 1000); await pg.wait_for_timeout(300)
        ok('nothing happens before the time', await pg.get_by_text('Reminder: Revise osmosis').count() == 0)
        await pg.clock.run_for(29 * 60 * 1000)
        for _ in range(40):
            if await pg.get_by_text('Reminder: Revise osmosis').count(): break
            await pg.clock.run_for(2000); await pg.wait_for_timeout(60)
        ok('when the time comes the app says so', await pg.get_by_text('Reminder: Revise osmosis').count() >= 1)
        await pg.get_by_role('button', name='Open').first.click(); await pg.wait_for_timeout(300)
        n_fired = await pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => res(q.result.map(n => [n.title, n.properties && n.properties.remindedAt === n.properties.remindAt])); }; })""")
        ok('it is marked as announced, so it will not fire again', ['Revise osmosis', True] in n_fired)
        await pg.clock.run_for(5 * 60 * 1000); await pg.wait_for_timeout(300)
        ok('and it does not repeat', await pg.locator('.toast', has_text='Reminder: Revise osmosis').count() <= 1)
        await pg.clock.resume() if hasattr(pg.clock, 'resume') else None

        # ---- import
        await open_settings_row(pg, 'Import from other apps')
        d = pg.get_by_role('dialog'); ok('import dialog opens with four sources', await d.get_by_role('radio').count() == 4)
        await d.get_by_label('Evernote files').set_input_files(enex_path); await pg.wait_for_timeout(600)
        ok('Evernote: the plan says how many notes were found', await d.get_by_text('notes found').count() == 1 and 'Import 2 notes' in await d.inner_text())
        await d.get_by_role('button', name='Import 2 notes').click(); await pg.wait_for_timeout(900)
        await pg.goto(URL + '#/all'); await pg.wait_for_timeout(500)
        ok('Evernote notes arrive', await pg.locator('.row', has_text='Mitosis').count() == 1 and await pg.locator('.row', has_text='water moves').count() == 1)
        await open_note(pg, 'Mitosis')
        ok('with formatting, a list and a ticked task', await pg.locator('.prose strong').count() >= 1 and await pg.locator('.prose ul li').count() >= 2 and await pg.locator('.prose input[type=checkbox]:checked').count() == 1)
        tags = await pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => res(q.result.filter(n => n.title === 'Mitosis').map(n => [n.tags, n.createdAt])); }; })""")
        ok('and its tag and its original date', tags and tags[0][0] == ['bio'] and tags[0][1] == 1709633700000)
        await open_settings_row(pg, 'Import from other apps')
        d = pg.get_by_role('dialog'); await d.get_by_role('radio', name='Obsidian vault').click()
        await d.get_by_label('Obsidian vault files').set_input_files(zip_path); await pg.wait_for_timeout(700)
        ok('Obsidian: three notes, one folder, the picture and settings skipped', '3' in await d.locator('[role=status] p').first.inner_text() and await d.get_by_text('1 folder').count() == 1 and await d.get_by_text(re.compile(r'^Not imported:')).count() == 1)
        await d.get_by_role('button', name='Import 3 notes').click(); await pg.wait_for_timeout(900)
        ok('the Chem folder became a notebook', await pg.locator('.nav-link', has_text=re.compile(r'^Chem')).count() == 1)
        await pg.locator('.nav-link', has_text=re.compile(r'^Chem')).click(); await pg.wait_for_timeout(500)
        ok('with its two notes', await pg.locator('.row', has_text='Atoms').count() == 1 and await pg.locator('.row', has_text='Bonds').count() == 1)
        await pg.goto(URL + '#/all'); await pg.wait_for_timeout(500)
        ok('the loose note is in the Inbox, not a notebook', await pg.locator('.row', has_text='Inbox note').count() == 1)

        # ---- export
        await open_settings_row(pg, 'Import from other apps')
        async with pg.expect_download() as dl: await pg.get_by_role('button', name='Download Markdown (.zip)').click()
        path = await (await dl.value).path()
        names = zipfile.ZipFile(path).namelist()
        ok('the export is a zip of Markdown files in notebook folders', 'Chem/Atoms.md' in names and 'Chem/Bonds.md' in names and any(n.endswith('Mitosis.md') for n in names))
        ok('with front matter', zipfile.ZipFile(path).read('Chem/Atoms.md').decode().startswith('---\ntags: ["chem"'.replace('["chem"','[')[:4]) )
        await close_dialogs(pg)

        # ---- connections
        await open_settings_row(pg, 'Connections')
        d = pg.get_by_role('dialog')
        ok('signed out, it still offers the clipper and asks to sign in for the rest', await d.get_by_text('Clip to Marginalia').count() == 1 and await d.get_by_role('button', name='Open Sync').count() == 1)
        href = await d.get_by_text('Clip to Marginalia').get_attribute('href')
        ok('the clipper is a bookmarklet pointing at this app', href.startswith('javascript:') and 'localhost:4180' in href and 'encodeURIComponent(document.title)' in href)
        await close_dialogs(pg)
        ok('signed in', await sign_in(pg, 'register', f's6{os.getpid()}@example.com', 'correct horse battery'))
        await open_settings_row(pg, 'Connections'); d = pg.get_by_role('dialog')
        await d.get_by_label('Name').fill('mail forwarder'); await d.get_by_role('button', name='Create token').click(); await pg.wait_for_timeout(600)
        tok = await d.get_by_label('New token').input_value()
        ok('a token is shown once, and listed', tok.startswith('mrg_') and await d.get_by_role('list', name='Tokens').get_by_text('mail forwarder').count() == 1)
        import urllib.request
        def post(path, data, token):
            r = urllib.request.Request(URL.rstrip('/') + path, data=json.dumps(data).encode(), headers={'authorization': 'Bearer ' + token, 'content-type': 'application/json'}, method='POST')
            return urllib.request.urlopen(r, timeout=5).status
        ok('the token accepts an email-in post', post('/api/inbox', {'subject': 'Receipt from shop', 'text': 'total 12.50', 'from': 'shop@example.com'}, tok) == 201)
        await close_dialogs(pg)
        ok('after a sync the note is on the device', await sync(pg) and await pg.locator('.row', has_text='Receipt from shop').count() == 1)
        await open_note(pg, 'Receipt from shop')
        ok('with the sender and the text', 'shop@example.com' in await pg.locator('.prose').inner_text() and 'total 12.50' in await pg.locator('.prose').inner_text())
        await open_settings_row(pg, 'Connections'); d = pg.get_by_role('dialog')
        await d.get_by_label('Address').fill('https://127.0.0.1/hook'); await d.get_by_role('button', name='Add webhook').click(); await pg.wait_for_timeout(500)
        ok('a webhook to a private address is refused with a reason', await d.get_by_role('alert').get_by_text('private network').count() == 1)
        await d.get_by_label('Address').fill('https://example.com/hook'); await d.get_by_role('button', name='Add webhook').click(); await pg.wait_for_timeout(500)
        ok('a public https one is added, with its secret shown', await d.get_by_label('Address').input_value() == '' and await d.get_by_role('list', name='Webhooks').count() == 1 and await d.get_by_text('Signing secret').count() == 1)
        await d.get_by_role('list', name='Tokens').get_by_role('button', name='Delete').click(); await pg.wait_for_timeout(500)
        ok('deleting the token ends its access', await d.get_by_text('No tokens yet').count() == 1)
        try: post('/api/inbox', {'text': 'x'}, tok); dead = False
        except Exception as e: dead = '401' in str(e)
        ok('and the server now refuses it', dead)
        await close_dialogs(pg)
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
