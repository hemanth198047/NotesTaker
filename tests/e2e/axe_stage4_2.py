import asyncio, json, os, sys
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
U = 'http://localhost:4173/'
async def main():
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}); pg = await ctx.new_page()
                await pg.goto(U); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                async def check(step):
                    nonlocal bad, total
                    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                for t in ['Cells', 'Energy']:
                    await pg.goto(U + '#/new'); await pg.wait_for_timeout(700)
                    await pg.locator('.title-input').fill(t); await pg.locator('.prose').click(); await pg.keyboard.type(t + ' body text'); await pg.wait_for_timeout(700)
                await pg.goto(U + '#/canvas'); await pg.wait_for_timeout(600); await check('list-empty')
                await pg.get_by_role('button', name='Create a canvas').click(); await pg.wait_for_timeout(600); await check('editor-empty')
                for t in ['Cells', 'Energy']:
                    await pg.locator('.cv-add summary').click(); await pg.wait_for_timeout(150)
                    await pg.locator('.cv-add-box').get_by_role('button', name=t, exact=True).click(); await pg.wait_for_timeout(300)
                    await check('add-picker-open') if t == 'Cells' else None
                    await pg.locator('.cv-add summary').click()
                await pg.get_by_role('button', name='Add text card').click(); await pg.wait_for_timeout(300)
                await pg.get_by_label('Text card', exact=True).fill('Both use membranes'); await pg.get_by_label('Text card', exact=True).blur(); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Fit all').click(); await pg.wait_for_timeout(300)
                await pg.locator('.cv-card', has_text='Cells').focus(); await pg.wait_for_timeout(200)
                await pg.get_by_label('Connect “Cells” to').select_option(label='Energy'); await pg.wait_for_timeout(300)
                await check('editor-cards-and-arrow')
                await pg.get_by_role('button', name='Delete canvas').click(); await pg.wait_for_timeout(300); await check('delete-confirm')
                await ctx.close()
        await b.close()
    print(f'{total} screens, {bad} with violations'); sys.exit(1 if bad else 0)
asyncio.run(main())
