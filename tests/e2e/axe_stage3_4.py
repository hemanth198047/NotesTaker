import asyncio, json, os, sys, tempfile
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures34 import photo_of_page
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
SHOTS = os.environ.get('SHOTS')
async def main():
    d = tempfile.mkdtemp(); ph = os.path.join(d, 's.jpg'); photo_of_page(ph, ['ACCESS', 'CHECK'])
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
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Sketches'); await pg.locator('.prose').click(); await pg.keyboard.type('Intro'); await pg.keyboard.press('Enter')
                await pg.get_by_role('button', name='Handwriting page').click(); await pg.wait_for_timeout(800)
                cv = pg.locator('.ink-stage canvas'); bb = await cv.bounding_box()
                await pg.mouse.move(bb['x'] + 40, bb['y'] + 40); await pg.mouse.down(); await pg.mouse.move(bb['x'] + 200, bb['y'] + 120, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(1200)
                await check('sketch-dialog')
                await pg.get_by_role('dialog').get_by_role('button', name='Done').click(); await pg.wait_for_timeout(600)
                await check('editor-with-sketch')
                await pg.locator('.prose p', has_text='Intro').click(); await pg.keyboard.press('Control+End')
                await pg.get_by_role('button', name='Scan a document').click(); await pg.wait_for_timeout(500); await check('scan-start')
                await pg.get_by_role('dialog').locator('input[aria-label="Choose a photo of a page"]').set_input_files(ph); await pg.wait_for_timeout(1500); await check('scan-corners')
                await pg.get_by_role('dialog').get_by_role('button', name='Add this page').click(); await pg.wait_for_timeout(1500); await check('scan-page-ready')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
