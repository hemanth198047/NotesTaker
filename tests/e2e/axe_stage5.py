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




import json
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
bad = 0; total = 0
async def check(pg, label):
    global bad, total
    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
    r = await pg.evaluate(RUN); total += 1; bad += bool(r); print(label, json.dumps(r))
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(350)
async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}, color_scheme=theme)
                A = await blank(ctx); await A.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                L = f'{theme} {name}'
                await new_note(A, 'Sample', 'Some text to share'); await menu(A, 'Share a link'); await A.wait_for_timeout(300); await check(A, L + ' share-needs-sync')
                await close_dialogs(A); await A.goto(URL + '#/all'); await A.wait_for_timeout(500)
                ok_ = await sign_in(A, 'register', f'ax{os.getpid()}{theme}{name}@example.com', 'correct horse battery')
                await open_note(A, 'Sample') if await A.locator('.row').count() else None
                await menu(A, 'Share a link'); await A.wait_for_timeout(300); await check(A, L + ' share-new')
                await A.get_by_label('Ask for a password').check(); await A.wait_for_timeout(200); await check(A, L + ' share-password')
                await A.get_by_label('Ask for a password').uncheck(); await A.get_by_role('button', name='Create link').click(); await A.locator('#share-link').wait_for(timeout=15000)
                await check(A, L + ' share-link')
                link = await A.locator('#share-link').input_value(); await A.keyboard.press('Escape')
                V = await (await b.new_context(viewport={'width': w, 'height': h}, color_scheme=theme)).new_page()
                await V.goto(link); await V.wait_for_timeout(1500); await check(V, L + ' viewer')
                await V.goto(link.split('.')[0] + '.' + 'A' * 43); await V.wait_for_timeout(300); await V.reload(); await V.wait_for_timeout(1200); await check(V, L + ' viewer-error')
                await menu(A, 'Share a link'); await A.get_by_role('button', name='Stop sharing').click(); await A.wait_for_timeout(500)
                await A.get_by_label('Ask for a password').check(); await A.get_by_label('Password (at least 8 characters)').fill('open sesame 42'); await A.get_by_role('button', name='Create link').click(); await A.locator('#share-link').wait_for(timeout=20000)
                plink = await A.locator('#share-link').input_value(); await A.keyboard.press('Escape')
                await V.goto(plink); await V.wait_for_timeout(300); await V.reload(); await V.wait_for_timeout(1200); await check(V, L + ' viewer-password')
                await V.get_by_label('Password').fill('nope nope nope'); await V.get_by_role('button', name='Open note').click(); await V.wait_for_timeout(4500); await check(V, L + ' viewer-password-wrong')
                # shared notebook dialogs
                await A.goto(URL + '#/all'); await A.wait_for_timeout(500)
                if name == 'desktop':
                    await A.get_by_role('button', name='New notebook').click(); await A.wait_for_timeout(300)
                    await A.locator('.dialog input').first.fill('Shared'); await A.get_by_role('button', name='Create').click(); await A.wait_for_timeout(500)
                    await A.get_by_role('button', name='Options for Shared').click(); await A.get_by_role('menuitem', name='Share with people…').click(); await A.wait_for_timeout(400); await check(A, L + ' notebook-share-new')
                    await A.get_by_role('button', name='Share this notebook').click(); await A.locator('#inv-role').wait_for(timeout=15000)
                    await A.get_by_role('button', name='Create invite link').click(); await A.locator('#inv-link').wait_for(timeout=8000); await check(A, L + ' notebook-share-owner')
                    ilink = await A.locator('#inv-link').input_value(); await A.keyboard.press('Escape')
                    J = await blank(await b.new_context(viewport={'width': w, 'height': h}, color_scheme=theme)); await J.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                    await J.goto(ilink); await J.wait_for_timeout(300); await J.reload(); await J.wait_for_timeout(1500); await check(J, L + ' join-needs-sync')
                    await close_dialogs(J); await sign_in(J, 'register', f'jn{os.getpid()}{theme}@example.com', 'correct horse battery')
                    await J.goto(ilink); await J.wait_for_timeout(300); await J.reload(); await J.wait_for_timeout(1500); await check(J, L + ' join')
                await ctx.close()
        await b.close()
    stop_server()
    print(f'{total} screens, {bad} with violations'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
