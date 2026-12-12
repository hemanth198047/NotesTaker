"""Stage 4.2: canvas (C12)."""
import asyncio, os, sys, json
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4173/'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

async def new_note(pg, title, body=''):
    await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
    if body: await pg.keyboard.type(body)
    await pg.wait_for_timeout(700)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await new_note(pg, 'Photosynthesis', 'Light reactions make ATP'); await new_note(pg, 'Respiration', 'Mitochondria make ATP'); await new_note(pg, 'Plant cells', 'Chloroplasts and walls')

        await pg.locator('.nav-link', has_text='Canvas').click(); await pg.wait_for_timeout(500)
        ok('the canvas list has an empty state', 'Lay your notes out on a canvas' in await pg.locator('.db-pane').inner_text())
        await pg.get_by_role('button', name='Create a canvas').click(); await pg.wait_for_timeout(600)
        ok('a new canvas opens with a hint', await pg.locator('.cv-viewport').count() == 1 and 'Empty canvas' in await pg.locator('.cv-viewport').inner_text())
        await pg.get_by_label('Canvas name').fill('Energy map'); await pg.get_by_label('Canvas name').blur(); await pg.wait_for_timeout(300)

        # add notes
        for t in ['Photosynthesis', 'Respiration']:
            await pg.locator('.cv-add summary').click(); await pg.wait_for_timeout(150)
            await pg.locator('.cv-add-box').get_by_role('button', name=t, exact=True).click(); await pg.wait_for_timeout(300)
            await pg.locator('.cv-add summary').click()
        ok('two note cards are on the canvas', await pg.locator('.cv-card').count() == 2)
        ok('a note card shows its title and text', 'Photosynthesis' in await pg.locator('.cv-card').first.inner_text() and 'Light reactions' in await pg.locator('.cv-card').first.inner_text())
        await pg.locator('.cv-add summary').click(); await pg.wait_for_timeout(150)
        ok('already-placed notes are not in the picker', await pg.locator('.cv-add-box').get_by_role('button', name='Photosynthesis', exact=True).count() == 0 and await pg.locator('.cv-add-box').get_by_role('button', name='Plant cells').count() == 1)
        await pg.locator('.cv-add summary').click()
        ok('cards do not overlap', await pg.evaluate("() => { const r = [...document.querySelectorAll('.cv-card')].map(e => e.getBoundingClientRect()); return !(r[0].left < r[1].right && r[0].right > r[1].left && r[0].top < r[1].bottom && r[0].bottom > r[1].top); }"))
        await pg.get_by_role('button', name='Add text card').click(); await pg.wait_for_timeout(300)
        await pg.get_by_label('Text card', exact=True).fill('Both make ATP'); await pg.get_by_label('Text card', exact=True).blur(); await pg.wait_for_timeout(400)
        ok('a text card holds typed text', await pg.locator('.cv-card.text textarea').input_value() == 'Both make ATP')

        await pg.get_by_role('button', name='Fit all').click(); await pg.get_by_role('button', name='Zoom out').click(); await pg.get_by_role('button', name='Zoom in').click(); await pg.wait_for_timeout(300)
        # drag a card
        card = pg.locator('.cv-card', has_text='Photosynthesis'); b0 = await card.bounding_box()
        await pg.mouse.move(b0['x'] + 30, b0['y'] + 20); await pg.mouse.down(); await pg.mouse.move(b0['x'] + 30 + 120, b0['y'] + 20 + 80, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(400)
        b1 = await card.bounding_box()
        ok('dragging a card moves it', abs((b1['x'] - b0['x']) - 120) < 4 and abs((b1['y'] - b0['y']) - 80) < 4)
        # keyboard move
        await card.focus(); await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('Shift+ArrowDown'); await pg.wait_for_timeout(300)
        b2 = await card.bounding_box()
        kk = float((await pg.locator('.cv-tools .muted').first.inner_text()).strip('%')) / 100
        ok('arrow keys move a focused card (10 units, 50 with Shift)', abs((b2['x'] - b1['x']) - 10 * kk) < 2 and abs((b2['y'] - b1['y']) - 50 * kk) < 2)
        await pg.keyboard.press('Alt+ArrowRight'); await pg.wait_for_timeout(300)
        b3 = await card.bounding_box(); ok('Alt+arrow resizes', abs((b3['width'] - b2['width']) - 10 * kk) < 2)

        # connect
        await card.focus(); await pg.wait_for_timeout(200)
        await pg.get_by_label('Connect “Photosynthesis” to').select_option(label='Respiration'); await pg.wait_for_timeout(400)
        ok('an arrow is drawn', await pg.locator('svg.cv-edges line').count() == 1)
        ok('the arrow is listed in words for screen readers', 'Photosynthesis' in await pg.locator('.cv-conns').inner_text() and 'Respiration' in await pg.locator('.cv-conns').inner_text())
        await pg.get_by_label('Connect “Photosynthesis” to').select_option(label='Respiration'); await pg.wait_for_timeout(300)
        ok('the same arrow is not added twice', await pg.locator('svg.cv-edges line').count() == 1)
        ok('a card cannot be connected to itself', await pg.get_by_label('Connect “Photosynthesis” to').locator('option', has_text='Photosynthesis').count() == 0)

        # pan and zoom
        vb = await pg.locator('.cv-viewport').bounding_box(); before = await card.bounding_box()
        await pg.mouse.move(vb['x'] + vb['width'] - 40, vb['y'] + vb['height'] - 40); await pg.mouse.down(); await pg.mouse.move(vb['x'] + vb['width'] - 140, vb['y'] + vb['height'] - 90, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(200)
        after = await card.bounding_box()
        ok('dragging the background pans', abs((after['x'] - before['x']) + 100) < 4 and abs((after['y'] - before['y']) + 50) < 4)
        await pg.get_by_role('button', name='Zoom in').click(); await pg.wait_for_timeout(200)
        ok('zoom in enlarges cards and updates the percentage', (await card.bounding_box())['width'] > after['width'] * 1.1 and '%' in await pg.locator('.cv-tools').inner_text())
        await pg.get_by_role('button', name='Zoom out').click(); await pg.get_by_role('button', name='Zoom out').click(); await pg.get_by_role('button', name='Fit all').click(); await pg.wait_for_timeout(300)
        vbox = await pg.locator('.cv-viewport').bounding_box()
        allin = await pg.evaluate("(vb) => [...document.querySelectorAll('.cv-card')].every(e => { const r = e.getBoundingClientRect(); return r.left >= vb.x - 1 && r.right <= vb.x + vb.width + 1 && r.top >= vb.y - 1 && r.bottom <= vb.y + vb.height + 1; })", vbox)
        ok('Fit all brings every card into view', allin)
        w0 = (await card.bounding_box())['width']
        await pg.locator('.cv-viewport').focus(); await pg.keyboard.press('+'); await pg.wait_for_timeout(200)
        ok('the + key zooms the focused canvas', (await card.bounding_box())['width'] > w0 * 1.1)
        await pg.mouse.move(vbox['x'] + 200, vbox['y'] + 150); await pg.keyboard.down('Control'); await pg.mouse.wheel(0, -200); await pg.keyboard.up('Control'); await pg.wait_for_timeout(200)

        # persistence
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok('the canvas, its cards and arrow survive a reload', await pg.locator('.cv-card').count() == 3 and await pg.locator('svg.cv-edges line').count() == 1)
        ok('the name was saved', await pg.get_by_label('Canvas name').input_value() == 'Energy map')
        # open note from a card
        await pg.locator('.cv-card', has_text='Respiration').get_by_role('button', name='Open note').click(); await pg.wait_for_timeout(600)
        ok('Open note opens the note', await pg.locator('.title-input').input_value() == 'Respiration')
        # deleted note
        await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Move to Trash', exact=True).click(); await pg.wait_for_timeout(500)
        await pg.locator('.nav-link', has_text='Canvas').click(); await pg.wait_for_timeout(500)
        await pg.locator('.pick-item', has_text='Energy map').click(); await pg.wait_for_timeout(600)
        ok('a card whose note was trashed still shows its title', await pg.locator('.cv-card', has_text='Respiration').count() == 1)
        # remove card with Delete
        t = pg.locator('.cv-card.text'); await t.focus(); await pg.keyboard.press('Escape'); await t.focus(); await pg.keyboard.press('Delete'); await pg.wait_for_timeout(400)
        ok('Delete removes a card', await pg.locator('.cv-card').count() == 2)
        await pg.locator('.cv-card', has_text='Respiration').focus(); await pg.keyboard.press('Delete'); await pg.wait_for_timeout(400)
        ok('removing a card removes its arrow', await pg.locator('svg.cv-edges line').count() == 0 and 'No arrows yet' in await pg.locator('.cv-conns').inner_text())

        # backup
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        async with pg.expect_download() as dbk:
            await pg.get_by_role('button', name='Download', exact=True).click()
        bkp = await (await dbk.value).path(); bk = json.load(open(bkp))
        ok('a backup holds the canvas', len(bk.get('canvases', [])) == 1 and bk['canvases'][0]['name'] == 'Energy map' and len(bk['canvases'][0]['nodes']) == 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        c2 = await b.new_context(viewport={'width': 1280, 'height': 800}); p2 = await c2.new_page()
        await p2.goto(URL); await p2.wait_for_timeout(400); await p2.get_by_role('button', name='Start with a blank slate').click(); await p2.wait_for_timeout(400)
        await p2.get_by_role('button', name='Settings').first.click(); await p2.wait_for_timeout(300)
        await p2.locator('input[aria-label="Backup file"]').set_input_files(bkp); await p2.wait_for_timeout(1200); await p2.keyboard.press('Escape'); await p2.wait_for_timeout(300)
        await p2.goto(URL + '#/canvas'); await p2.wait_for_timeout(700)
        ok('a restored backup brings the canvas back', await p2.locator('.pick-item', has_text='Energy map').count() == 1)
        await c2.close()
        # delete canvas
        await pg.get_by_role('button', name='Delete canvas').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('dialog').get_by_role('button', name='Delete canvas').click(); await pg.wait_for_timeout(500)
        ok('deleting a canvas returns to the list', 'Lay your notes out' in await pg.locator('.db-pane').inner_text())

        # phone
        ph = await b.new_context(viewport={'width': 390, 'height': 780}, has_touch=True, is_mobile=True); pp = await ph.new_page()
        await pp.goto(URL); await pp.wait_for_timeout(400); await pp.get_by_role('button', name='Start with a blank slate').click(); await pp.wait_for_timeout(300)
        await pp.goto(URL + '#/canvas'); await pp.wait_for_timeout(600); await pp.get_by_role('button', name='Create a canvas').click(); await pp.wait_for_timeout(700)
        await pp.get_by_role('button', name='Add text card').click(); await pp.wait_for_timeout(300)
        ok('phone: the canvas has no sideways overflow', await pp.evaluate("() => document.documentElement.scrollWidth - innerWidth") <= 1)
        vb = await pp.locator('.cv-viewport').bounding_box(); cb = await pp.locator('.cv-card').bounding_box()
        c = await ph.new_cdp_session(pp)
        await c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': vb['x'] + vb['width'] - 30, 'y': vb['y'] + vb['height'] - 30}]})
        for i in range(1, 6): await c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': vb['x'] + vb['width'] - 30 - i * 15, 'y': vb['y'] + vb['height'] - 30 - i * 8}]})
        await c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await pp.wait_for_timeout(300)
        cb2 = await pp.locator('.cv-card').bounding_box()
        ok('phone: a finger drag pans the canvas', abs(cb2['x'] - cb['x']) > 40)
        real = [e for e in errs if 'accounts.google' not in e and 'gvt1' not in e and 'ERR_' not in e]
        ok('no console errors', not real)
        if real: print(real[:5])
        await b.close()
    bad = [n for n, c in res if not c]
    print(f'\n{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
asyncio.run(main())
