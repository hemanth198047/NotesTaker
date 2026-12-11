"""axe on the Stage 6 dialogs (remind, import, connections). Needs the preview server on 4173."""
import asyncio, json, os, tempfile
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
ENEX = '<en-export><note><title>A</title><content><![CDATA[<en-note><div>x</div><en-media hash="a" type="image/png"/></en-note>]]></content></note></en-export>'
async def main():
    bad = 0; total = 0; tmp = tempfile.mkdtemp(); path = os.path.join(tmp, 'a.enex'); open(path, 'w').write(ENEX)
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
                    r = await pg.evaluate(RUN); total += 1; print(theme, name, step, json.dumps(r)); bad += bool(r)
                async def close():
                    for _ in range(3): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(120)
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Note'); await pg.locator('.prose').click(); await pg.keyboard.type('hello'); await pg.wait_for_timeout(900)
                await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
                await pg.locator('.menu-item', has_text='Remind me').first.dispatch_event('click'); await pg.wait_for_timeout(400)
                await check('remind'); await pg.get_by_role('dialog').get_by_role('button', name='In 1 hour').click(); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
                await pg.locator('.menu-item', has_text='Remind me').first.dispatch_event('click'); await pg.wait_for_timeout(400)
                await check('remind-with-list'); await close()
                for label, step in [('Import from other apps', 'import'), ('Connections', 'connections')]:
                    await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
                    await pg.locator('.set-row', has_text=label).get_by_role('button', name='Open').click(); await pg.wait_for_timeout(350)
                    await check(step)
                    if step == 'import':
                        await pg.get_by_label('Evernote files').set_input_files(path); await pg.wait_for_timeout(500); await check('import-plan')
                        await pg.get_by_role('dialog').get_by_role('radio', name='Notion').click(); await pg.get_by_label('Notion files').set_input_files(path); await pg.wait_for_timeout(400); await check('import-none-found')
                    await close()
                await ctx.close()
        await b.close()
    print(f'{total} screens, {bad} with violations'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
