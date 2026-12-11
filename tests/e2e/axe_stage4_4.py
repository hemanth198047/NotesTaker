"""axe on the locked-device unlock form (Stage 4.4); base: sync dialog (signed out, with an error, signed in). Starts its own sync server on 4180."""
import asyncio, json, os, subprocess, sys, time, urllib.request
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
U = 'http://127.0.0.1:4180/'
DB = f'/tmp/axe-sync-{os.getpid()}.sqlite'
srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=dict(os.environ, SYNC_DB=DB, PORT='4180'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try: urllib.request.urlopen(U + 'api/health', timeout=1); break
    except Exception: time.sleep(0.1)
async def main():
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                em = f'axe44{theme}{name}{int(time.time())}@example.com'
                pgs = []
                for i in range(2):
                    ctx = await b.new_context(viewport={'width': w, 'height': h}); pg = await ctx.new_page(); await pg.goto(U); await pg.wait_for_timeout(400)
                    await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                    await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'"); pgs.append(pg)
                A, B = pgs
                async def signin(pg, mode):
                    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300); await pg.get_by_role('button', name='Set up sync').click(); await pg.wait_for_timeout(300)
                    await pg.get_by_role('radio', name='Create an account' if mode == 'r' else 'I have an account').click(); await pg.get_by_label('Email').fill(em); await pg.get_by_label('Password').fill('correct horse battery')
                    await pg.get_by_role('button', name='Create account and sync' if mode == 'r' else 'Sign in and sync').click(); await pg.wait_for_timeout(1500)
                await signin(A, 'r')
                await A.get_by_label('Encryption passphrase').fill('violet lantern harbor 42'); await A.get_by_label('Type it again').fill('violet lantern harbor 42'); await A.get_by_role('button', name='Turn on encryption').click()
                for _ in range(200):
                    if await A.locator('#recovery-key').count(): break
                    await A.wait_for_timeout(200)
                await signin(B, 'l')
                for _ in range(60):
                    if await B.locator("form[aria-label='Unlock encryption']").count(): break
                    await B.wait_for_timeout(200)
                async def check(pg, step):
                    nonlocal bad, total
                    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
                    r = await pg.evaluate(RUN); total += 1; print(theme, name, step, json.dumps(r)); bad += bool(r)
                await check(B, 'unlock-passphrase')
                await B.get_by_label('Passphrase').fill('wrong one'); await B.get_by_role('button', name='Unlock', exact=True).click(); await B.wait_for_timeout(1500); await check(B, 'unlock-error')
                await B.get_by_role('button', name='Use my recovery key instead').click(); await B.wait_for_timeout(200); await check(B, 'unlock-recovery')
        await b.close()
    print(f'{total} screens, {bad} with violations'); sys.exit(1 if bad else 0)
try: asyncio.run(main())
finally: srv.kill()
