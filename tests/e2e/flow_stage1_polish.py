"""Stage 1 polish: code highlighting, Markdown source mode, share target, list filters. Needs the preview server on 4173 (npm run build first)."""
import asyncio, os
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
BASE = 'http://localhost:4173/'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

async def new_note(pg, title):
    await pg.locator('.new-btn').click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()
async def menu(pg, name):
    await pg.get_by_role('button', name='More actions').click()
    await pg.get_by_role('menuitem', name=name).click()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text else None)
        await pg.goto(BASE); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)

        # ---- B05 syntax highlighting
        await new_note(pg, 'Code')
        await pg.get_by_role('button', name='Code block').click()
        ok('language picker appears inside a code block', await pg.get_by_label('Code language').count() == 1)
        await pg.get_by_label('Code language').select_option('python')
        await pg.locator('.prose pre').click()
        await pg.keyboard.type('def hello(x):\n  return "hi"  # greet')
        await pg.wait_for_timeout(300)
        ok('Python keywords are coloured', await pg.locator('.prose pre .hljs-keyword').count() >= 2)
        ok('strings and comments are coloured', await pg.locator('.prose pre .hljs-string').count() >= 1 and await pg.locator('.prose pre .hljs-comment').count() >= 1)
        ok('the code text itself is unchanged', 'def hello(x):' in await pg.locator('.prose pre').inner_text())
        await pg.get_by_label('Code language').select_option('')
        await pg.wait_for_timeout(200)
        ok('Plain text turns the colours off', await pg.locator('.prose pre .hljs-keyword').count() == 0)
        await pg.get_by_label('Code language').select_option('python')

        # ---- B02 Markdown source mode
        await menu(pg, 'Markdown source…')
        ta = pg.get_by_role('textbox', name='Markdown text')
        ok('source mode shows the note as Markdown', '```python' in await ta.input_value() and 'def hello' in await ta.input_value())
        await ta.fill('# Code\n\nPlain **bold** text\n\n- one\n- two\n')
        await pg.get_by_role('button', name='Apply', exact=True).click(); await pg.wait_for_timeout(500)
        ok('Apply puts the edited Markdown into the editor', await pg.locator('.prose strong').inner_text() == 'bold' and await pg.locator('.prose li').count() == 2)
        ok('the old code block is gone', await pg.locator('.prose pre').count() == 0)
        await menu(pg, 'Markdown source…'); await pg.get_by_role('button', name='Cancel').click()
        ok('Cancel closes without changes', await pg.locator('.prose strong').count() == 1)

        # ---- D02 filters
        await new_note(pg, 'Plan')
        await pg.get_by_role('button', name='Checklist').click(); await pg.keyboard.type('buy milk'); await pg.wait_for_timeout(300)
        await pg.locator('.back-btn').click() if await pg.locator('.back-btn').is_visible() else None
        rows = lambda: pg.locator('.rows .row').count()
        before = await rows()
        await pg.get_by_role('button', name='Filter', exact=False).first.click()
        await pg.get_by_role('button', name='Checklists').click(); await pg.wait_for_timeout(200)
        ok('filter by Checklists keeps only notes with a checklist', 0 < await rows() < before)
        ok('the active filter is announced on the button', 'Filter (1)' in await pg.locator('.filter-bar .fchip').first.inner_text())
        await pg.get_by_role('button', name='Code', exact=True).click(); await pg.wait_for_timeout(200)
        ok('two filters that match nothing show a message', await rows() == 0 and await pg.get_by_text('No notes match these filters.').count() == 1)
        await pg.get_by_role('button', name='Clear filters').click(); await pg.wait_for_timeout(200)
        ok('Clear filters brings every note back', await rows() == before)

        # ---- A09 share target
        await pg.goto(BASE + '?title=Shared%20page&text=Quote%20from%20an%20app&url=https%3A%2F%2Fexample.com%2Fx'); await pg.wait_for_timeout(900)
        ok('opening from the share sheet makes a note with the shared title', await pg.locator('.title-input').input_value() == 'Shared page')
        ok('the shared text is in the note', 'Quote from an app' in await pg.locator('.prose').inner_text())
        ok('the shared address is a link', await pg.locator('.prose a[href="https://example.com/x"]').count() == 1)
        ok('the address bar is cleaned so a reload does not share twice', '?' not in pg.url)
        await pg.reload(); await pg.wait_for_timeout(700)
        await pg.goto(BASE + '#/all'); await pg.wait_for_timeout(500)
        ok('reloading does not create a second copy', await pg.locator('.rows .row', has_text='Shared page').count() == 1)
        await pg.goto(BASE + '?text=javascript:alert(1)'); await pg.wait_for_timeout(700)
        ok('a script address is kept as plain text, not a link', await pg.locator('.prose a').count() == 0)
        man = await pg.evaluate("fetch('manifest.webmanifest').then(r => r.json())")
        ok('the manifest declares the share target', man.get('share_target', {}).get('params', {}).get('url') == 'url')

        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    bad = [n for n, c in res if not c]
    print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
