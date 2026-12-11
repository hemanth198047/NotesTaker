"""Batch B: maths tools, ink shape cleaning, handwriting reading, video recording. Preview server on 4173 (npm run build first)."""
import asyncio, math, os, re
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4173/'
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' ; ')))"
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
async def axe(pg, name):
    bad = []
    for th in ('light', 'dark'):
        await pg.evaluate(f"document.documentElement.dataset.theme='{th}'"); await pg.wait_for_timeout(450)
        if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
        bad += [f'{th}: {v}' for v in await pg.evaluate(RUN)]
    ok(f'accessibility: {name}', not bad)
    if bad: print(bad)
async def new_note(pg, title, body=''):
    await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
    if body: await pg.keyboard.type(body)
    await pg.wait_for_timeout(700)
async def menu(pg, label):
    await pg.get_by_role('button', name='More actions').first.click(); await pg.wait_for_timeout(250)
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(500)
async def esc(pg):
    for _ in range(3): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(120)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 900}, permissions=['camera', 'microphone'])
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text else None)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await new_note(pg, 'Maths', 'Quadratics')

        # ---- E14
        await menu(pg, 'Maths tools'); d = pg.get_by_role('dialog')
        ok('solutions of the starting equation are shown', 'Where it crosses zero: -1, 4' in await d.inner_text())
        ok('the graph has a text alternative', 'Graph of x^2 - 3x - 4' in (await d.locator('svg.mt-graph').get_attribute('aria-label')))
        await d.get_by_label('Expression or equation').fill('x^2 = 2x + 3'); await pg.wait_for_timeout(300)
        ok('an equation is solved', 'Solutions: -1, 3' in await d.inner_text())
        await d.get_by_label('Slope at x =').fill('2'); await d.get_by_label('Area from').fill('0'); await d.get_by_label('to', exact=True).last.fill('3'); await pg.wait_for_timeout(300)
        await d.get_by_label('Expression or equation').fill('x^2'); await pg.wait_for_timeout(300)
        ok('slope and area are calculated', await d.locator('output[aria-label=Slope]').inner_text() == '4' and await d.locator('output[aria-label=Area]').inner_text() == '9')
        await d.get_by_label('Expression or equation').fill('x +'); await pg.wait_for_timeout(300)
        ok('a bad expression gives a message, not a crash', await d.get_by_role('alert').count() == 1 and await d.get_by_role('button', name='Add results to the note').is_disabled())
        await d.get_by_label('Expression or equation').fill('x^2 - 4'); await pg.wait_for_timeout(300)
        await axe(pg, 'maths tools')
        await d.get_by_role('button', name='Add results to the note').click(); await pg.wait_for_timeout(700)
        ok('results are added to the note', 'x = -2, 2' in await pg.locator('.prose').inner_text())

        # ---- E09 shapes + D06
        await new_note(pg, 'Sketching')
        await pg.get_by_role('button', name='Handwriting page').click(); await pg.wait_for_timeout(800)
        d = pg.get_by_role('dialog'); cv = d.locator('.ink-stage canvas')
        async def stroke(pts):
            bb = await cv.bounding_box()
            await pg.mouse.move(bb['x'] + bb['width'] * pts[0][0], bb['y'] + bb['height'] * pts[0][1]); await pg.mouse.down()
            for x, y in pts[1:]: await pg.mouse.move(bb['x'] + bb['width'] * x, bb['y'] + bb['height'] * y, steps=2)
            await pg.mouse.up(); await pg.wait_for_timeout(200)
        circ = [(0.5 + 0.12 * math.cos(t / 20 * 6.28) * (1 + 0.02 * math.sin(t * 3)), 0.5 + 0.2 * math.sin(t / 20 * 6.28) * (1 + 0.02 * math.sin(t * 5))) for t in range(21)]
        await stroke(circ)
        ok('without Clean shapes the stroke is kept as drawn', 'clean' not in (await d.locator('.ink-note').inner_text()))
        await d.get_by_role('button', name='Clean shapes').click()
        await stroke(circ)
        ok('with Clean shapes a rough circle becomes an ellipse', 'clean ellipse' in await d.locator('.ink-note').inner_text())
        await stroke([(0.1, 0.8), (0.3, 0.83), (0.5, 0.79), (0.7, 0.82)])
        ok('and a nearly straight stroke becomes a line', 'clean line' in await d.locator('.ink-note').inner_text())
        await d.get_by_role('button', name='Undo stroke').click(); await pg.wait_for_timeout(200)
        ok('Undo stroke brings back what was drawn', 'strokes' in await d.locator('.ink-note').inner_text() or '2 stroke' in await d.locator('.ink-note').inner_text())
        await d.get_by_role('button', name='Read handwriting').click(); await pg.wait_for_timeout(15000)
        txt = await d.inner_text()
        ok('reading handwriting finishes with text or a clear message', 'Recognised text' in txt or 'No text was recognised' in txt or 'Could not read' in txt)
        await axe(pg, 'handwriting dialog')
        await d.get_by_role('button', name='Done').click(); await pg.wait_for_timeout(500)

        # ---- E07 video
        await new_note(pg, 'Video note', 'Demo')
        await menu(pg, 'Record a video'); d = pg.get_by_role('dialog')
        await d.get_by_role('button', name='Turn on camera').click(); await pg.wait_for_timeout(1200)
        ok('the camera preview is shown', await d.locator('video[aria-label="Camera preview"]').count() == 1)
        await d.get_by_role('button', name='Start recording').click(); await pg.wait_for_timeout(2500)
        ok('recording shows elapsed time', 'Recording 0:0' in await d.inner_text())
        await d.get_by_role('button', name='Stop').click(); await pg.wait_for_timeout(1200)
        ok('after stopping the recording can be played back before saving', await d.locator('video[aria-label="Your recording"]').count() == 1 and 'Recorded' in await d.inner_text())
        await axe(pg, 'video recording review')
        await d.get_by_role('button', name='Add to the note').click(); await pg.wait_for_timeout(1000)
        ok('a video attachment is in the note', await pg.locator('.prose', has_text='Video ').count() >= 1)
        await pg.locator('.prose [data-attachment]').first.click(); await pg.wait_for_timeout(700)
        ok('opening it plays the video in a dialog', await pg.get_by_role('dialog').locator('video[controls]').count() == 1)
        await esc(pg)
        ok('no page errors', not errs)
        if errs: print(errs[:3])
        await b.close()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
