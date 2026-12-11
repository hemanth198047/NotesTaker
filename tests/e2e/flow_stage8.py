"""Stage 8: accent colours, languages and right-to-left, location, citation, calendar file. Own server on 4180 (npm run build first)."""
import asyncio, json, os, subprocess, time, atexit, re
from http.server import BaseHTTPRequestHandler, HTTPServer
import threading
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4180/'; DB = f'/tmp/e2e-s8-{os.getpid()}.sqlite'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        b = json.dumps({'message': {'title': ['Cells and their walls'], 'author': [{'given': 'Ada', 'family': 'Lovelace'}], 'issued': {'date-parts': [[1843]]}, 'container-title': ['Notes Quarterly']}}).encode()
        self.send_response(200); self.send_header('content-type', 'application/json'); self.end_headers(); self.wfile.write(b)
threading.Thread(target=HTTPServer(('127.0.0.1', 4198), H).serve_forever, daemon=True).start()
srv = subprocess.Popen(['node', '--disable-warning=ExperimentalWarning', 'server/index.mjs'], env=dict(os.environ, SYNC_DB=DB, PORT='4180', CROSSREF_BASE='http://127.0.0.1:4198'), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
atexit.register(lambda: srv.kill())
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' ; ')))"
async def axe(pg, name, themes=('light', 'dark')):
    bad = []
    for th in themes:
        await pg.evaluate(f"document.documentElement.dataset.theme='{th}'"); await pg.wait_for_timeout(450)
        if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
        bad += [f'{th}: {v}' for v in await pg.evaluate(RUN)]
    ok(f'accessibility: {name}', not bad)
    if bad: print(bad)
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(400)
async def settings(pg):
    await pg.get_by_role('button', name=re.compile('Settings|Ajustes|الإعدادات')).first.click(); await pg.wait_for_timeout(350)
async def esc(pg):
    for _ in range(3): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(120)
