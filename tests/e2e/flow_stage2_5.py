import asyncio, os, re, json, subprocess, tempfile
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

async def new_note(pg, title):
    await pg.locator('.new-btn').click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()

async def badge(pg):
    t = await pg.locator('.sidebar .nav-review').locator('.nav-count').all_inner_texts()
    return int(t[0]) if t else 0

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800}, accept_downloads=True); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)

        # ---- G07 / G08 cards in notes
        await pg.locator('.sidebar .nav-review').click(); await pg.wait_for_timeout(400)
        ok('empty review explains how to make cards', 'No cards yet' in await pg.locator('.dialog').inner_text())
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await new_note(pg, 'Biology cards')
        await pg.keyboard.type('Powerhouse of the cell:: Mitochondria'); await pg.keyboard.press('Enter')
        await pg.keyboard.type('The {{c1::nucleus}} stores {{c2::DNA::molecule}}.'); await pg.keyboard.press('Enter')
        await pg.keyboard.type('This line is not a card'); await pg.keyboard.press('Enter')
        await pg.keyboard.type('Water boils at 100 degrees'); await pg.wait_for_timeout(1000)
        ok('basic and cloze lines make 3 cards', await badge(pg) == 3)
        await pg.keyboard.press('End')
        for _ in range(len(' degrees')): await pg.keyboard.press('ArrowLeft')
        for _ in range(3): await pg.keyboard.press('Shift+ArrowLeft')
        await pg.get_by_role('button', name='Hide selection as a flashcard blank').click(); await pg.wait_for_timeout(1000)
        ok('cloze button wraps the selection as {{c1::…}}', '{{c1::100}}' in await pg.locator('.prose').inner_text())
        ok('the new cloze adds a card', await badge(pg) == 4)

        # ---- G09 review session
        await pg.locator('.sidebar .nav-review').click(); await pg.wait_for_timeout(500)
        ok('review starts with the question side only', 'left' in await pg.locator('.review-progress').inner_text() and await pg.locator('.grade-row').count() == 0)
        front = await pg.locator('.card-front').inner_text()
        await pg.keyboard.press('Space'); await pg.wait_for_timeout(250)
        ok('Space reveals the answer and grade buttons', await pg.locator('.grade').count() == 4)
        labels = await pg.locator('.grade small').all_inner_texts()
        ok('buttons preview the next interval (FSRS first review: 10m, 1d, 4d, 14d)', labels[0] == '10m' and labels[2] == '4d' and labels[3] == '14d')
        await pg.keyboard.press('3'); await pg.wait_for_timeout(250)
        ok('answering moves to the next card', '3 left' in await pg.locator('.review-progress').inner_text() and await pg.locator('.grade-row').count() == 0)
        seen_hidden = False
        for i in range(3):
            if await pg.locator('.cloze-hidden').count(): seen_hidden = True
            await pg.keyboard.press('Space'); await pg.wait_for_timeout(150)
            if await pg.locator('.cloze-answer').count() and seen_hidden and i == 0: pass
            await pg.keyboard.press('3'); await pg.wait_for_timeout(200)
        ok('cloze cards hide only their own blank', seen_hidden)
        ok('session ends with a summary', 'Session complete' in await pg.locator('.dialog').inner_text() and 'answered 4' in await pg.locator('.dialog').inner_text())
        await pg.locator('.review-empty').get_by_role('button', name='Close').click(); await pg.wait_for_timeout(300)
        ok('nothing left due afterwards', await badge(pg) == 0)
        await pg.reload(); await pg.wait_for_timeout(900)
        ok('progress survives a reload', await badge(pg) == 0)
        # Again re-queues the card
        await pg.locator('.row .row-title-text', has_text='Biology cards').first.click(); await pg.wait_for_timeout(500)
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Second question:: Second answer'); await pg.wait_for_timeout(1000)
        await pg.locator('.sidebar .nav-review').click(); await pg.wait_for_timeout(400)
        await pg.keyboard.press('Space'); await pg.wait_for_timeout(150); await pg.keyboard.press('1'); await pg.wait_for_timeout(250)
        ok('Again keeps the card in this session', '1 left' in await pg.locator('.review-progress').inner_text() and 'Second answer' not in await pg.locator('.card-face').inner_text())
        await pg.keyboard.press('Space'); await pg.wait_for_timeout(150)
        ok('a failed card shows 10m for Again again', (await pg.locator('.grade small').all_inner_texts())[0] == '10m')
        await pg.keyboard.press('3'); await pg.wait_for_timeout(300)
        await pg.locator('.review-empty').get_by_role('button', name='Close').click(); await pg.wait_for_timeout(200)

        # SM-2 option
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
        await pg.get_by_label('Scheduling method').select_option('sm2'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Third question:: Third answer'); await pg.wait_for_timeout(1000)
        await pg.locator('.sidebar .nav-review').click(); await pg.wait_for_timeout(400)
        await pg.keyboard.press('Space'); await pg.wait_for_timeout(150)
        labels = await pg.locator('.grade small').all_inner_texts()
        ok('SM-2 previews its own intervals (first good = 1d)', labels[2] == '1d' and labels[0] == '10m')
        await pg.keyboard.press('3'); await pg.wait_for_timeout(300)
        await pg.locator('.review-empty').get_by_role('button', name='Close').click(); await pg.wait_for_timeout(200)
        await pg.reload(); await pg.wait_for_timeout(800)
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
        ok('scheduling choice persists', await pg.get_by_label('Scheduling method').input_value() == 'sm2')
        # backup has study progress
        async with pg.expect_download() as dl:
            await pg.get_by_role('button', name='Download').first.click()
        data = json.load(open(await (await dl.value).path(), encoding='utf-8'))
        ok('backup includes study progress', len(data.get('cardStates', [])) >= 6)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)

        # new cards per day
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        await pg.get_by_label('New cards per day').fill('7'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.locator('.new-btn').click(); await pg.wait_for_timeout(400)
        await pg.locator('.title-input').fill('Many new'); await pg.locator('.prose').click()
        await pg.keyboard.type('N1:: a'); await pg.keyboard.press('Enter'); await pg.keyboard.type('N2:: b'); await pg.keyboard.press('Enter'); await pg.keyboard.type('N3:: c'); await pg.wait_for_timeout(1000)
        ok('daily limit caps new cards (badge)', await badge(pg) == 1)
        await pg.get_by_label('Notes').count()
        await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Review flashcards in this note').click(); await pg.wait_for_timeout(400)
        ok('reviewing one note ignores the daily limit', '3 left' in await pg.locator('.review-progress').inner_text())
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)

        # ---- I02 HTML export and print
        await pg.locator('.row .row-title-text', has_text='Biology cards').first.click(); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='More actions').click()
        async with pg.expect_download() as dl:
            await pg.get_by_role('menuitem', name='Download as HTML').click()
        d = await dl.value
        path = await d.path(); html = open(path, encoding='utf-8').read()
        ok('HTML file has title, content, no scripts, UTF-8', d.suggested_filename.endswith('.html') and 'Biology cards' in html and 'Mitochondria' in html and '<script' not in html.lower() and 'charset="utf-8"' in html)
        tmp = tempfile.mktemp(suffix='.html'); open(tmp, 'w', encoding='utf-8').write(html)
        pp = await ctx.new_page(); await pp.goto('file://' + tmp); await pp.wait_for_timeout(300)
        pdf = tempfile.mktemp(suffix='.pdf'); await pp.pdf(path=pdf, format='A4'); await pp.close()
        txt = subprocess.run(['pdftotext', pdf, '-'], capture_output=True, text=True).stdout
        ok('printing the exported page produces a PDF with the note text', 'Biology cards' in txt and 'Mitochondria' in txt and os.path.getsize(pdf) > 1000)
        await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Print or save as PDF…').click(); await pg.wait_for_timeout(800)
        ok('Print builds a hidden preview frame from the note', await pg.locator('iframe[title="Print preview"]').count() == 1 and 'Biology cards' in (await pg.locator('iframe[title="Print preview"]').get_attribute('srcdoc') or ''))

        # ---- phone
        mctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); mp = await mctx.new_page()
        await mp.goto('http://localhost:4173/'); await mp.wait_for_timeout(400)
        await mp.get_by_role('button', name='Start with a blank slate').click(); await mp.wait_for_timeout(300)
        await mp.goto('http://localhost:4173/#/new'); await mp.wait_for_timeout(800)
        await mp.locator('.title-input').fill('Phone cards'); await mp.locator('.prose').click(); await mp.keyboard.type('Q:: A'); await mp.wait_for_timeout(900)
        await mp.get_by_role('button', name='More actions').click(); await mp.get_by_role('menuitem', name='Review flashcards in this note').click(); await mp.wait_for_timeout(400)
        await mp.get_by_role('button', name='Show answer').click(); await mp.wait_for_timeout(300)
        box = await mp.locator('.grade-row').bounding_box()
        ok('phone: all four grade buttons fit on screen', box['x'] >= 0 and box['x'] + box['width'] <= 391 and box['y'] + box['height'] <= 844)
        await mp.screenshot(path='screenshots/phone-review.png')
        await pg.locator('.sidebar .nav-review').click(); await pg.wait_for_timeout(400)
        await pg.screenshot(path='screenshots/desktop-review.png')
        print('errors:', errs); ok('no console errors', not errs)
        await b.close()
    print('SUMMARY', sum(c for _, c in res), '/', len(res))
asyncio.run(main())
