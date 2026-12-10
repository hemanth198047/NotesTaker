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
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                await pg.add_script_tag(content=AX)
                async def check(step):
                    nonlocal bad, total
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Review flashcards in this note').click(); await pg.wait_for_timeout(400); await check('review-empty')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.locator('.title-input').fill('Cards'); await pg.locator('.prose').click()
                await pg.keyboard.type('Capital:: Paris'); await pg.keyboard.press('Enter'); await pg.keyboard.type('The {{c1::sun}} is a star'); await pg.wait_for_timeout(1000); await check('editor-with-cards')
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Review flashcards in this note').click(); await pg.wait_for_timeout(400); await check('review-question')
                await pg.get_by_role('button', name='Show answer').click(); await pg.wait_for_timeout(300); await check('review-answer')
                await pg.keyboard.press('3'); await pg.wait_for_timeout(200)
                await pg.keyboard.press('Space'); await pg.keyboard.press('3'); await pg.wait_for_timeout(300); await check('review-done')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
