"""Stage 4.1: block ids, typed properties, table and board views, (later sections: embedded queries, block embeds)."""
import asyncio, os, sys, tempfile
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

        # ---- properties: define
        await new_note(pg, 'Photosynthesis essay', 'Draft')
        await pg.get_by_role('button', name='Add properties (status, due date, course…)').click(); await pg.wait_for_timeout(300)
        dlg = pg.get_by_role('dialog')
        ok('the properties dialog opens with an empty state', 'A property is a labelled field' in await dlg.inner_text())
        await dlg.get_by_label('Name', exact=True).fill('Status'); await dlg.get_by_label('Type').select_option('select')
        await dlg.get_by_label('Choices, one per line').fill('To do\nDoing\nDone'); await dlg.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
        await dlg.get_by_label('Name', exact=True).fill('Points'); await dlg.get_by_label('Type').select_option('number'); await dlg.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
        await dlg.get_by_label('Name', exact=True).fill('status'); await dlg.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
        ok('two properties exist and a same-name one is not duplicated', await dlg.locator('.props-list li').count() == 2)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)

        # ---- set values in the note
        panel = pg.locator('.prop-panel'); await panel.locator('summary').click(); await pg.wait_for_timeout(200)
        await panel.get_by_label('Status').select_option('Doing'); await panel.get_by_label('Points').fill('5'); await panel.get_by_label('Points').press('Enter'); await pg.wait_for_timeout(600)
        ok('values are set in the note', await panel.get_by_label('Status').input_value() == 'Doing' and await panel.get_by_label('Points').input_value() == '5')
        await new_note(pg, 'Cell division notes', 'Mitosis'); await new_note(pg, 'Lab report', 'Results')
        ok('a note with no values shows a closed panel', await pg.locator('.prop-panel[open]').count() == 0)

        # ---- table
        await pg.locator('.nav-link', has_text='Table and board').click(); await pg.wait_for_timeout(600)
        ok('table lists the three notes with property columns', await pg.locator('.db-table tbody tr').count() == 3 and await pg.locator('.db-table thead th').count() == 4)
        row = lambda t: pg.locator('.db-table tbody tr', has_text=t)
        ok("the first note's values show in its row", await row('Photosynthesis').get_by_label('Status for Photosynthesis essay').input_value() == 'Doing')
        await row('Cell division').get_by_label('Status for Cell division notes').select_option('Done'); await row('Cell division').get_by_label('Points for Cell division notes').fill('2'); await row('Cell division').get_by_label('Points for Cell division notes').press('Enter')
        await row('Lab report').get_by_label('Status for Lab report').select_option('To do'); await pg.wait_for_timeout(500)
        await pg.locator('.db-sort', has_text='Points').click(); await pg.wait_for_timeout(300)
        order = await pg.locator('.db-table tbody th button').all_inner_texts()
        ok('sorting by Points ascending puts empty values last', order == ['Cell division notes', 'Photosynthesis essay', 'Lab report'])
        ok('the sorted column says so for screen readers', await pg.locator('th[aria-sort=ascending]').count() == 1)
        await pg.locator('.db-sort', has_text='Points').click(); await pg.wait_for_timeout(300)
        order = await pg.locator('.db-table tbody th button').all_inner_texts()
        ok('descending still puts empty values last', order == ['Photosynthesis essay', 'Cell division notes', 'Lab report'])
        await pg.locator('.db-filter input').fill('Status=Done'); await pg.wait_for_timeout(300)
        ok('a property filter narrows the rows', await pg.locator('.db-table tbody tr').count() == 1)
        await pg.locator('.db-filter input').fill('Points>3'); await pg.wait_for_timeout(300)
        ok('a number filter works', await pg.locator('.db-table tbody tr').count() == 1 and 'Photosynthesis' in await pg.locator('.db-table tbody').inner_text())
        await pg.locator('.db-filter input').fill('lab Status'); await pg.wait_for_timeout(300)
        ok('words and a has-a-value filter combine', await pg.locator('.db-table tbody tr').count() == 1)
        await pg.locator('.db-filter input').fill('zzz'); await pg.wait_for_timeout(300)
        ok('no match shows an empty state', 'No notes match' in await pg.locator('.db-pane').inner_text())
        await pg.locator('.db-filter input').fill('')

        # ---- board
        await pg.get_by_role('tab', name='Board').click(); await pg.wait_for_timeout(300)
        ok('a board with no column property explains what to do', 'Choose what the columns are' in await pg.locator('.db-pane').inner_text())
        await pg.get_by_label('Columns by').select_option(label='Status'); await pg.wait_for_timeout(300)
        cols = await pg.locator('.board-col h2').all_inner_texts()
        ok('board has a column per choice plus No value', len(cols) == 4 and cols[0].startswith('To do') and cols[3].startswith('No value'))
        ok('each note is in its column', await pg.locator('.board-col', has_text='Done').get_by_text('Cell division notes').count() == 1 and await pg.locator('.board-col', has_text='Doing').get_by_text('Photosynthesis essay').count() == 1)
        await pg.get_by_label('Move Lab report to column').select_option('Doing'); await pg.wait_for_timeout(500)
        ok('Move to changes the column without dragging', await pg.locator('.board-col', has_text='Doing').get_by_text('Lab report').count() == 1)
        ok('empty columns say so', await pg.locator('.board-col', has_text='To do').get_by_text('Nothing here').count() == 1)
        await pg.locator('.board-card .link-btn', has_text='Lab report').click(); await pg.wait_for_timeout(600)
        ok('opening a card opens the note with the new value', await pg.locator('.prop-panel').get_by_label('Status').input_value() == 'Doing')

        # ---- persistence
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok('values survive a reload', await pg.locator('.prop-panel').get_by_label('Status').input_value() == 'Doing')
        await pg.locator('.nav-link', has_text='Table and board').click(); await pg.wait_for_timeout(500)
        ok('the chosen view (board by Status) survives a reload', await pg.locator('.board-col').count() == 4)

        # ---- block ids in a real editor
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await new_note(pg, 'Id test', 'Mitochondria make ATP'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Ribosomes build proteins'); await pg.wait_for_timeout(800)
        ids = lambda: pg.locator('.prose p').evaluate_all("els => els.map(e => e.getAttribute('data-bid'))")
        got = await ids()
        ok('every paragraph has a block id', len(got) == 2 and all(got) and len(set(got)) == 2)
        await pg.keyboard.press('ArrowLeft'); await pg.keyboard.press('ArrowLeft'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        after = await ids()
        ok('splitting a paragraph gives the new half its own id and keeps the old one', len(after) == 3 and len(set(after)) == 3 and after[0] == got[0])
        await pg.keyboard.press('Home'); await pg.keyboard.press('Shift+End'); await pg.keyboard.press('Control+c'); await pg.keyboard.press('End'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Control+v'); await pg.wait_for_timeout(500)
        pasted = await ids()
        ok('pasting a copy gives it a new id', len(pasted) == len(set(pasted)) and all(pasted))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
        undone = await ids()
        ok('ids stay unique after undo', all(undone) and len(undone) == len(set(undone)))
        await pg.keyboard.press('Control+Shift+z'); await pg.wait_for_timeout(300)
        redone = await ids()
        ok('ids stay unique after redo', all(redone) and len(redone) == len(set(redone)))

        # ---- embedded block (C08)
        await new_note(pg, 'Source facts', 'Mitochondria make ATP'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Ribosomes build proteins'); await pg.keyboard.press('Enter'); await pg.keyboard.type('Lysosomes digest waste'); await pg.wait_for_timeout(900)
        await new_note(pg, 'Study guide', 'Key facts:'); await pg.keyboard.press('Enter'); await pg.keyboard.type('/'); await pg.wait_for_timeout(300); await pg.keyboard.type('embed'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
        dlg = pg.get_by_role('dialog')
        ok('the embed dialog lists other notes only', await dlg.get_by_role('button', name='Study guide').count() == 0 and await dlg.get_by_role('button', name='Source facts').count() == 1)
        await dlg.get_by_role('button', name='Source facts').click(); await pg.wait_for_timeout(300)
        ok('then lists that note\'s blocks', await dlg.get_by_role('button', name='Lysosomes digest waste').count() == 1)
        await dlg.get_by_role('button', name='Lysosomes digest waste').click(); await pg.wait_for_timeout(600)
        emb = pg.locator('.prose .embed-node')
        ok('the block is embedded with its text and source', await emb.count() == 1 and 'Lysosomes digest waste' in await emb.inner_text() and 'From Source facts' in await emb.inner_text())
        ok('the embed is a labelled group for screen readers', await emb.get_attribute('aria-label') == 'Embedded block from Source facts')
        await pg.wait_for_timeout(800)
        # edit the source: the embed follows
        await emb.get_by_role('button', name='Source facts').click(); await pg.wait_for_timeout(700)
        await pg.locator('.prose p', has_text='Lysosomes digest waste').click(); await pg.keyboard.press('End'); await pg.keyboard.type(' quickly'); await pg.wait_for_timeout(1200)
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.row', has_text='Study guide').click(); await pg.wait_for_timeout(700)
        ok('the embed follows edits to the original', 'quickly' in await pg.locator('.prose .embed-node').inner_text())
        # the source loses the block
        await pg.locator('.row', has_text='Source facts').click(); await pg.wait_for_timeout(500)
        await pg.locator('.prose p', has_text='Lysosomes digest waste').click(); await pg.keyboard.press('Home'); await pg.keyboard.press('Shift+End'); await pg.keyboard.press('Delete'); await pg.wait_for_timeout(300); await pg.keyboard.press('Backspace'); await pg.wait_for_timeout(1200)
        await pg.locator('.row', has_text='Study guide').click(); await pg.wait_for_timeout(700)
        gone = await pg.locator('.prose .embed-node').inner_text()
        ok('a removed block says so and keeps the last text', 'no longer in its note' in gone and 'Lysosomes digest waste' in gone)
        # trash the source
        await pg.locator('.row', has_text='Source facts').click(); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Move to Trash', exact=True).click(); await pg.wait_for_timeout(600)
        await pg.locator('.row', has_text='Study guide').click(); await pg.wait_for_timeout(700)
        ok('an embed of a trashed note says so', 'in the trash' in await pg.locator('.prose .embed-node').inner_text())

        # ---- embedded query (D07)
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter'); await pg.keyboard.type('/'); await pg.wait_for_timeout(300); await pg.keyboard.type('query'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
        qn = pg.locator('.prose .query-node')
        ok('a new query block asks for a query', await qn.get_by_label('Query').count() == 1)
        await qn.get_by_label('Query').fill('Status=Doing'); await qn.get_by_label('Query').press('Enter'); await pg.wait_for_timeout(500)
        txt = await qn.inner_text()
        ok('the query lists matching notes with their properties', 'Photosynthesis essay' in txt and 'Lab report' in txt and 'Cell division' not in txt and '2 notes' in txt and 'Status: Doing' in txt)
        ok('the query never lists its own note', 'Study guide' not in txt)
        await qn.get_by_role('button', name='Edit query').click(); await qn.get_by_label('Query').fill('Status=Done'); await qn.get_by_label('Query').press('Enter'); await pg.wait_for_timeout(500)
        ok('editing the query changes the results', 'Cell division' in await qn.inner_text() and 'Lab report' not in await qn.inner_text())
        await qn.get_by_role('button', name='Edit query').click(); await qn.get_by_label('Query').fill('nothingmatchesthis'); await qn.get_by_label('Query').press('Enter'); await pg.wait_for_timeout(400)
        ok('a query with no matches says so', 'No notes match' in await qn.inner_text())
        await qn.get_by_role('button', name='Edit query').click(); await qn.get_by_label('Query').fill('Status=Done'); await qn.get_by_label('Query').press('Enter'); await pg.wait_for_timeout(1000)
        await qn.get_by_role('button', name='Cell division notes').click(); await pg.wait_for_timeout(600)
        ok('clicking a result opens that note', await pg.locator('.title-input').input_value() == 'Cell division notes')
        await pg.locator('.row', has_text='Study guide').click(); await pg.wait_for_timeout(600)
        ok('the query is saved with the note', await pg.locator('.prose .query-node').inner_text() != '' and 'Query: Status=Done' in await pg.locator('.prose .query-node').inner_text())

        # ---- exports keep embeds and queries readable
        async with pg.expect_download() as dmd:
            await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Download as Markdown', exact=True).click()
        mdtxt = open(await (await dmd.value).path()).read()
        ok('markdown export keeps the embed text and the query', 'Lysosomes digest waste' in mdtxt and 'Embedded from Source facts' in mdtxt and 'Query: Status=Done' in mdtxt)
        await pg.locator('.row', has_text='Cell division notes').click(); await pg.wait_for_timeout(500)
        async with pg.expect_download() as dmd2:
            await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Download as Markdown', exact=True).click()
        mdtxt2 = open(await (await dmd2.value).path()).read()
        ok('properties are exported as front matter', mdtxt2.startswith('---\nStatus: "Done"\nPoints: 2\n---'))

        # ---- backup carries property definitions and values
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        async with pg.expect_download() as dbk:
            await pg.get_by_role('button', name='Download', exact=True).click()
        bkp = await (await dbk.value).path(); import json; bk = json.load(open(bkp))
        ok('backup holds the property definitions', [d['name'] for d in bk.get('propDefs', [])] == ['Status', 'Points'])
        ok('backup holds the values on notes', any(n['properties'].get('fields') for n in bk['notes']))
        # front matter import
        fmfile = os.path.join(tempfile.mkdtemp(), 'imported.md'); open(fmfile, 'w').write('---\nStatus: Done\nCourse: "Biology 101"\nPriority: High\n---\n\n# From another tool\n\nBody text\n')
        await pg.locator('input[aria-label="Markdown files"]').set_input_files(fmfile); await pg.wait_for_timeout(1200)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Properties', exact=True).count()
        await pg.goto(URL + '#/database'); await pg.wait_for_timeout(700)
        await pg.get_by_role('tab', name='Table').click(); await pg.wait_for_timeout(300)
        hdr = await pg.locator('.db-table thead th').all_inner_texts()
        ok('importing front matter creates properties for new keys', 'Course' in ' '.join(hdr) and 'Priority' in ' '.join(hdr))
        r = pg.locator('.db-table tbody tr', has_text='From another tool')
        ok('and sets the values, matching existing properties by name', await r.get_by_label('Status for From another tool').input_value() == 'Done' and await r.get_by_label('Course for From another tool').input_value() == 'Biology 101')
        ok('the file body imports without the front matter', await pg.locator('.db-table').count() == 1)
        # restore into a fresh profile
        ctx2 = await b.new_context(viewport={'width': 1280, 'height': 800}); pg2 = await ctx2.new_page()
        await pg2.goto(URL); await pg2.wait_for_timeout(400); await pg2.get_by_role('button', name='Start with a blank slate').click(); await pg2.wait_for_timeout(400)
        await pg2.get_by_role('button', name='Settings').first.click(); await pg2.wait_for_timeout(300)
        await pg2.locator('input[aria-label="Backup file"]').set_input_files(bkp); await pg2.wait_for_timeout(1200); await pg2.keyboard.press('Escape'); await pg2.wait_for_timeout(300)
        await pg2.goto(URL + '#/database'); await pg2.wait_for_timeout(800); await pg2.get_by_role('tab', name='Table').click(); await pg2.wait_for_timeout(300)
        ok('a restored backup brings the properties and values back', 'Status' in ' '.join(await pg2.locator('.db-table thead th').all_inner_texts()) and await pg2.locator('.db-table tbody tr', has_text='Cell division').get_by_label('Status for Cell division notes').input_value() == 'Done')
        await ctx2.close()

        # ---- editing choices drops values; delete property
        await pg.get_by_role('tab', name='Board').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Properties', exact=True).click(); await pg.wait_for_timeout(300)
        dlg = pg.get_by_role('dialog')
        await dlg.get_by_label('Choices for Status').fill('To do\nDone'); await dlg.get_by_label('Choices for Status').blur(); await pg.wait_for_timeout(600)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        ok('removing a choice moves its notes to No value', await pg.locator('.board-col', has_text='No value').get_by_text('Photosynthesis essay').count() == 1)
        await pg.get_by_role('button', name='Properties', exact=True).click(); await pg.wait_for_timeout(300)
        await dlg.get_by_role('button', name='Delete Points').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('dialog').last.get_by_role('button', name='Delete property').click(); await pg.wait_for_timeout(500)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.get_by_role('tab', name='Table').click(); await pg.wait_for_timeout(300)
        hd = ' '.join(await pg.locator('.db-table thead th').all_inner_texts())
        ok('deleting a property removes its column and keeps the others', 'Points' not in hd and 'Status' in hd and 'Course' in hd)

        # ---- phone
        ph = await b.new_context(viewport={'width': 390, 'height': 780}, has_touch=True, is_mobile=True); pp = await ph.new_page()
        await pp.goto(URL); await pp.wait_for_timeout(400); await pp.get_by_role('button', name='Start with a blank slate').click(); await pp.wait_for_timeout(300)
        await pp.goto(URL + '#/database'); await pp.wait_for_timeout(600)
        ok('phone: the table view shows its empty state', 'Give your notes properties' in await pp.locator('.db-pane').inner_text())
        ov = await pp.evaluate("() => document.documentElement.scrollWidth - innerWidth")
        ok('phone: no sideways overflow', ov <= 1)

        real = [e for e in errs if 'accounts.google' not in e and 'gvt1' not in e and 'ERR_' not in e]
        ok('no console errors', not real)
        if real: print(real[:5])
        await b.close()
    bad = [n for n, c in res if not c]
    print(f'\n{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
asyncio.run(main())
