"""L05 / L09: the app shell loads with no network after the first visit, and keeps working. Needs the preview server on 4173."""
import asyncio, os
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 800}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
        ok('a service worker takes control', await pg.evaluate("navigator.serviceWorker.ready.then(r => !!r.active)"))
        await pg.reload(); await pg.wait_for_timeout(800)
        await pg.locator('.new-btn').click(); await pg.wait_for_timeout(400)
        await pg.locator('.title-input').fill('Written offline'); await pg.locator('.prose').click(); await pg.keyboard.type('still works'); await pg.wait_for_timeout(1500)
        await ctx.set_offline(True)
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok('the app opens offline after a reload', await pg.locator('.list-pane').count() == 1)
        ok('the offline banner or indicator is shown', await pg.get_by_text('offline', exact=False).count() > 0)
        await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(500)
        ok('notes are still there offline', await pg.locator('.rows .row', has_text='Written offline').count() == 1)
        await pg.locator('.rows .row', has_text='Written offline').click(); await pg.wait_for_timeout(400)
        await pg.locator('.prose').click(); await pg.keyboard.type(' and more'); await pg.wait_for_timeout(500)
        ok('editing works offline', 'and more' in await pg.locator('.prose').inner_text())
        await pg.goto('http://localhost:4173/#/settings-does-not-exist'); await pg.wait_for_timeout(400)
        ok('an unknown address falls back to the note list', await pg.locator('.list-pane').count() == 1)
        await ctx.set_offline(False)
        ok('no page errors', not errs)
        await b.close()
    bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
