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
                async def make(title, body):
                    await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click(); await pg.keyboard.type(body); await pg.wait_for_timeout(900)
                await make('Target note', 'The target #bio/cells')
                await make('Source note', 'Links to [[Target')
                await pg.wait_for_timeout(300); await check('link-suggest-menu')
                await pg.keyboard.press('Enter'); await pg.keyboard.type(' and #bi'); await pg.wait_for_timeout(300); await check('tag-suggest-menu')
                await pg.keyboard.press('Escape'); await pg.keyboard.type(' and Target note mention'); await pg.wait_for_timeout(1000); await check('note-with-wikilink-and-inline-tags')
                await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(400)
                await pg.locator('.row .row-title-text', has_text='Target note').first.click(); await pg.wait_for_timeout(700)
                await pg.locator('.links-panel summary').last.click(); await pg.wait_for_timeout(300); await check('backlinks-panel')
                await pg.goto('http://localhost:4173/#/library' if name == 'phone' else 'http://localhost:4173/#/all'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='New smart folder').click(); await pg.wait_for_timeout(400); await check('smart-folder-dialog')
                await pg.locator('#sq-name').fill('Audit folder'); await pg.locator('#sq-tags').fill('bio'); await pg.get_by_role('button', name='Create folder').click(); await pg.wait_for_timeout(600)
                await check('smart-folder-view')
                await pg.goto('http://localhost:4173/#/search/target'); await pg.wait_for_timeout(500)
                await pg.get_by_role('button', name='Save search').click(); await pg.wait_for_timeout(300); await check('save-search-dialog')
                await pg.locator('#sq-name').fill('Audit search'); await pg.get_by_role('button', name='Save search').last.click(); await pg.wait_for_timeout(500)
                await pg.goto('http://localhost:4173/#/library' if name == 'phone' else 'http://localhost:4173/#/all'); await pg.wait_for_timeout(400); await check('sidebar-with-saved-items')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
