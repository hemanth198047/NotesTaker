import asyncio, json, os
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
async def main():
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}, bypass_csp=True); pg = await ctx.new_page()
                await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(800)
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                await pg.add_script_tag(content=AX)
                async def check(step):
                    nonlocal bad, total
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                await pg.locator('.title-input').fill('Audit'); await pg.locator('.prose').click()
                await pg.keyboard.type('# Heading'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Body text with $x^2$ inline'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(700)
                await pg.keyboard.type('/'); await pg.wait_for_timeout(300); await check('slash-menu')
                await pg.keyboard.type('table'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); await check('table-and-tools')
                await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('/display'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
                await pg.locator('#latex-src').fill('\\frac{1}{3}'); await pg.wait_for_timeout(600); await check('math-dialog')
                await pg.get_by_role('button', name='Save').click(); await pg.wait_for_timeout(500)
                await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('/collaps'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300); await check('collapsible')
                await pg.keyboard.press('Control+f'); await pg.wait_for_timeout(300); await pg.locator('.find-input').fill('body'); await pg.wait_for_timeout(300); await check('find-bar')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Outline', exact=True).click(); await pg.wait_for_timeout(500); await check('outline')
                if name == 'phone': await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.get_by_role('button', name='Settings').first.click() if name == 'desktop' else await pg.evaluate("window.location.hash='#/all'")
                await pg.wait_for_timeout(300)
                if name == 'desktop': await check('settings-reading')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
