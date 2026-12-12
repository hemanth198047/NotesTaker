"""Stage 7: the AI assistant, against a fake provider. Starts its own server on 4180 (AI key and provider set by environment) and a fake provider on 4199. npm run build first."""
import asyncio, json, os, subprocess, sys, time, threading, atexit
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4180/'
DB = f'/tmp/e2e-ai-{os.getpid()}.sqlite'
res = []; got = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers['content-length'])))
        got.append((self.headers.get('authorization'), b))
        sysm, user = b['messages'][0]['content'], b['messages'][1]['content']
        if 'study flashcards' in sysm: out = '{"cards":[{"q":"What is osmosis?","a":"Water moving across a membrane"},{"q":"What is diffusion?","a":"Spreading of particles"}]}'
        elif 'Suggest up to 5' in sysm: out = '{"tags":["biology","exam-1"]}'
        elif 'Cite the passages' in sysm: out = 'Osmosis is covered in your note [1].'
        else: out = 'SUMMARY: ' + user[:30].replace('\n', ' ')
        r = json.dumps({'choices': [{'message': {'content': out}}]}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(r)
prov = HTTPServer(('127.0.0.1', 4199), H); threading.Thread(target=prov.serve_forever, daemon=True).start()
srv = None
def start_server(key=True):
    global srv
    env = dict(os.environ, SYNC_DB=DB, PORT='4180')
    if key: env.update(AI_API_KEY='sk-test-key', AI_PROVIDER='openai', AI_BASE_URL='http://127.0.0.1:4199', AI_MODEL='fake')
    srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import urllib.request
    for _ in range(50):
        try: urllib.request.urlopen(URL + 'api/health', timeout=1); return
        except Exception: time.sleep(0.1)
    raise RuntimeError('server did not start')
atexit.register(lambda: srv and srv.kill())
async def new_note(pg, title, body=''):
    await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
    if body: await pg.keyboard.type(body)
    await pg.wait_for_timeout(900)
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(400)
async def sign_up(pg, email):
    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
    await pg.get_by_role('button', name='Set up sync').click(); await pg.wait_for_timeout(300)
    await pg.get_by_role('radio', name='Create an account').click(); await pg.get_by_label('Email').fill(email); await pg.get_by_label('Password').fill('correct horse battery')
    await pg.get_by_role('button', name='Create account and sync').click(); await pg.wait_for_timeout(2500)
    for _ in range(3): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)

AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' ; ')))"
async def axe(pg, name):
    bad = []
    for theme in ['light', 'dark']:
        await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'"); await pg.wait_for_timeout(500)
        if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
        bad += [f'{theme}: {v}' for v in await pg.evaluate(RUN)]
    ok(f'accessibility: {name}', not bad)
    if bad: print(bad)
    await pg.evaluate("document.documentElement.dataset.theme='light'")

async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 860}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text else None)
        await pg.goto(URL); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await new_note(pg, 'Cells', 'Osmosis is the movement of water across a membrane.')
        await menu(pg, 'AI assistant'); d = pg.get_by_role('dialog')
        ok('signed out, the assistant asks to sign in and sends nothing', await d.get_by_role('button', name='Open Sync').count() == 1 and not got)
        await pg.keyboard.press('Escape'); await sign_up(pg, f'ai{os.getpid()}@example.com')
        await menu(pg, 'AI assistant'); d = pg.get_by_role('dialog')
        ok('signed in, it shows what will be sent before anything is', await d.get_by_text('What will be sent').count() == 1 and 'Osmosis is the movement' in await d.get_by_label('Text to be sent').inner_text() and not got)
        ok('the first use needs an explicit agreement', await d.get_by_role('button', name='Go').is_disabled())
        await d.get_by_label('I understand this text leaves my device').check()
        await d.get_by_role('button', name='Go').click(); await pg.wait_for_timeout(1200)
        ok('a summary comes back as a suggestion', 'SUMMARY:' in await d.locator('.ai-out').inner_text() and 'AI can be wrong' in await d.inner_text())
        ok('the provider got the key, and the browser never did', got and got[0][0] == 'Bearer sk-test-key' and 'sk-test-key' not in await pg.content())
        await axe(pg, 'consent and result')
        await d.get_by_role('button', name='Add to the note').click(); await pg.wait_for_timeout(700)
        ok('"Add to the note" appends it', 'SUMMARY:' in await pg.locator('.prose').inner_text() and 'Osmosis is the movement' in await pg.locator('.prose').inner_text())
        await menu(pg, 'AI assistant'); d = pg.get_by_role('dialog')
        ok('consent is remembered', await d.get_by_label('I understand this text leaves my device').count() == 0)
        await d.get_by_role('tab', name='Flashcards').click(); await d.get_by_role('button', name='Go').click(); await pg.wait_for_timeout(1000)
        ok('flashcards are offered one by one', await d.get_by_role('list', name='Suggested cards').locator('li').count() == 2)
        await axe(pg, 'suggested cards')
        await d.get_by_role('list', name='Suggested cards').locator('input').nth(1).uncheck()
        await d.get_by_role('button', name='Add 1 to the note').click(); await pg.wait_for_timeout(700)
        txt = await pg.locator('.prose').inner_text()
        ok('only the kept card is added, in the card format', 'What is osmosis? :: Water moving across a membrane' in txt and 'diffusion' not in txt)
        await menu(pg, 'AI assistant'); d = pg.get_by_role('dialog'); await d.get_by_role('tab', name='Tags').click(); await d.get_by_role('button', name='Go').click(); await pg.wait_for_timeout(1000)
        await axe(pg, 'suggested tags')
        await d.get_by_role('group', name='Suggested tags').get_by_label('exam-1').uncheck(); await d.get_by_role('button', name='Add selected').click(); await pg.wait_for_timeout(700)
        tags = await pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => res(q.result.map(n => n.tags)); }; })""")
        ok('tags are stored as chosen', ['biology'] in tags and all('exam-1' not in t for t in tags))
        await pg.keyboard.press('Escape')
        # selection is what gets sent
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+a')
        n0 = len(got); await menu(pg, 'AI assistant'); d = pg.get_by_role('dialog')
        ok('with text selected, only that is offered', await d.get_by_text('the selected text').count() >= 1)
        await pg.keyboard.press('Escape')
        # ask your notes
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        await pg.locator('.set-row', has_text='AI assistant').get_by_role('button', name='Open').click(); await pg.wait_for_timeout(300); d = pg.get_by_role('dialog')
        ok('from Settings it opens on "Ask your notes", with no note tabs', await d.get_by_role('tab').count() == 1 and await d.get_by_label('Question').count() == 1)
        await d.get_by_label('Question').fill('osmosis'); await pg.wait_for_timeout(200)
        ok('it lists the notes whose passages would be sent', await d.get_by_text('1 matching note').count() == 1)
        await d.get_by_role('button', name='Ask').click(); await pg.wait_for_timeout(1000)
        ok('the answer cites the note and links to it', 'Osmosis is covered' in await d.locator('.ai-out').inner_text() and await d.get_by_role('button', name='Cells').count() == 1)
        await axe(pg, 'ask your notes with an answer')
        await d.get_by_label('Question').fill('zzzqqq'); await d.get_by_role('button', name='Ask').click(); await pg.wait_for_timeout(300)
        ok('a question matching nothing sends nothing', 'nothing to look in' in await d.get_by_role('alert').inner_text())
        await pg.keyboard.press('Escape')
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    srv.kill(); srv.wait()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
