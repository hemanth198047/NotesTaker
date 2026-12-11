import asyncio, json, os
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
LANGS = ['python', 'javascript', 'sql', 'java', 'bash', 'css']
CODE = {'python': 'def f(x):\n  # note\n  return "a" + str(1.5)', 'javascript': 'const f = (x) => { return `a${x}` } // c', 'sql': "select name, 3 from t where a = 'x' -- c", 'java': 'public class A { int x = 1; String s = "a"; /* c */ }', 'bash': 'echo "hi" # c\nif [ -f a ]; then ls; fi', 'css': 'a:hover { color: #fff; margin: 3px } /* c */'}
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
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Code sample'); await pg.locator('.prose').click()
                await pg.get_by_role('button', name='Code block').click()
                for i, l in enumerate(LANGS):
                    if i: await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter'); await pg.get_by_role('button', name='Code block').click()
                    await pg.get_by_label('Code language').select_option(l)
                    await pg.keyboard.type(CODE[l]); await pg.wait_for_timeout(150)
                await pg.wait_for_timeout(300); await check('highlighted-code')
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Markdown source…').click(); await pg.wait_for_timeout(300); await check('source-dialog')
                await pg.get_by_role('textbox', name='Markdown text').fill('x'); await pg.get_by_role('button', name='Cancel').click(); await pg.wait_for_timeout(200)
                await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(500)
                await pg.get_by_role('button', name='Filter').first.click(); await pg.wait_for_timeout(200); await check('filters-open')
                await pg.get_by_role('button', name='Code', exact=True).click(); await pg.get_by_role('button', name='Past week').click(); await pg.wait_for_timeout(200); await check('filters-on')
                await ctx.close()
        await b.close()
    print(f'{total} screens, {bad} with violations'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
