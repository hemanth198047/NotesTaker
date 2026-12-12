"""Batch D: comments and mentions, live co-editing (block merge, presence), class invitations, handout copies. Own server on 4180 (npm run build first)."""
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
        async def ctx(): return await b.new_context(viewport={'width': 1400, 'height': 900})
        A = await blank(await ctx()); B = await blank(await ctx()); C = await blank(await ctx())
        for pg in (A, B, C): pg.on('pageerror', lambda e: errs.append(str(e)))
        pid = os.getpid(); ea, eb, ec = f'a{pid}@example.com', f'b{pid}@example.com', f'c{pid}@example.com'
        ok('three people signed in', all([await sign_in(A, 'register', ea, PW), await sign_in(B, 'register', eb, PW), await sign_in(C, 'register', ec, PW)]))
        await A.get_by_role('button', name='New notebook').click(); await A.wait_for_timeout(300)
        await A.locator('.dialog input').first.fill('Class'); await A.get_by_role('button', name='Create').click(); await A.wait_for_timeout(500)
        await A.locator('.nav-link', has_text='Class').click(); await A.wait_for_timeout(400)
        await new_note(A, 'Lesson', ''); await A.wait_for_timeout(1500); await A.get_by_label('Note body').click(); await A.keyboard.type('Alpha line'); await A.keyboard.press('Enter'); await A.keyboard.type('Beta line'); await A.wait_for_timeout(1200)
        await A.get_by_role('button', name='Options for Class').click(); await A.get_by_role('menuitem', name='Share with people…').click(); await A.wait_for_timeout(400)
        await A.get_by_role('button', name='Share this notebook').click(); await until(A, "() => !!document.querySelector('#inv-role')", 20000)
        # H07 class links
        await A.locator('#inv-role').select_option('edit'); await A.get_by_role('button', name='Create invite link').click()
        await A.locator('#inv-link').wait_for(timeout=10000); edit_link = await A.locator('#inv-link').input_value()
        await A.locator('#inv-role').select_option('view')
        await A.locator('summary', has_text='Invite a whole class').click(); await A.locator('#class-names').fill('Ada\nGrace\nLinus'); await A.get_by_role('button', name='Make 3 links').click(); await A.wait_for_timeout(1000)
        lines = (await A.get_by_label('Names and links').input_value()).split('\n')
        ok('one link per student, each with their name', len(lines) == 3 and lines[0].startswith('Ada\t') and all('/#/join/' in l for l in lines) and len({l.split('\t')[1] for l in lines}) == 3)
        await axe(A, 'share notebook with class links')
        student_link = lines[0].split('\t')[1]
        await close_dialogs(A)
        await B.goto(edit_link); await B.wait_for_timeout(300); await B.reload(); await B.wait_for_timeout(1800); await B.get_by_role('button', name='Join', exact=True).click()
        await until(B, "() => [...document.querySelectorAll('.nav-link')].some(e => e.textContent.includes('Class'))", 25000)
        await C.goto(student_link); await C.wait_for_timeout(300); await C.reload(); await C.wait_for_timeout(1800); await C.get_by_role('button', name='Join', exact=True).click()
        await until(C, "() => [...document.querySelectorAll('.nav-link')].some(e => e.textContent.includes('Class'))", 25000)
        ok('a student joined with their own link', await C.locator('.nav-link', has_text='Class').count() == 1)
        # reuse of the same link fails
        D = await blank(await ctx()); await sign_in(D, 'register', f'd{pid}@example.com', PW)
        await D.goto(student_link); await D.wait_for_timeout(300); await D.reload(); await D.wait_for_timeout(1800)
        await D.get_by_role('button', name='Join', exact=True).click(); await D.wait_for_timeout(1500)
        ok('a student link cannot be used twice', await D.locator('.nav-link', has_text='Class').count() == 0)

        # H02 block merge: A edits paragraph 1, B edits paragraph 2, both sync
        await B.locator('.nav-link', has_text='Class').click(); await B.wait_for_timeout(500); await open_note(B, 'Lesson')
        await A.goto(URL + '#/all'); await A.wait_for_timeout(500); await A.locator('.nav-link', has_text='Class').click(); await A.wait_for_timeout(400); await open_note(A, 'Lesson')
        await B.locator('.prose').click(); await B.keyboard.press('Control+End'); await B.keyboard.type(' BETA-EDIT'); await B.wait_for_timeout(1200)
        await A.locator('.prose').click(); await A.keyboard.press('Control+End'); await A.keyboard.press('ArrowUp'); await A.keyboard.press('ArrowUp'); await A.keyboard.press('End'); await A.keyboard.type(' ALPHA-EDIT'); await A.wait_for_timeout(1200)
        await sync(B); await sync(A); await A.wait_for_timeout(1000)
        body = await A.locator('.prose').inner_text()
        ok('edits to different paragraphs are both kept', 'ALPHA-EDIT' in body and 'BETA-EDIT' in body)
        ok('no conflict copy was made', 'conflict copy' not in await A.locator('body').inner_text() and not any('conflict' in t for t in await titles(A)))
        await sync(B); await B.wait_for_timeout(800)
        ok('the other person sees the combined text', 'ALPHA-EDIT' in await B.locator('.prose').inner_text())

        # H02 presence
        ok('each person is told the other has the note open', await until(A, "() => /(other person has this note open|editing this note with you)/.test(document.body.innerText)", 20000) and await until(B, "() => /(other person has this note open|editing this note with you)/.test(document.body.innerText)", 20000))

        # H03 comments
        await menu(B, 'Comments'); d = B.get_by_role('dialog')
        await d.get_by_label('About').select_option(index=2); await d.get_by_label('New comment').fill(f'Please check this @a{pid} soon')
        await d.get_by_role('button', name='Add comment').click(); await B.wait_for_timeout(500)
        ok('the comment is listed with the mention highlighted', await d.locator('.cm mark.mention').count() == 1 and 'Please check this' in await d.inner_text())
        await axe(B, 'comments dialog')
        await close_dialogs(B); await sync(B); await sync(A); await A.wait_for_timeout(800)
        await menu(A, 'Comments'); da = A.get_by_role('dialog')
        ok('the owner receives the comment, and the mention is marked as theirs', await da.locator('.cm mark.mention.me').count() == 1 and 'Please check' in await da.inner_text())
        await da.get_by_role('button', name='Resolve').click(); await A.wait_for_timeout(400)
        ok('resolving hides it from the open list', 'No comments yet' in await da.inner_text() and '0 open, 1 resolved' in await da.inner_text())
        await da.get_by_label('Show resolved').check(); ok('resolved comments can be shown again', await da.locator('.cm.done').count() == 1)
        await da.get_by_role('button', name='Reopen').click(); await A.wait_for_timeout(300)
        await da.get_by_role('button', name='Delete').click(); await A.wait_for_timeout(300)
        ok('a comment can be deleted', 'No comments yet' in await da.inner_text())
        await close_dialogs(A); await sync(A); await sync(B)
        await menu(B, 'Comments'); ok('a deleted comment stays deleted for the other person', 'No comments yet' in await B.get_by_role('dialog').inner_text()); await close_dialogs(B)

        # H07 student copy
        await C.locator('.nav-link', has_text='Class').click(); await C.wait_for_timeout(500); await open_note(C, 'Lesson')
        ok('a student with read access can read the page', 'ALPHA-EDIT' in await C.locator('.prose').inner_text())
        await C.get_by_role('button', name='Make my own copy').click(); await C.wait_for_timeout(900)
        ok('the copy is editable and outside the shared notebook', await C.locator('.prose').get_attribute('contenteditable') == 'true')
        await type_end(C, ' MY-NOTES')
        ok('the student can write in their copy', 'MY-NOTES' in await C.locator('.prose').inner_text())
        await sync(C); await sync(A)
        ok('the student copy did not reach the teacher', not any('MY-NOTES' in t for t in await texts(A)))
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    stop_server()
    bad = [n for n, c in res if not c]; print(f'\n{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
