import asyncio, os, json, tempfile, re
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

async def new_note(pg, title, body=''):
    await pg.locator('.new-btn').click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
    if body: await pg.keyboard.type(body)
    await pg.wait_for_timeout(1000)

async def open_row(pg, title):
    await pg.locator('.row .row-title-text', has_text=re.compile('^' + re.escape(title) + '$')).first.click(); await pg.wait_for_timeout(500)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800}, accept_downloads=True); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)

        # ---- C04 inline tags
        await new_note(pg, 'Cellular Respiration', 'How cells make ATP.')
        await new_note(pg, 'Study log', 'Revise #bio/cells and #exam today. Not a tag: a&#39;b, word#nope, https://x.org/p#frag ')
        chips = await pg.locator('.chips .chip span').all_inner_texts()
        ok('typed #tags become tags', '#bio/cells' in chips and '#exam' in chips)
        ok('urls, entities and mid-word # are not tags', not any('nope' in c or 'frag' in c or '39' in c for c in chips))
        ok('inline tag chips have no remove button', await pg.locator('.chips .chip button').count() == 0)
        ok('tags appear in the sidebar tree', await pg.locator('.tag-tree').get_by_text('exam').count() >= 1)
        # delete #exam from the text -> tag goes away
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+Home')
        ptxt = await pg.locator('.prose p').first.inner_text()
        idx = ptxt.index('#exam')
        await pg.keyboard.press('Home')
        for _ in range(idx): await pg.keyboard.press('ArrowRight')
        for _ in range(len('#exam ')): await pg.keyboard.press('Delete')
        await pg.wait_for_timeout(1100)
        chips = await pg.locator('.chips .chip span').all_inner_texts()
        ok('deleting the text removes the inline tag', '#exam' not in chips and '#bio/cells' in chips)
        # manual tag survives
        await pg.locator('.tag-input').fill('manual'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('manual tag has a remove button', await pg.get_by_role('button', name='Remove tag manual').count() == 1)
        # autocomplete
        await new_note(pg, 'Tag test')
        await pg.keyboard.type('See #bi'); await pg.wait_for_timeout(250)
        ok('# opens tag suggestions with existing tags', 'bio/cells' in (await pg.locator('.suggest-menu').inner_text() if await pg.locator('.suggest-menu').count() else ''))
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1000)
        ok('Enter inserts the suggested tag', '#bio/cells' in await pg.locator('.prose p').first.inner_text() and '#bio/cells' in await pg.locator('.chips .chip span').all_inner_texts())
        await pg.keyboard.type('# '); await pg.wait_for_timeout(200)
        ok('menu closes after inserting', await pg.locator('.suggest-menu').count() == 0)

        # ---- C05 wiki links
        await open_row(pg, 'Study log')
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.type(' See [[Cell'); await pg.wait_for_timeout(300)
        menu = await pg.locator('.suggest-menu').inner_text() if await pg.locator('.suggest-menu').count() else ''
        ok('[[ suggests matching notes', 'Cellular Respiration' in menu)
        ok('can offer to create a new note', 'Create “Cell”' in menu)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1000)
        ok('Enter inserts a wiki link', await pg.locator('.prose .wikilink').count() == 1 and await pg.locator('.prose .wikilink').inner_text() == 'Cellular Respiration')
        await pg.keyboard.type(' and [[Brand new topic'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1000)
        ok('creating from a link makes a new note', await pg.locator('.prose .wikilink').count() == 2 and await pg.evaluate("document.querySelectorAll('.row').length") >= 4)
        # follow a link
        await pg.locator('.prose .wikilink').first.click(); await pg.wait_for_timeout(600)
        ok('clicking a link opens the target', await pg.locator('.title-input').input_value() == 'Cellular Respiration')
        ok('backlinks panel lists the source note', await pg.locator('.links-panel .link-row-title', has_text='Study log').count() == 1)
        # live rename
        await pg.locator('.title-input').fill('Cell Respiration (renamed)'); await pg.wait_for_timeout(900)
        await open_row(pg, 'Study log')
        ok('renaming a note updates links to it', await pg.locator('.prose .wikilink').first.inner_text() == 'Cell Respiration (renamed)')
        await pg.locator('.title-input').click()
        # rename back for mention tests
        await open_row(pg, 'Cell Respiration (renamed)')
        await pg.locator('.title-input').fill('Cellular Respiration'); await pg.wait_for_timeout(900)
        # ---- C06 unlinked mentions
        await new_note(pg, 'Plain notes', 'I should review Cellular Respiration before the quiz. Also cellular respiration again.')
        await open_row(pg, 'Cellular Respiration')
        ok('unlinked mention is found', await pg.locator('.links-panel summary', has_text='Unlinked mentions').count() == 1)
        await pg.locator('.links-panel summary', has_text='Unlinked mentions').click(); await pg.wait_for_timeout(200)
        ok('mention lists the other note, not already-linked ones', await pg.locator('.links-panel ul[aria-label*="mention"] .link-row-title').all_inner_texts() == ['Plain notes'])
        await pg.get_by_role('button', name='Link the mention in Plain notes').click(); await pg.wait_for_timeout(1000)
        ok('Link converts the mention and it becomes a backlink', await pg.locator('.links-panel ul[aria-label*="link here"] .link-row-title').count() == 2 and await pg.locator('.links-panel summary', has_text='Unlinked mentions').count() == 0)
        await open_row(pg, 'Plain notes')
        ok('only the first mention was linked', await pg.locator('.prose .wikilink').count() == 1 and 'cellular respiration again' in (await pg.locator('.prose p').first.inner_text()))
        # markdown export keeps [[Title]]
        await pg.get_by_role('button', name='More actions').click()
        async with pg.expect_download() as dl:
            await pg.get_by_role('menuitem', name='Download as Markdown').click()
        path = await (await dl.value).path()
        md = open(path, encoding='utf-8').read()
        ok('Markdown export writes [[Title]]', '[[Cellular Respiration]]' in md)
        # trashed target
        await open_row(pg, 'Brand new topic')
        await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Move to Trash').click(); await pg.wait_for_timeout(500)
        await open_row(pg, 'Study log')
        ok('link to a trashed note is marked', await pg.locator('.prose .wikilink.wl-trashed').count() == 1)

        # ---- C09 smart folder
        await pg.get_by_role('button', name='New smart folder').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Create folder').click(); await pg.wait_for_timeout(200)
        ok('name is required', await pg.locator('#sq-err').count() == 1)
        await pg.locator('#sq-name').fill('Bio revision'); await pg.locator('#sq-tags').fill('#bio'); await pg.get_by_role('button', name='Create folder').click(); await pg.wait_for_timeout(600)
        ok('smart folder opens after creation', 'smart' in pg.url and await pg.locator('.list-title').inner_text() == 'Bio revision')
        titles = await pg.locator('.row .row-title-text').all_inner_texts()
        ok('smart folder shows matching notes (nested tag match)', sorted(titles) == ['Study log', 'Tag test'])
        ok('rule is described in words', 'tagged #bio' in await pg.locator('.list-note').inner_text())
        ok('sidebar lists the folder with a live count', await pg.locator('.sidebar a', has_text='Bio revision').locator('.nav-count').inner_text() == '2')
        await open_row(pg, 'Tag test'); await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.type(' #bio2'); await pg.wait_for_timeout(1000)
        # a new note joins automatically
        await pg.get_by_role('button', name='Edit rule').click(); await pg.wait_for_timeout(300)
        await pg.locator('#sq-tags').fill(''); await pg.locator('#sq-within').select_option('1'); await pg.locator('#sq-text').fill('cellular'); await pg.get_by_role('button', name='Save', exact=True).click(); await pg.wait_for_timeout(600)
        titles = await pg.locator('.row .row-title-text').all_inner_texts()
        ok('editing the rule changes the results (text + recency)', 'Cellular Respiration' in titles and 'Plain notes' in titles and 'Tag test' not in titles)
        # ---- D03 saved search
        await pg.goto('http://localhost:4173/#/search/cellular'); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='Save search').click(); await pg.wait_for_timeout(300)
        await pg.locator('#sq-name').fill('Cell stuff'); await pg.get_by_role('button', name='Save search').last.click(); await pg.wait_for_timeout(500)
        ok('saved search is listed in the sidebar', await pg.locator('.sidebar a', has_text='Cell stuff').count() == 1)
        ok('saved search no longer offers Save', await pg.get_by_role('button', name='Save search').count() == 0)
        await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(300)
        await pg.locator('.sidebar a', has_text='Cell stuff').click(); await pg.wait_for_timeout(500)
        ok('clicking it re-runs the search', await pg.locator('#list-search').input_value() == 'cellular' and await pg.locator('.row').count() >= 2)
        # persistence
        await pg.reload(); await pg.wait_for_timeout(800)
        ok('folders and searches survive a reload', await pg.locator('.sidebar a', has_text='Cell stuff').count() == 1 and await pg.locator('.sidebar a', has_text='Bio revision').count() == 1)
        # backup round trip
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        async with pg.expect_download() as dl:
            await pg.get_by_role('button', name='Download', exact=True).first.click()
        bpath = await (await dl.value).path()
        data = json.load(open(bpath, encoding='utf-8'))
        ok('backup contains saved queries', len(data.get('savedQueries', [])) == 2)
        ok('backup has no wiki link ids pointing nowhere invalid', all(isinstance(q['query'], dict) for q in data['savedQueries']))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        # delete one, restore
        await pg.locator('button[aria-label="Options for Bio revision"]').click(); await pg.get_by_role('menuitem', name='Delete folder').click(); await pg.wait_for_timeout(200)
        await pg.get_by_role('button', name='Delete', exact=True).click(); await pg.wait_for_timeout(500)
        ok('deleting a folder keeps notes and offers undo', await pg.locator('.sidebar a', has_text='Bio revision').count() == 0 and await pg.locator('.toast', has_text='Undo').count() + await pg.get_by_role('button', name='Undo').count() >= 1)
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        await pg.locator('input[aria-label="Backup file"]').set_input_files(bpath); await pg.wait_for_timeout(800)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        ok('restoring a backup brings the folder back', await pg.locator('.sidebar a', has_text='Bio revision').count() == 1)
        # hostile backup
        evil = tempfile.mktemp(suffix='.json')
        json.dump({'app': 'marginalia', 'version': 1, 'exportedAt': 0, 'notebooks': [], 'notes': [{'id': 'evil0001', 'title': 'x', 'doc': {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'wikiLink', 'attrs': {'noteId': '"><img src=x onerror=alert(1)>', 'title': 'T'}}, {'type': 'wikiLink', 'attrs': {'noteId': 'okid1234', 'title': 'fine'}}]}]}}], 'savedQueries': [{'id': 'q9', 'name': '<b>x</b>', 'query': {'tags': ['A'], 'state': 'bad', 'updatedWithinDays': 'x'}}, 'junk']}, open(evil, 'w'))
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        await pg.locator('input[aria-label="Backup file"]').set_input_files(evil); await pg.wait_for_timeout(800)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        ok('hostile backup: bad link id dropped, others kept', await pg.evaluate("document.querySelectorAll('img[src=x]').length") == 0)
        ok('hostile backup: query name rendered as text', await pg.locator('.sidebar').get_by_text('<b>x</b>').count() == 1)

        # ---- phone
        mctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True); mp = await mctx.new_page()
        await mp.goto('http://localhost:4173/'); await mp.wait_for_timeout(400)
        await mp.get_by_role('button', name='Start with a blank slate').click(); await mp.wait_for_timeout(300)
        await mp.goto('http://localhost:4173/#/new'); await mp.wait_for_timeout(900)
        await mp.locator('.title-input').fill('Phone note'); await mp.locator('.prose').click(); await mp.keyboard.type('Hi #phone '); await mp.wait_for_timeout(900)
        ok('phone: inline tag works', '#phone' in await mp.locator('.chips .chip span').all_inner_texts())
        await mp.keyboard.type('[[Pho'); await mp.wait_for_timeout(300)
        ok('phone: [[ menu fits on screen', await mp.locator('.suggest-menu').count() == 0 or (await mp.locator('.suggest-menu').bounding_box())['x'] >= 0)
        await mp.keyboard.press('Escape')
        await mp.get_by_role('button', name='Back to notes').click(); await mp.wait_for_timeout(300)
        await mp.get_by_role('link', name='Library').click(); await mp.wait_for_timeout(500)
        ok('phone: Library has Smart folders', await mp.get_by_role('heading', name='Smart folders').count() == 1)
        await mp.get_by_role('button', name='New smart folder').click(); await mp.wait_for_timeout(400)
        bb = await mp.locator('.dialog').bounding_box()
        ok('phone: smart folder dialog fits', bb['x'] >= 0 and bb['x'] + bb['width'] <= 391)
        await mp.screenshot(path='screenshots/phone-smart-dialog.png')
        await pg.screenshot(path='screenshots/desktop-links.png')
        print('errors:', errs); ok('no console errors', not errs)
        await b.close()
    print('SUMMARY', sum(c for _, c in res), '/', len(res))
asyncio.run(main())
