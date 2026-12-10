import asyncio, json, os, sys, tempfile
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures32 import make_fixtures
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
SHOTS = os.environ.get('SHOTS')
async def main():
    d = tempfile.mkdtemp(); make_fixtures(d)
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
                    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)  # evaluate() is allowed past the page CSP; script tags are not
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                    if SHOTS: await pg.screenshot(path=f'{SHOTS}/{theme}-{name}-{step}.png')
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Biology'); await pg.locator('.prose').click()
                await pg.keyboard.type('Cell parts'); await pg.keyboard.press('Enter')
                await check('editor-toolbar')
                await pg.locator('input[aria-label="Choose pictures"]').set_input_files(f'{d}/text.png'); await pg.wait_for_timeout(1000)
                await pg.locator('input[aria-label="Choose files to attach"]').set_input_files([f'{d}/lecture.pdf', f'{d}/notes.txt']); await pg.wait_for_timeout(1500)
                await check('editor-picture-and-files')
                await pg.locator('.prose figure.img-node').first.focus(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
                await check('image-dialog-picture')
                for tab in ['Draw', 'Hide labels', 'Read text']:
                    await pg.get_by_role('dialog').get_by_role('tab', name=tab).click(); await pg.wait_for_timeout(250)
                    if tab == 'Draw':
                        bb = await pg.locator('.ink-stage canvas').bounding_box()
                        await pg.mouse.move(bb['x'] + bb['width'] * .2, bb['y'] + bb['height'] * .3); await pg.mouse.down(); await pg.mouse.move(bb['x'] + bb['width'] * .6, bb['y'] + bb['height'] * .5, steps=5); await pg.mouse.up()
                    if tab == 'Hide labels':
                        bb = await pg.locator('.img-stage').bounding_box()
                        for (x0, y0, x1, y1) in [(.03, .1, .55, .45), (.03, .5, .45, .85)]:
                            await pg.mouse.move(bb['x'] + bb['width'] * x0, bb['y'] + bb['height'] * y0); await pg.mouse.down(); await pg.mouse.move(bb['x'] + bb['width'] * x1, bb['y'] + bb['height'] * y1, steps=4); await pg.mouse.up()
                    await pg.wait_for_timeout(250)
                    await check('image-dialog-' + tab.replace(' ', '-').lower())
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
                await pg.locator('.prose .attach-node').first.click(); await pg.wait_for_timeout(1800); await check('pdf-dialog')
                sp = pg.locator('.textLayer span', has_text='Mitochondria').first
                await sp.dblclick(); await pg.get_by_role('button', name='Highlight selection').click(); await pg.wait_for_timeout(400); await check('pdf-dialog-with-highlight')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
                await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('Review flashcards'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(800); await check('review-picture-front')
                await pg.get_by_role('button', name='Show answer').click(); await pg.wait_for_timeout(300); await check('review-picture-back')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
