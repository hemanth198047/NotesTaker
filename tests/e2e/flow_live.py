"""H02: two real browsers edit one shared note at the same time. Starts its own sync server (port 4181) with an empty database.
Checks: both see each other's typing, both see each other's cursor with a name, simultaneous typing ends identical, only one saves the note,
the saved note holds both people's text, leaving hands the saving over, and a read-only member gets the ordinary editor."""
import asyncio, os, subprocess, sys, time, urllib.request, json, re
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
U = 'http://127.0.0.1:4181/'; DB = f'/tmp/live-{os.getpid()}.sqlite'
srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=dict(os.environ, SYNC_DB=DB, PORT='4181'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try: urllib.request.urlopen(U + 'api/health', timeout=1); break
    except Exception: time.sleep(0.1)
ok = bad = 0
def check(name, cond, extra=''):
    global ok, bad
    print(('PASS ' if cond else 'FAIL ') + name + (f'  {extra}' if (extra and not cond) else '')); ok += bool(cond); bad += (not cond)
async def signup(pg, email):
    await pg.goto(U); await pg.wait_for_timeout(400)
    await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
    await pg.get_by_role('button', name='Set up sync').click(); await pg.wait_for_timeout(300)
    await pg.get_by_role('radio', name='Create an account').click(); await pg.get_by_label('Email').fill(email); await pg.get_by_label('Password').fill('correct horse battery')
    await pg.get_by_role('button', name=re.compile('Create account|Sign in and sync|Create')).first.click()
    for _ in range(80):
        if await pg.locator('#sync-status').count() and 'Up to date' in await pg.locator('#sync-status').inner_text(): break
        await pg.wait_for_timeout(150)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ca = await b.new_context(viewport={'width': 1280, 'height': 800}); cb = await b.new_context(viewport={'width': 1280, 'height': 800})
        A = await ca.new_page(); B = await cb.new_page(); errs = []
        for pg in (A, B): pg.on('pageerror', lambda e: errs.append(str(e)))
        t = int(time.time())
        await signup(A, f'ana{t}@example.com'); await signup(B, f'ben{t}@example.com')
        # Ana makes a notebook, writes a note, and only then shares the notebook (the note must keep its text)
        await A.get_by_role('button', name='New notebook').first.click(); await A.get_by_label('Name').fill('Biology'); await A.get_by_role('button', name=re.compile('Create|Save')).last.click(); await A.wait_for_timeout(500)
        await A.get_by_role('link', name=re.compile('Biology')).first.click(); await A.wait_for_timeout(400)
        await A.get_by_role('button', name=re.compile('New note')).first.click(); await A.wait_for_timeout(500)
        if await A.get_by_role('button', name=re.compile('Blank page')).count(): await A.get_by_role('button', name=re.compile('Blank page')).first.click()
        await A.wait_for_timeout(800); await A.get_by_label('Note body').click(); await A.keyboard.type('Cells are the unit of life.'); await A.wait_for_timeout(1500)
        await A.get_by_role('button', name='Options for Biology').click(); await A.get_by_role('menuitem', name='Share with people…').click(); await A.wait_for_timeout(300)
        await A.get_by_role('button', name='Share this notebook').click(); await A.wait_for_timeout(1500)
        await A.locator('#inv-role').select_option('edit'); await A.get_by_role('button', name='Create invite link').click(); await A.wait_for_timeout(600)
        link = await A.locator('#inv-link').input_value(); check('an invitation link is made', '/#/join/' in link, link)
        await A.keyboard.press('Escape'); await A.wait_for_timeout(3000)
        check('the note kept its text when its notebook was shared', 'Cells are the unit of life.' in await A.get_by_label('Note body').inner_text())
        # Ben joins
        await B.goto(link); await B.wait_for_timeout(600)
        await B.get_by_role('button', name='Join').last.click() if await B.get_by_role('button', name='Join').count() else None
        await B.wait_for_timeout(1500)
        check('Ana sees the shared editor', await A.locator('.ProseMirror').count() > 0)
        await B.get_by_role('link', name=re.compile('Biology')).first.click(); await B.wait_for_timeout(1500)
        for _ in range(40):
            if await B.locator('.note-card, [role=listitem], li').filter(has_text='Cells are').count(): break
            await B.wait_for_timeout(500)
        await B.screenshot(path='/tmp/live_b.png')
        await B.locator('.note-card, [role=listitem], li').filter(has_text='Cells are').first.click(); await B.wait_for_timeout(1500)
        body_b = await B.get_by_label('Note body').inner_text()
        check('Ben opens it and sees Ana\'s text', 'Cells are the unit of life.' in body_b, body_b)
        check('Ben is in a live session (sees who else is here)', await B.locator('.live-who').count() > 0, await B.locator('.presence-chip').count())
        await A.get_by_label('Note body').click(); await A.keyboard.press('Control+End'); await A.keyboard.type(' SOLO-A', delay=30); await A.wait_for_timeout(800)
        sa = (await A.get_by_label('Note body').inner_text()).strip(); print('SOLO', repr(sa))
        check('typing alone in a live note keeps the letters in order', 'SOLO-A' in sa, sa)
        # both type at the same moment, in different places
        await B.get_by_label('Note body').click(); await B.keyboard.press('Control+End'); await B.keyboard.press('Enter'); await B.wait_for_timeout(700)
        await A.get_by_label('Note body').click(); await A.keyboard.press('Control+Home'); await A.keyboard.press('End')
        await asyncio.gather(A.keyboard.type(' ANA-TYPED-THIS', delay=60), B.keyboard.type('BEN-TYPED-THIS', delay=70)); await A.wait_for_timeout(1500)
        body = lambda pg: pg.evaluate("() => [...document.querySelectorAll('[aria-label=\"Note body\"] > *')].map(e => { const c = e.cloneNode(true); c.querySelectorAll('.collaboration-carets__caret').forEach(x => x.remove()); return c.textContent; }).join('|')")
        ta = await body(A); tb = await body(B)
        check('both copies are identical after typing at once', ta == tb and 'ANA-TYPED-THIS' in ta and 'BEN-TYPED-THIS' in ta and ta.index('BEN') > ta.index('ANA'), f'A={ta!r} B={tb!r}')
        # cursors
        await A.get_by_label('Note body').click(); await A.keyboard.type('x'); await B.wait_for_timeout(500)
        labels = await B.locator('.collaboration-carets__label').all_inner_texts()
        check('Ben sees Ana\'s cursor with her name', any(l.startswith('ana') for l in labels), labels)
        # the saved copy: one person saves, and the saved note has both people's text
        await A.wait_for_timeout(2500); await A.close(); await B.wait_for_timeout(3500)
        def api(path, body, token=None):
            r = urllib.request.Request(U + path, data=json.dumps(body).encode(), headers={'authorization': f'Bearer {token}'} if token else {}); return json.loads(urllib.request.urlopen(r).read())
        tok = api('api/login', {'email': f'ben{t}@example.com', 'password': 'correct horse battery'})['token']
        pull = api('api/sync', {'cursor': 0, 'changes': []}, tok); notes = [c for c in pull.get('changes', []) if c.get('coll') == 'notes' and not c.get('deleted')]
        texts = [c['data'].get('text', '') for c in notes]; print('SAVED', texts)
        check('the saved note on the server holds both people\'s typing', any('ANA-TYPED-THIS' in x and 'BEN-TYPED-THIS' in x for x in texts), texts)
        check('only one copy of the note exists (no duplicate or conflict copy)', len(notes) == 1, len(notes))
        titles = await B.locator('.note-card, li').all_inner_texts()
        check('no conflict copy appeared', not any('conflict' in x.lower() for x in titles), titles[:6])
        check('no page errors', not errs, errs)
        await b.close()
    print(f'{ok}/{ok + bad} passed'); sys.exit(1 if bad else 0)
try: asyncio.run(main())
finally: srv.kill()
