import asyncio, json, os, sys
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
SHOTS = os.environ.get('SHOTS')
async def main():
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}); pg = await ctx.new_page()
                await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                async def check(step):
                    nonlocal bad, total
                    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                    if SHOTS: await pg.screenshot(path=f'{SHOTS}/{theme}-{name}-{step}.png')
                async def note(title, body=''):
                    await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
                    if body: await pg.keyboard.type(body)
                    await pg.wait_for_timeout(700)
                await pg.goto('http://localhost:4173/#/database'); await pg.wait_for_timeout(600); await check('table-empty')
                await note('Source', 'First fact'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Second fact'); await pg.wait_for_timeout(600)
                await note('Essay', 'Draft')
                await pg.get_by_role('button', name='Add properties (status, due date, course…)').click(); await pg.wait_for_timeout(300); await check('properties-dialog-empty')
                d = pg.get_by_role('dialog')
                await d.get_by_label('Name', exact=True).fill('Status'); await d.get_by_label('Type').select_option('select'); await d.get_by_label('Choices, one per line').fill('To do\nDoing\nDone'); await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
                await d.get_by_label('Name', exact=True).fill('Points'); await d.get_by_label('Type').select_option('number'); await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
                await d.get_by_label('Name', exact=True).fill('Topics'); await d.get_by_label('Type').select_option('multi'); await d.get_by_label('Choices, one per line').fill('bio\nchem'); await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
                await d.get_by_label('Name', exact=True).fill('Due'); await d.get_by_label('Type').select_option('date'); await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
                await check('properties-dialog'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
                pan = pg.locator('.prop-panel'); await pan.locator('summary').click(); await pan.get_by_label('Status').select_option('Doing'); await pg.wait_for_timeout(500); await check('editor-properties')
                await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('/'); await pg.wait_for_timeout(300); await pg.keyboard.type('embed'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); await check('embed-dialog-notes')
                await pg.get_by_role('dialog').get_by_role('button', name='Source').click(); await pg.wait_for_timeout(300); await check('embed-dialog-blocks')
                await pg.get_by_role('dialog').get_by_role('button', name='Second fact').click(); await pg.wait_for_timeout(600); await check('editor-embed')
                await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('/'); await pg.wait_for_timeout(300); await pg.keyboard.type('query'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); await check('query-edit')
                q = pg.locator('.query-node'); await q.get_by_label('Query').fill('Status=Doing'); await q.get_by_label('Query').press('Enter'); await pg.wait_for_timeout(500); await check('query-results')
                await pg.goto('http://localhost:4173/#/database'); await pg.wait_for_timeout(700)
                await pg.get_by_role('tab', name='Table').click(); await pg.wait_for_timeout(300); await check('table')
                await pg.get_by_role('tab', name='Board').click(); await pg.wait_for_timeout(300); await check('board-choose')
                await pg.get_by_label('Columns by').select_option(label='Status'); await pg.wait_for_timeout(300); await check('board')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
