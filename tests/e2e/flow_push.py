"""Reminders while the app is closed (Web Push): settings row, accessibility, and the service worker's push handler driven through DevTools.
A real push service is not reachable from the test machine, so whether Chrome can subscribe is reported, not asserted. Needs `npm run build` first."""
import asyncio, os, subprocess, sys, time, json, urllib.request
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4180/'; DB = f'/tmp/e2e-push-{os.getpid()}.sqlite'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' | ')))"
async def axe(pg, name):
    bad = []
    for th in ('light', 'dark'):
        await pg.evaluate(f"document.documentElement.dataset.theme='{th}'"); await pg.wait_for_timeout(450)
        if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
        bad += [f'{th}: {v}' for v in await pg.evaluate(RUN)]
    ok(f'accessibility: {name}', not bad)
    if bad: print(bad)
async def until(pg, js, timeout=15000):
    t0 = time.time()
    while (time.time() - t0) * 1000 < timeout:
        try:
            if await pg.evaluate(js): return True
        except Exception: pass
        await pg.wait_for_timeout(150)
    return False
async def main():
    subprocess.run(['pkill', '-f', 'server/index.mjs']); time.sleep(0.5)
    if os.path.exists(DB): os.remove(DB)
    srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=dict(os.environ, SYNC_DB=DB, PORT='4180'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(50):
        try: urllib.request.urlopen(URL + 'api/health', timeout=1); break
        except Exception: time.sleep(0.1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 1400, 'height': 900}, permissions=['notifications'])
            pg = await ctx.new_page(); await pg.goto(URL); await pg.wait_for_timeout(500)
            await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
            cdp = await ctx.new_cdp_session(pg); regs = []
            cdp.on('ServiceWorker.workerRegistrationUpdated', lambda e: regs.extend(r['registrationId'] for r in e['registrations']))
            await cdp.send('ServiceWorker.enable')
            ok('service worker is active', await until(pg, "() => navigator.serviceWorker.ready.then(() => true)", 15000))
            await pg.reload(); await pg.wait_for_timeout(800)
            # settings row, signed out
            await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
            row = pg.locator('#closed-app-row'); await row.scroll_into_view_if_needed()
            ok('settings show the closed-app reminders row', await row.count() == 1 and 'Reminders when the app is closed' in await row.inner_text())
            ok('turn-on is disabled until signed in to sync', await row.get_by_role('button', name='Turn on').is_disabled() and 'Sign in to sync first' in await row.inner_text())
            await axe(pg, 'closed-app reminders row (signed out)')
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            # sign in
            await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
            await pg.get_by_role('button', name='Sync settings').or_(pg.get_by_role('button', name='Set up sync')).click(); await pg.wait_for_timeout(300)
            await pg.get_by_role('radio', name='Create an account').click()
            await pg.get_by_label('Email').fill('push@example.com'); await pg.get_by_label('Password').fill('correct horse battery')
            await pg.get_by_role('button', name='Create account and sync').click()
            ok('signed in', await until(pg, "() => /Up to date/.test(document.querySelector('#sync-status')?.textContent || '')"))
            for _ in range(3): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
            await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
            row = pg.locator('#closed-app-row'); await row.scroll_into_view_if_needed()
            ok('turn-on is enabled once signed in', await row.get_by_role('button', name='Turn on').is_enabled())
            await row.get_by_role('button', name='Turn on').click()
            await pg.wait_for_timeout(8000)
            txt = await row.inner_text()
            subscribed = 'On for this device' in txt
            print('INFO subscribing in this Chrome:', 'worked' if subscribed else 'did not work here -> ' + txt.replace('\n', ' ')[-160:])
            ok('turning it on ends in a clear state (on, or a readable error)', subscribed or bool(await row.locator('[role=alert]').count()))
            await axe(pg, 'closed-app reminders row (after trying to turn on)')
            if subscribed:
                await row.get_by_role('button', name='Turn off').click(); await pg.wait_for_timeout(1500)
                ok('turning it off returns to Off', 'Off' in await row.inner_text())
            await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
            # service worker push handler, driven the way a push service would
            await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
            await pg.locator('.title-input').fill('Read chapter 4'); await pg.wait_for_timeout(900)
            nid = await pg.evaluate("() => new Promise((r) => { const q = indexedDB.open('marginalia'); q.onsuccess = () => { const g = q.result.transaction('notes').objectStore('notes').getAll(); g.onsuccess = () => r(g.result[0].id); }; })")
            ok('a registration id is known', len(regs) > 0)
            await cdp.send('ServiceWorker.deliverPushMessage', {'origin': 'http://localhost:4180', 'registrationId': regs[-1], 'data': json.dumps({'id': nid, 'noteId': nid, 'title': 'Read chapter 4'})})
            got = await until(pg, "() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.length > 0)", 8000)
            ok('a push message becomes a notification', got)
            info = await pg.evaluate("() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((n) => ({ body: n.body, tag: n.tag, id: n.data && n.data.id })))")
            ok('it shows the note title and carries the note id', bool(info) and info[0]['body'] == 'Read chapter 4' and info[0]['id'] == nid)
            await cdp.send('ServiceWorker.deliverPushMessage', {'origin': 'http://localhost:4180', 'registrationId': regs[-1], 'data': 'not json'})
            await pg.wait_for_timeout(800)
            info2 = await pg.evaluate("() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((n) => n.body))")
            ok('a malformed push still shows a plain reminder', 'Reminder' in info2)
            await pg.evaluate("() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.forEach((n) => n.close()))")
            await b.close()
    finally:
        srv.kill(); srv.wait()
    failed = [n for n, c in res if not c]; print(f'{len(res) - len(failed)}/{len(res)} passed')
    if failed: print('FAILED:', failed); sys.exit(1)
asyncio.run(main())