async def main():
    for _ in range(50):
        try:
            import urllib.request; urllib.request.urlopen(URL + 'api/health', timeout=1); break
        except Exception: time.sleep(0.1)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 860}, accept_downloads=True, geolocation={'latitude': 17.385044, 'longitude': 78.486671, 'accuracy': 12.7}, permissions=['geolocation'])
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text and 'status of 400' not in m.text else None)
        await pg.goto(URL); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
        await pg.locator('.title-input').fill('Plan'); await pg.locator('.prose').click(); await pg.keyboard.type('[ ] read chapter due:2026-03-05'); await pg.wait_for_timeout(1000)

        # ---- accent colour
        before = await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
        await settings(pg); d = pg.get_by_role('dialog')
        await d.get_by_role('radio', name='Forest').click(); await pg.wait_for_timeout(300)
        after = await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
        ok('choosing an accent changes the colour of the whole app', before.lower() == '#5b35e8' and after.lower() != before.lower() and await pg.locator('#accent-style').count() == 1)
        await axe(pg, 'settings with the Forest accent')
        await d.get_by_label('Custom colour').fill('300'); await pg.wait_for_timeout(300)
        ok('the slider sets any hue', await pg.evaluate("document.querySelector('#accent-style').textContent.includes('--accent:')"))
        await axe(pg, 'settings with a custom hue')
        await pg.reload(); await pg.wait_for_timeout(900)
        ok('it is remembered', await pg.locator('#accent-style').count() == 1)
        await settings(pg); await pg.get_by_role('dialog').get_by_role('radio', name='Violet').click(); await pg.wait_for_timeout(300)
        ok('Violet puts the original colours back', await pg.locator('#accent-style').count() == 0 and (await pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")).lower() == '#5b35e8')

        # ---- language and right-to-left
        d = pg.get_by_role('dialog'); await d.get_by_label('Language').select_option('es'); await pg.wait_for_timeout(400)
        ok('Spanish: the sidebar and settings change', await pg.get_by_role('link', name=re.compile('Todas las notas')).count() >= 1 and await d.get_by_role('heading', name='Apariencia').count() == 1 and await pg.evaluate("document.documentElement.lang") == 'es')
        ok('and the page stays left to right', await pg.evaluate("document.documentElement.dir") == 'ltr')
        await d.get_by_label('Idioma').select_option('ar'); await pg.wait_for_timeout(500)
        ok('Arabic: the page turns right to left', await pg.evaluate("document.documentElement.dir") == 'rtl' and await pg.evaluate("document.documentElement.lang") == 'ar')
        await esc(pg); await pg.wait_for_timeout(300)
        side = await pg.evaluate("(() => { const s = document.querySelector('.sidebar').getBoundingClientRect(); const l = document.querySelector('.list-pane').getBoundingClientRect(); return [s.left, l.left, document.documentElement.scrollWidth, innerWidth]; })()")
        ok('the sidebar moves to the right side, with no sideways scrolling', side[0] > side[1] and side[2] <= side[3])
        ok('Arabic labels show', await pg.get_by_text('كل الملاحظات').count() >= 1)
        await axe(pg, 'the app in Arabic (right to left)')
        await settings(pg); await pg.get_by_role('dialog').get_by_label('اللغة').select_option('hi'); await pg.wait_for_timeout(400)
        ok('Hindi shows and is left to right', await pg.evaluate("document.documentElement.dir") == 'ltr' and await pg.get_by_text('सभी नोट्स').count() >= 1)
        await pg.get_by_role('dialog').get_by_label('भाषा').select_option('en'); await pg.wait_for_timeout(300); await esc(pg)
        await pg.reload(); await pg.wait_for_timeout(900)
        ok('English again after a reload, remembered', await pg.get_by_role('link', name=re.compile('All notes')).count() >= 1)

        # ---- location
        await pg.locator('.row', has_text='Plan').first.click(); await pg.wait_for_timeout(400)
        await menu(pg, 'Location'); d = pg.get_by_role('dialog')
        await d.get_by_label('Name (optional)').fill('Library'); await d.get_by_role('button', name='Use my current location').click(); await pg.wait_for_timeout(900)
        ok('the position is saved rounded, with the name', await d.get_by_role('link', name='Library').count() == 1 and 'openstreetmap.org/?mlat=17.385&mlon=78.4867' in (await d.get_by_role('link', name='Library').get_attribute('href')))
        await axe(pg, 'location dialog')
        await d.get_by_role('button', name='Remove').click(); await pg.wait_for_timeout(400)
        pl = await pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const q = r.result.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => res(q.result.map(n => !!(n.properties && n.properties.place))); }; })""")
        ok('removing it leaves nothing behind', not any(pl))
        await ctx.clear_permissions(); await menu(pg, 'Location'); d = pg.get_by_role('dialog'); await d.get_by_role('button', name='Use my current location').click(); await pg.wait_for_timeout(900)
        ok('when location is blocked it says how to fix that', await d.get_by_role('alert').count() == 1)
        await esc(pg)

        # ---- calendar file
        await settings(pg); await pg.locator('.set-row', has_text='Import and export').get_by_role('button', name='Open').click(); await pg.wait_for_timeout(300)
        async with pg.expect_download() as dl: await pg.get_by_role('button', name='Download calendar (.ics)').click()
        txt = open(await (await dl.value).path(), newline='').read()
        ok('the calendar file has the task on its date', 'BEGIN:VCALENDAR' in txt and 'DTSTART;VALUE=DATE:20260305' in txt and 'SUMMARY:read chapter' in txt and '\r\n' in txt)
        await esc(pg)

        # ---- citation (needs sync)
        await settings(pg); await pg.get_by_role('button', name='Set up sync').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('radio', name='Create an account').click(); await pg.get_by_label('Email').fill(f's8{os.getpid()}@example.com'); await pg.get_by_label('Password').fill('correct horse battery')
        await pg.get_by_role('button', name='Create account and sync').click(); await pg.wait_for_timeout(2500); await esc(pg)
        await menu(pg, 'Insert citation'); d = pg.get_by_role('dialog')
        await d.get_by_label('DOI').fill('10.1234/abc'); await d.get_by_role('button', name='Look up').click(); await pg.wait_for_timeout(900)
        ok('a DOI becomes a formatted reference', 'Lovelace, A. (1843). Cells and their walls. Notes Quarterly. https://doi.org/10.1234/abc' in await d.locator('.ai-out').inner_text())
        await axe(pg, 'citation dialog')
        await d.get_by_role('button', name='Add to the note').click(); await pg.wait_for_timeout(700)
        ok('and is added to the note', 'Lovelace, A. (1843)' in await pg.locator('.prose').inner_text())
        await menu(pg, 'Insert citation'); d = pg.get_by_role('dialog'); await d.get_by_label('DOI').fill('not a doi'); await d.get_by_role('button', name='Look up').click(); await pg.wait_for_timeout(500)
        ok('a bad DOI is explained', 'does not look like a DOI' in await d.get_by_role('alert').inner_text()); await esc(pg)
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    srv.kill(); srv.wait()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
