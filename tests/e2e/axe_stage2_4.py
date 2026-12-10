import asyncio, json, os, datetime
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
d = lambda n: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
async def main():
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}, bypass_csp=True); pg = await ctx.new_page()
                await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                await pg.add_script_tag(content=AX)
                async def check(step):
                    nonlocal bad, total
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Plan'); await pg.locator('.prose').click()
                await pg.keyboard.type(f'- [ ] Overdue thing due:{d(-2)}'); await pg.keyboard.press('Enter'); await pg.keyboard.type(f'Today thing due:{d(0)} repeat:weekly'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Undated thing'); await pg.wait_for_timeout(1000)
                await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Extra line for history'); await pg.wait_for_timeout(1000)
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Version history…').click(); await pg.wait_for_timeout(500); await check('history-dialog')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.goto('http://localhost:4173/#/tasks'); await pg.wait_for_timeout(500); await check('tasks-view')
                await pg.get_by_role('button', name=__import__('re').compile('Show')).click() if await pg.get_by_role('button', name=__import__('re').compile('Show \\d+ completed')).count() else None
                if name == 'desktop':
                    await pg.screenshot(path=f'screenshots/desktop-tasks-{theme}.png')
                    await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(600)
                    await pg.locator('.title-input').fill('Second pane note'); await pg.locator('.prose').click(); await pg.keyboard.type('Beside text'); await pg.wait_for_timeout(900)
                    await pg.locator('.row .row-title-text', has_text='Plan').first.click(); await pg.wait_for_timeout(500)
                    await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Open another note beside this one').click(); await pg.wait_for_timeout(400); await check('pick-beside-dialog')
                    await pg.locator('.pick-item', has_text='Second pane note').click(); await pg.wait_for_timeout(700); await check('split-view')
                    await pg.screenshot(path=f'screenshots/desktop-split-{theme}.png')
                    await pg.get_by_role('button', name='Exit side by side view').click(); await pg.wait_for_timeout(300)
                await pg.goto('http://localhost:4173/#/library' if name == 'phone' else 'http://localhost:4173/#/all'); await pg.wait_for_timeout(300)
                await pg.locator('.sidebar .nav-today').click(); await pg.wait_for_timeout(700); await check('daily-note')
                if name == 'phone': await pg.goto('http://localhost:4173/#/library'); await pg.wait_for_timeout(300); await pg.locator('.tabbar button', has_text='Settings').click()
                else: await pg.get_by_role('button', name='Settings').first.click()
                await pg.wait_for_timeout(500); await check('settings-history')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
