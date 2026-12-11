"""Stage 4.5 axe: lock dialog, locked pane, two-step screens. Base: sync dialog (signed out, with an error, signed in). Starts its own sync server on 4180."""
import asyncio, json, os, subprocess, sys, time, urllib.request, hmac, hashlib, struct, base64
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
U = 'http://localhost:4180/'
DB = f'/tmp/axe-sync-{os.getpid()}.sqlite'
srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=dict(os.environ, SYNC_DB=DB, PORT='4180'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try: urllib.request.urlopen(U + 'api/health', timeout=1); break
    except Exception: time.sleep(0.1)

def totp(sec, at=None):
    key = base64.b32decode(sec.upper() + '=' * (-len(sec) % 8)); c = int((at or time.time()) // 30)
    h = hmac.new(key, struct.pack('>Q', c), hashlib.sha1).digest(); o = h[-1] & 15
    return str((struct.unpack('>I', h[o:o+4])[0] & 0x7fffffff) % 10**6).zfill(6)
async def main():
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}); pg = await ctx.new_page(); await pg.goto(U); await pg.wait_for_timeout(400)
                await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                async def check(step):
                    nonlocal bad, total
                    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
                    r = await pg.evaluate(RUN); total += 1; print(theme, name, step, json.dumps(r)); bad += bool(r)
                await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500); await pg.locator('.title-input').fill('Secret'); await pg.locator('.prose').click(); await pg.keyboard.type('hello'); await pg.wait_for_timeout(900)
                await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250); await pg.locator('.menu-item', has_text='Lock this note').first.dispatch_event('click'); await pg.wait_for_timeout(400)
                await check('lock-dialog')
                await pg.get_by_label('Choose a passcode').fill('moonlit garden 77'); await pg.get_by_label('Type it again').fill('x'); await pg.get_by_role('button', name='Lock note').click(); await pg.wait_for_timeout(500); await check('lock-dialog-error')
                await pg.get_by_label('Type it again').fill('moonlit garden 77'); await pg.get_by_role('button', name='Lock note').click(); await pg.wait_for_timeout(2000)
                await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250); await pg.locator('.menu-item', has_text='Lock now').first.dispatch_event('click'); await pg.wait_for_timeout(400)
                await check('locked-pane')
                await pg.get_by_label('Passcode').fill('nope nope'); await pg.get_by_role('button', name='Unlock', exact=True).click(); await pg.wait_for_timeout(1500); await check('locked-pane-error')
                em = f'axe45{theme}{name}{int(time.time())}@example.com'; await pg.goto(U + '#/'); await pg.wait_for_timeout(500)
                await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300); await pg.get_by_role('button', name='Set up sync').click(); await pg.wait_for_timeout(300)
                await pg.get_by_label('Email').fill(em); await pg.get_by_label('Password').fill('correct horse battery'); await pg.get_by_role('button', name='Create account and sync').click(); await pg.wait_for_timeout(1800)
                await check('security-off')
                await pg.get_by_role('button', name='Add an authenticator app').click(); await pg.wait_for_timeout(600); await check('totp-setup')
                sec = (await pg.locator('#totp-secret').inner_text()).strip()
                await pg.get_by_label('6-digit code').fill('000000'); await pg.get_by_role('button', name='Turn on two-step').click(); await pg.wait_for_timeout(600); await check('totp-setup-error')
                await pg.get_by_label('6-digit code').fill(totp(sec)); await pg.get_by_role('button', name='Turn on two-step').click(); await pg.wait_for_selector('#recovery-codes', timeout=10000); await check('recovery-codes')
                await pg.get_by_label('I have saved my recovery codes').check(); await pg.get_by_role('button', name='Done with recovery codes').click(); await pg.wait_for_timeout(300); await check('security-on')
                await pg.get_by_role('button', name='Sign out', exact=True).click(); await pg.wait_for_timeout(600)
                await pg.get_by_role('radio', name='I have an account').click(); await pg.get_by_label('Email').fill(em); await pg.get_by_label('Password').fill('correct horse battery'); await pg.get_by_role('button', name='Sign in and sync').click(); await pg.wait_for_timeout(1000); await check('second-step')
                await pg.get_by_role('button', name='Use a recovery code').click(); await pg.wait_for_timeout(200); await check('second-step-recovery')
                await ctx.close()
        await b.close()
    print(f'{total} screens, {bad} with violations'); sys.exit(1 if bad else 0)
try: asyncio.run(main())
finally: srv.kill()
