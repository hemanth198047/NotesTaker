import asyncio, json, os, datetime
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
SHOTS = os.environ.get('SHOTS')
async def main():
    bad = 0; total = 0
    exam = (datetime.date.today() + datetime.timedelta(days=4)).isoformat()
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
                    if SHOTS: await pg.screenshot(path=f'{SHOTS}/{theme}-{name}-{step}.png')
                # a note with calc, footnotes, outline, links and cards
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Alpha'); await pg.locator('.prose').click()
                await pg.keyboard.type('# Intro'); await pg.keyboard.press('Enter')
                await pg.keyboard.type('12*(3+4)='); await pg.keyboard.press('Enter')
                await pg.keyboard.type('Claim'); await pg.get_by_role('button', name='Insert footnote').click(); await pg.wait_for_timeout(300)
                await pg.keyboard.type('A source for the claim'); await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter')
                await pg.keyboard.type('- Parent'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Tab'); await pg.keyboard.type('Child'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter')
                await pg.keyboard.type('Q:: A'); await pg.wait_for_timeout(1000); await check('editor-footnote-outline')
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Outliner mode').click(); await pg.wait_for_timeout(300); await check('editor-outliner-mode')
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(500)
                await pg.locator('.title-input').fill('Beta'); await pg.locator('.prose').click(); await pg.keyboard.type('See [[Alph'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(900)
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Graph of linked notes…').click(); await pg.wait_for_timeout(500); await check('graph-' + ('list' if w < 700 else 'svg'))
                if w < 700:
                    await pg.get_by_role('button', name='Graph', exact=True).click(); await pg.wait_for_timeout(300); await check('graph-svg')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Present as slides').click(); await pg.wait_for_timeout(500); await check('slides')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.goto('http://localhost:4173/#/courses'); await pg.wait_for_timeout(400); await check('courses-empty')
                await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(300)
                await pg.evaluate("document.querySelector('.sidebar')") 
                # a notebook with cards and an exam date
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(500)
                await pg.locator('.title-input').fill('Cards'); await pg.locator('.prose').click()
                for i in range(5):
                    await pg.keyboard.type(f'Q{i}:: A{i}'); await pg.keyboard.press('Enter')
                await pg.wait_for_timeout(900)
                await pg.evaluate("""() => { const e = document.querySelector('.nb-select select'); }""")
                await pg.goto('http://localhost:4173/#/courses'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='New notebook').first.click(); await pg.wait_for_timeout(300)
                await pg.locator('#nb-name').fill('Physics'); await pg.get_by_role('button', name='Create').click(); await pg.wait_for_timeout(400)
                await pg.locator('input[aria-label="Exam date for Physics"]').fill(exam); await pg.wait_for_timeout(300); await check('courses-plan')
                await pg.goto('http://localhost:4173/#/calendar'); await pg.wait_for_timeout(500); await check('calendar')
                # statistics after one answer
                await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(300)
                await pg.evaluate("window.dispatchEvent(new Event('hashchange'))")
                await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('Review flashcards'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
                await pg.keyboard.press('Space'); await pg.keyboard.press('3'); await pg.wait_for_timeout(300); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('Study statistics'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500); await check('stats')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
                await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('Study timer'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); await check('timer-idle')
                await pg.get_by_role('button', name='Start focus').click(); await pg.wait_for_timeout(300); await check('timer-running')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200); await check('timer-pill')
                await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300); await pg.keyboard.type('Export flashcards for Anki'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); await check('anki')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
