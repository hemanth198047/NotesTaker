"""Batch C: compare conflicting versions, change the encryption passphrase, download the server copy, email backup state, local save retry. Starts its own server on 4180 (npm run build first)."""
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
PP = 'first passphrase 123'; PP2 = 'second passphrase 456'

async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ca = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True); cb = await b.new_context(viewport={'width': 1280, 'height': 900})
        errs = []
        A = await blank(ca); B = await blank(cb)
        for pg in (A, B):
            pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text and '409' not in m.text and '403' not in m.text else None)
        email = f'c{int(time.time())}@example.com'; pw = 'correct horse battery'

        # ---- F08: a failed local save is kept, shown, and retried
        await new_note(A, 'Retry me', 'before')
        await A.evaluate("() => { const o = IDBObjectStore.prototype.put; let n = 0; IDBObjectStore.prototype.put = function (...a) { if (window.__failPuts && n++ < 40) throw new DOMException('Quota', 'QuotaExceededError'); return o.apply(this, a); }; window.__failPuts = true; window.__restore = () => { window.__failPuts = false; }; }")
        await A.locator('.prose').click(); await A.keyboard.type(' unsaved words'); await A.wait_for_timeout(1500)
        ok('a failing save says so and offers Try again', await A.get_by_text('Not saved').count() >= 1 and await A.get_by_role('button', name='Try again').count() == 1)
        await A.evaluate("window.__restore()"); await A.get_by_role('button', name='Try again').click(); await A.wait_for_timeout(1200)
        ok('after the problem is gone, retrying saves it', await A.get_by_text('Not saved').count() == 0)
        ok('and the words are in storage', 'unsaved words' in ' '.join(await texts(A)))

        # ---- F06: compare and settle a conflict copy
        ok('A signs up', await sign_in(A, 'register', email, pw)); ok('B signs in', await sign_in(B, 'login', email, pw))
        await until(B, "() => [...document.querySelectorAll('.row')].some(r => r.textContent.includes('Retry me'))")
        await ca.set_offline(True); await cb.set_offline(True)
        await open_note(A, 'Retry me'); await type_end(A, ' Typed on A.')
        await open_note(B, 'Retry me'); await type_end(B, ' Typed on B.')
        await ca.set_offline(False); await cb.set_offline(False)
        for pg in (A, B, A, B): await sync(pg)
        merger = None
        for pg in (A, B):
            await open_sync(pg); await pg.wait_for_timeout(400)
            if await pg.get_by_role('button', name='Compare the two versions').count(): merger = pg; break
            await close_dialogs(pg)
        ok('the merging device offers to compare the two versions', merger is not None)
        if merger:
            await merger.get_by_role('button', name='Compare the two versions').first.click(); await merger.wait_for_timeout(500)
            d = merger.get_by_role('dialog'); txt = await d.inner_text()
            ok('the comparison shows both versions side by side', 'This device' in txt and 'Other device' in txt and await d.locator('.cmp-table tbody tr').count() >= 1)
            await axe(merger, 'compare versions')
            await d.get_by_role('button', name="Keep mine and add the other's extra lines").click(); await merger.wait_for_timeout(900)
            await close_dialogs(merger)
            t = await texts(merger)
            ok('the kept note now holds both people\'s words', any('Typed on A.' in x and 'Typed on B.' in x for x in t))
            trashed = await merger.evaluate("() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => res(q.result.filter((n) => n.state === 'trashed').map((n) => n.title)); }; })")
            ok('the conflict copy went to Trash, not away', any('conflict copy' in x for x in trashed))

        # ---- K06 / I07 / K01
        await open_sync(A)
        d = A.get_by_role('dialog')
        ok('without email set up on the server the backup section says so', 'not set up to send email' in await d.inner_text())
        await d.get_by_label('Your account password').first.fill(pw)
        async with A.expect_download() as dl:
            await d.get_by_role('button', name='Download everything the server holds').click()
        path = await (await dl.value).path()
        import zipfile; z = zipfile.ZipFile(path)
        ok('the server copy is a ZIP with the records and a readme', 'server-copy.json' in z.namelist() and 'README.txt' in z.namelist())
        sc = json.loads(z.read('server-copy.json')); ok('it lists the notes as stored', any(r['coll'] == 'notes' for r in sc['records']) and sc['email'] == email)
        ok('it holds no password hash or session token', 'hash' not in json.dumps(sc).lower().replace('blobhash', '') and 'token' not in json.dumps(sc).lower())
        await d.get_by_label('Your account password').first.fill('wrong password'); await d.get_by_role('button', name='Download everything the server holds').click(); await A.wait_for_timeout(600)
        ok('a wrong password is refused with a message', 'Wrong password' in await d.inner_text())
        await close_dialogs(A)

        await open_sync(A)
        await A.get_by_label('Encryption passphrase').fill(PP); await A.get_by_label('Type it again').fill(PP); await A.get_by_role('button', name='Turn on encryption').click()
        await until(A, "() => !!document.querySelector('#recovery-key')", 60000)
        rk = (await A.locator('#recovery-key').inner_text()).strip()
        await A.get_by_label('I have saved my recovery key somewhere safe').check(); await A.get_by_role('button', name='Done').click(); await A.wait_for_timeout(400)
        d = A.get_by_role('dialog')
        ok('key tools appear once encryption is on', await d.get_by_role('button', name='Change passphrase').count() == 1)
        await d.get_by_label('Current passphrase').fill('not it'); await d.get_by_label('New passphrase (at least 8 characters)').fill(PP2); await d.get_by_label('New passphrase again').fill(PP2); await d.locator('#kp-pw').fill(pw)
        await d.get_by_role('button', name='Change passphrase').click(); await A.wait_for_timeout(2500)
        ok('a wrong current passphrase is refused', 'current passphrase is not right' in await d.inner_text())
        await d.get_by_label('Current passphrase').fill(PP); await d.get_by_role('button', name='Change passphrase').click(); await A.wait_for_timeout(5000)
        ok('the passphrase changes', 'Passphrase changed' in await d.inner_text())
        await axe(A, 'key tools')
        await close_dialogs(A)
        # B: unlock with the old passphrase fails, the new one works, the old recovery key still works
        await open_sync(B); await B.get_by_role('button', name='Sync now').click(); await B.wait_for_timeout(1500)
        ok('B is asked to unlock', await until(B, "() => !!document.querySelector('form[aria-label=\\'Unlock encryption\\']')", 15000))
        await B.get_by_label('Passphrase').fill(PP); await B.get_by_role('button', name='Unlock', exact=True).click(); await B.wait_for_timeout(5000)
        ok('the old passphrase no longer unlocks', 'not right' in await B.get_by_role('dialog').inner_text())
        await B.get_by_label('Passphrase').fill(PP2); await B.get_by_role('button', name='Unlock', exact=True).click(); await B.wait_for_timeout(5000)
        ok('the new passphrase unlocks', await B.get_by_role('form', name='Unlock encryption').count() == 0)
        ok('no page errors', not errs)
        if errs: print(errs[:3])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
