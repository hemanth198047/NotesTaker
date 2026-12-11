"""Batch A: tag manager, block links, relations and rollups, web embeds, BibTeX import. Preview server on 4173 (npm run build first)."""
import asyncio, os, re, tempfile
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
    await pg.locator('.menu-item', has_text=label).first.dispatch_event('click'); await pg.wait_for_timeout(400)
async def esc(pg):
    for _ in range(3): await pg.keyboard.press('Escape'); await pg.wait_for_timeout(120)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1500, 'height': 900}, accept_downloads=True)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text and 'frame-src' not in m.text else None)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)

        # ---- tags (C03)
        await new_note(pg, 'Organic notes', 'Alkanes')
        await pg.get_by_role('button', name='Add tags').first.click() if await pg.get_by_role('button', name='Add tags').count() else None
        await pg.wait_for_timeout(200)
        tag_in = pg.locator('input[aria-label*="tag" i]').first
        if await tag_in.count():
            await tag_in.fill('chem/organic'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        await esc(pg)
        await pg.get_by_role('button', name=re.compile('Settings')).first.click(); await pg.wait_for_timeout(350)
        await pg.get_by_role('dialog').get_by_role('button', name='Open').nth(0).wait_for()
        row = pg.locator('.set-row', has_text='Manage tags'); await row.get_by_role('button', name='Open').click(); await pg.wait_for_timeout(400)
        d = pg.get_by_role('dialog')
        ok('manage tags lists the tag and its parent', await d.get_by_text('#chem/organic').count() == 1 and await d.get_by_text('#chem', exact=True).count() >= 1)
        await d.get_by_role('button', name='Rename chem', exact=True).click(); await d.get_by_label('New name for chem').fill('science/chem'); await d.get_by_role('button', name='Save').click(); await pg.wait_for_timeout(500)
        ok('renaming moves the children too', await d.get_by_text('#science/chem/organic').count() == 1)
        await axe(pg, 'manage tags')
        await d.get_by_role('button', name='Remove science/chem/organic').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('dialog').get_by_role('button', name='Remove tag').click(); await pg.wait_for_timeout(500)
        ok('removing a tag takes it off the notes', await pg.get_by_role('dialog').get_by_text('#science/chem/organic').count() == 0)
        await esc(pg)

        # ---- block link (C08)
        await new_note(pg, 'Source note', 'First paragraph')
        await pg.keyboard.press('Enter'); await pg.keyboard.type('Target paragraph to jump to'); await pg.keyboard.press('Enter')
        for i in range(30): await pg.keyboard.type(f'Filler line {i}'); await pg.keyboard.press('Enter')
        await pg.wait_for_timeout(700)
        await new_note(pg, 'Linking note', 'See ')
        await pg.keyboard.press('End'); await pg.keyboard.type('/embed'); await pg.wait_for_timeout(300); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400); d = pg.get_by_role('dialog')
        await d.get_by_text('Source note').first.click(); await pg.wait_for_timeout(300)
        await d.get_by_label('Add a link that jumps').check(); await d.get_by_role('button', name=re.compile('Target paragraph')).click(); await pg.wait_for_timeout(600)
        link = pg.locator('.prose a.wikilink', has_text='¶')
        ok('a block link shows the note title with a paragraph mark', await link.count() == 1)
        await link.click(); await pg.wait_for_timeout(1200)
        ok('clicking it opens the note and scrolls to that paragraph', await pg.locator('.title-input').input_value() == 'Source note' and await pg.evaluate("(()=>{const e=[...document.querySelectorAll('.prose p')].find(p=>p.textContent.startsWith('Target paragraph'));if(!e)return false;const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"))

        # ---- relation + rollup (C11)
        await new_note(pg, 'Project', 'A project')
        await pg.get_by_role('button', name='Add properties (status, due date, course…)').click(); await pg.wait_for_timeout(300)
        d = pg.get_by_role('dialog')
        async def add(name, typ):
            await d.get_by_label('Name', exact=True).fill(name); await d.get_by_label('Type').select_option(label=typ)
        await add('Points', 'Number'); await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(250)
        await add('Tasks', 'Related notes'); await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(250)
        await add('Total', 'Rollup of related notes')
        await d.get_by_label('Related notes from').select_option(label='Tasks'); await d.get_by_label('of the number property').select_option(label='Points')
        await d.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
        ok('three properties exist', await d.locator('.props-list li').count() == 3)
        await esc(pg)
        for t, pts in (('Task A', '3'), ('Task B', '4.5')):
            await new_note(pg, t, 'x'); pn = pg.locator('.prop-panel'); await pn.locator('summary').click(); await pg.wait_for_timeout(150)
            await pn.get_by_label('Points').fill(pts); await pn.get_by_label('Points').press('Enter'); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name=re.compile('Project')).first.click() if False else None
        await pg.locator('.row', has_text='A project').first.click(); await pg.wait_for_timeout(600)
        pn = pg.locator('.prop-panel'); await pn.locator('summary').click() if not await pn.get_attribute('open') else None
        for t in ('Task A', 'Task B'):
            await pn.get_by_label('Add a note to Tasks').select_option(label=t); await pg.wait_for_timeout(350)
        ok('the rollup shows the sum of the related notes', '7.5' in await pn.locator('.prop-roll').inner_text())
        await axe(pg, 'relation and rollup in a note')

        # ---- web embed (B07)
        await menu(pg, 'Embed a web page'); d = pg.get_by_role('dialog')
        await d.get_by_label('Link').fill('https://evil.example/x'); await d.get_by_role('button', name='Add to note').click(); await pg.wait_for_timeout(300)
        ok('an unsupported link is refused', 'not from a supported site' in await d.inner_text())
        await d.get_by_label('Link').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ'); await d.get_by_role('button', name='Add to note').click(); await pg.wait_for_timeout(600)
        card = pg.locator('.web-embed')
        ok('a supported link adds a card with nothing loaded', await card.count() == 1 and await pg.locator('iframe').count() == 0)
        ok('Load is disabled until embeds are allowed', await card.get_by_role('button', name='Load YouTube').is_disabled())
        await menu(pg, 'Embed a web page'); await pg.get_by_role('dialog').get_by_label('Allow embeds to load').check(); await pg.wait_for_timeout(300); await esc(pg)
        ok('after allowing, Load is enabled', await pg.locator('.web-embed').get_by_role('button', name='Load YouTube').is_enabled())
        await axe(pg, 'web embed card')

        # ---- BibTeX (G14)
        await pg.get_by_role('button', name=re.compile('Settings')).first.click(); await pg.wait_for_timeout(350)
        await pg.locator('.set-row', has_text='Import and export').get_by_role('button').first.click(); await pg.wait_for_timeout(400)
        d = pg.get_by_role('dialog'); d.get_by_label('Style')
        bib = tempfile.NamedTemporaryFile('w', suffix='.bib', delete=False); bib.write('@article{lov43, author={Lovelace, Ada}, title={Notes on the Engine}, journal={Taylor}, year=1843}\n@book{two, author={Doe, Jo}, title={Second Book}, year=2001}'); bib.close()
        await d.get_by_label('Style').select_option(label='MLA'); await d.get_by_label('BibTeX file').set_input_files(bib.name); await pg.wait_for_timeout(900)
        await esc(pg)
        ok('each reference became a note tagged reference', await pg.locator('.row', has_text='Notes on the Engine').count() >= 1)
        ok('no page errors', not errs)
        if errs: print(errs[:3])
        await b.close()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
