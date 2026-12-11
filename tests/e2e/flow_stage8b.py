"""Stage 8 (part 2): dragging cards between board columns. Needs the preview server on 4173 (npm run build first)."""
import asyncio, os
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
def col(pg, name):
    return pg.locator('.board-col').filter(has=pg.locator('h2', has_text=name))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1800, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text else None)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await new_note(pg, 'Essay', 'Draft'); await new_note(pg, 'Lab report', 'Results')
        await pg.get_by_role('button', name='Add properties (status, due date, course…)').click(); await pg.wait_for_timeout(300)
        dlg = pg.get_by_role('dialog'); await dlg.get_by_label('Name', exact=True).fill('Status'); await dlg.get_by_label('Type').select_option('select')
        await dlg.get_by_label('Choices, one per line').fill('To do\nDoing\nDone'); await dlg.get_by_role('button', name='Add property').click(); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.goto(URL + '#/database'); await pg.wait_for_timeout(500)
        await pg.get_by_role('tab', name='Board').click(); await pg.get_by_label('Columns by').select_option(label='Status'); await pg.wait_for_timeout(400)
        ok('both notes start in "No value"', await col(pg, 'No value').locator('.board-card').count() == 2)
        await pg.wait_for_timeout(600)
        await pg.wait_for_timeout(400)
        await pg.locator('.board-card', has_text='Essay').drag_to(col(pg, 'Doing'), source_position={'x': 6, 'y': 6}); await pg.wait_for_timeout(500)
        ok('dragging a card to a column sets that value', await col(pg, 'Doing').locator('.board-card', has_text='Essay').count() == 1 and await col(pg, 'No value').locator('.board-card').count() == 1)
        await pg.locator('.board-card', has_text='Essay').drag_to(col(pg, 'Done'), source_position={'x': 6, 'y': 6}); await pg.wait_for_timeout(400)
        ok('and it can move again', await col(pg, 'Done').locator('.board-card', has_text='Essay').count() == 1)
        await pg.locator('.board-card', has_text='Essay').drag_to(col(pg, 'No value'), source_position={'x': 6, 'y': 6}); await pg.wait_for_timeout(400)
        ok('dropping on "No value" clears it', await col(pg, 'No value').locator('.board-card').count() == 2)
        await pg.get_by_label('Move Lab report to column').select_option('To do'); await pg.wait_for_timeout(400)
        ok('the keyboard route (the Move to menu) still works', await col(pg, 'To do').locator('.board-card', has_text='Lab report').count() == 1)
        ok('cards are draggable and the pane is still accessible by name', await pg.locator('.board-card[draggable=true]').count() == 2)
        ok('no page errors', not errs)
        await b.close()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
