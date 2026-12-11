"""Batch F: every screen in an empty and a filled app, at phone and desktop width, light and dark: no errors, a real message instead of a blank,
accessibility (axe incl. WCAG 2.2 target size), offline banner, reduced motion, install offer, crash screen, right-to-left. Preview server on 4173 (npm run build first)."""
import asyncio, json, os, re
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4173/'
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' ; ')))"
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
VIEWS = ['all', 'inbox', 'favorites', 'archive', 'trash', 'library', 'tasks', 'calendar', 'courses', 'database', 'canvas', 'search/zzzz', 'smart/none', 'notebook/none', 'tag/none']
BAD_TEXT = [r'\bundefined\b', r'\bNaN\b', r'\[object']
async def axe(pg, label, themes=('light', 'dark')):
    bad = []
    for th in themes:
        await pg.evaluate(f"document.documentElement.dataset.theme='{th}'"); await pg.wait_for_timeout(250)
        if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
        bad += [f'{th}: {v}' for v in await pg.evaluate(RUN)]
    ok(f'accessibility: {label}', not bad)
    if bad: print('   ', sorted(set(bad))[:6])

async def part2(b):
    # ---- offline banner and working offline
    ctx = await b.new_context(viewport={'width': 1400, 'height': 900}); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(500); await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(700)
    await ctx.set_offline(True); await pg.evaluate("window.dispatchEvent(new Event('offline'))"); await pg.wait_for_timeout(400)
    ok('offline: a banner says so', "You're offline" in await pg.locator('.banners').inner_text())
    await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(400); await pg.locator('.title-input').fill('Written offline'); await pg.wait_for_timeout(700)
    ok('offline: a note can still be made', await pg.locator('.row', has_text='Written offline').count() == 1)
    await axe(pg, 'offline banner'); await ctx.set_offline(False); await pg.evaluate("window.dispatchEvent(new Event('online'))"); await pg.wait_for_timeout(400)
    ok('back online: the banner goes', "You're offline" not in await pg.locator('.banners').inner_text())
    # ---- install offer
    await pg.evaluate("""() => { const e = new Event('beforeinstallprompt', {cancelable: true}); e.prompt = async () => {}; e.userChoice = Promise.resolve({outcome: 'dismissed'}); window.dispatchEvent(e); }"""); await pg.wait_for_timeout(400)
    ok('install: the offer appears when the browser allows installing', await pg.get_by_role('region', name='Install the app').count() == 1)
    await axe(pg, 'install offer')
    await pg.get_by_role('region', name='Install the app').get_by_role('button', name='Not now').click(); await pg.wait_for_timeout(300)
    ok('install: Not now hides it', await pg.get_by_role('region', name='Install the app').count() == 0)
    await pg.reload(); await pg.wait_for_timeout(600); await pg.evaluate("""() => { const e = new Event('beforeinstallprompt', {cancelable: true}); e.prompt = async () => {}; e.userChoice = Promise.resolve({outcome: 'dismissed'}); window.dispatchEvent(e); }"""); await pg.wait_for_timeout(300)
    ok('install: and it stays hidden', await pg.get_by_role('region', name='Install the app').count() == 0)
    ok('offline and install: no page errors', not errs); await ctx.close()
    # ---- reduced motion
    ctx = await b.new_context(viewport={'width': 1400, 'height': 900}, reduced_motion='reduce'); pg = await ctx.new_page()
    await pg.goto(URL); await pg.wait_for_timeout(500); await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(500)
    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(600)
    slow = await pg.evaluate("""() => [...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e); const d = parseFloat(s.animationDuration) * (s.animationDuration.endsWith('ms') ? 1 : 1000); const t = parseFloat(s.transitionDuration) * (s.transitionDuration.endsWith('ms') ? 1 : 1000); return d > 10 || t > 10; }).length""")
    ok('reduced motion: no animation or transition longer than a blink', slow == 0); await ctx.close()
    # ---- crash screen: a note with a broken body must not take the app down
    ctx = await b.new_context(viewport={'width': 1400, 'height': 900}); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(500); await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(500)
    await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(400); await pg.locator('.title-input').fill('Healthy'); await pg.wait_for_timeout(500)
    await pg.evaluate("""() => new Promise((res) => { const r = indexedDB.open('marginalia'); r.onsuccess = () => { const db = r.result; const tx = db.transaction('notes', 'readwrite'); const st = tx.objectStore('notes'); const q = st.getAll(); q.onsuccess = () => { const n = q.result[0]; n.title = 'Broken body'; n.doc = {type: 'doc', content: [{type: 'noSuchNodeType', content: [{type: 'text', text: 'x'}]}]}; st.put(n); tx.oncomplete = () => { db.close(); res(); }; }; }; })""")
    await pg.reload(); await pg.wait_for_timeout(1000)
    await pg.locator('.row', has_text='Broken body').first.click(); await pg.wait_for_timeout(800)
    crash = await pg.get_by_text('This part of the screen stopped working').count()
    print('   crash message shown:', crash >= 1); ok('crash: a broken note shows a message, or the editor copes', crash >= 1 or await pg.locator('.prose').count() >= 1)
    ok('crash: the rest of the app (the list) is still there', await pg.locator('.row', has_text='Broken body').count() == 1)
    if crash: await axe(pg, 'crash message')
    await ctx.close()
    # ---- right to left and dates in the chosen language
    ctx = await b.new_context(viewport={'width': 800, 'height': 900}); pg = await ctx.new_page()
    await pg.goto(URL); await pg.wait_for_timeout(500); await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(600)
    await pg.locator('.drawer-open').first.click(); await pg.wait_for_timeout(400); await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('#ui-lang').select_option('ar'); await pg.wait_for_timeout(500); await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await pg.reload(); await pg.wait_for_timeout(900)
    ok('rtl: the page direction follows the language', await pg.evaluate("document.documentElement.dir") == 'rtl')
    ok('rtl: no sideways scrolling on a tablet', await pg.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"))
    box = await pg.evaluate("(() => { const s = document.querySelector('.sidebar'); const r = s.getBoundingClientRect(); return [r.left, r.right]; })()")
    ok('rtl: the closed drawer waits off-screen on the right, not the left', box[0] >= 799)
    await pg.evaluate("document.querySelector('.drawer-open')?.click()"); await pg.wait_for_timeout(500)
    box = await pg.evaluate("(() => { const s = document.querySelector('.sidebar'); const r = s.getBoundingClientRect(); return [r.left, r.right]; })()")
    ok('rtl: the open drawer sits on the right edge', abs(box[1] - 800) <= 1)
    await axe(pg, 'right-to-left drawer'); await ctx.close()
    ctx = await b.new_context(viewport={'width': 1200, 'height': 800}); pg = await ctx.new_page()
    await pg.goto(URL); await pg.wait_for_timeout(500); await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(600)
    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(500); await pg.locator('#ui-lang').select_option('es'); await pg.wait_for_timeout(500)
    await pg.keyboard.press('Escape'); await pg.evaluate("location.hash='#/calendar'"); await pg.wait_for_timeout(700)
    body_txt = (await pg.locator('body').inner_text()).lower()
    ok('spanish: the calendar names the month in Spanish', any(m in body_txt for m in ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']))
    ok('spanish: the menu words are Spanish', 'Nueva nota' in await pg.locator('body').inner_text()); await ctx.close()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for profile in ('empty', 'sample'):
            for wname, (w, h) in {'phone': (390, 844), 'desktop': (1400, 900)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}); pg = await ctx.new_page(); errs = []
                pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text and 'ERR_' not in m.text else None)
                await pg.goto(URL); await pg.wait_for_timeout(500)
                await pg.get_by_role('button', name='Start with a blank slate' if profile == 'empty' else 'Explore with sample notes').click(); await pg.wait_for_timeout(900)
                for v in VIEWS:
                    await pg.evaluate(f"location.hash='#/{v}'"); await pg.wait_for_timeout(450)
                    txt = await pg.locator('body').inner_text()
                    label = f'{profile}/{wname}/{v}'
                    ok(f'{label}: shows something readable and no raw values', len(txt.strip()) > 30 and not any(re.search(w, txt) for w in BAD_TEXT))
                    if wname == 'phone' or v in ('all', 'tasks', 'calendar', 'library', 'database', 'canvas'): await axe(pg, label)
                await pg.evaluate("location.hash='#/all/n/NOSUCHNOTE'"); await pg.wait_for_timeout(500)
                ok(f'{profile}/{wname}: a missing note says so and offers a way back', "couldn't find that note" in await pg.locator('body').inner_text())
                ok(f'{profile}/{wname}: no page errors', not errs)
                if errs: print('   ', errs[:4])
                await ctx.close()
        await part2(b)
        await b.close()
asyncio.run(main())
bad = [n for n, c in res if not c]; print(f'\n{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
