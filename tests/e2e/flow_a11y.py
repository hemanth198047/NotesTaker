"""Batch G: keyboard and screen-reader structure audit (L03). Preview server on 4173 (npm run build first).
Checks what can be checked by machine: landmarks, page language and title, every tab stop has a name and a visible focus ring,
dialogs trap focus and give it back, announcements live in a polite live region. A human screen-reader pass is still needed."""
import asyncio, os, sys
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome'); URL = 'http://localhost:4173/'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

STOP = """() => { const e = document.activeElement; if (!e || e === document.body) return null;
  const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
  const name = (e.getAttribute('aria-label') || e.getAttribute('title') || (e.labels && e.labels[0] && e.labels[0].textContent) || e.textContent || e.getAttribute('placeholder') || '').trim();
  const labelled = e.getAttribute('aria-labelledby') ? (document.getElementById(e.getAttribute('aria-labelledby'))?.textContent || '').trim() : '';
  const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
  return { tag: e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : ''), name: (name || labelled).slice(0, 40), ring: !!ring, visible: r.width > 0 && r.height > 0, inDialog: !!e.closest('[role=dialog]') }; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 900}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(600)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(900)
        ok('the page has a language and a title', await pg.evaluate("() => !!document.documentElement.lang && document.title.trim().length > 0"))
        ok('there is a main region and a navigation region', await pg.evaluate("() => !!document.querySelector('main, [role=main]') && !!document.querySelector('nav, [role=navigation]')"))
        ok('announcements go to a polite live region', await pg.evaluate("() => !!document.querySelector('[aria-live=polite], [role=status]')"))
        for view in ('all', 'tasks', 'calendar', 'courses', 'database', 'canvas'):
            await pg.evaluate(f"location.hash = '#/{view}'"); await pg.wait_for_timeout(700)
            await pg.evaluate("() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); }")
            bad = []; seen = set(); n = 0
            for _ in range(70):
                await pg.keyboard.press('Tab'); s = await pg.evaluate(STOP); n += 1
                if not s: continue
                key = (s['tag'], s['name'])
                if key in seen and len(seen) > 5 and s['tag'] == 'body': break
                seen.add(key)
                if not s['visible']: continue
                if not s['name']: bad.append(f"no name: {s['tag']}")
                if not s['ring']: bad.append(f"no focus ring: {s['tag']} {s['name']}")
            ok(f'{view}: every tab stop has a name and a visible focus ring ({len(seen)} stops)', not bad and len(seen) > 5)
            if bad: print('   ', sorted(set(bad))[:8])
        # dialogs
        await pg.evaluate("location.hash = '#/all'"); await pg.wait_for_timeout(500)
        opener = pg.get_by_role('button', name='Settings').first; await opener.focus(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(600)
        ok('opening a dialog moves focus into it', await pg.evaluate("() => !!document.activeElement.closest('[role=dialog]')"))
        outside = 0
        for _ in range(60):
            await pg.keyboard.press('Tab'); await pg.wait_for_timeout(15)
            if not await pg.evaluate("() => !!document.activeElement.closest('[role=dialog]')"): outside += 1
        ok('Tab stays inside the dialog', outside == 0)
        ok('the dialog is announced as a modal dialog with a name', await pg.evaluate("() => { const d = document.querySelector('[role=dialog]'); return !!d && (d.getAttribute('aria-modal') === 'true') && !!(d.getAttribute('aria-label') || d.getAttribute('aria-labelledby')); }"))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(500)
        ok('Escape closes it and gives focus back', await pg.evaluate("() => !document.querySelector('[role=dialog]') && document.activeElement && document.activeElement !== document.body"))
        ok('no page errors', not errs)
        await b.close()
    failed = [n for n, c in res if not c]; print(f'{len(res) - len(failed)}/{len(res)} passed')
    if failed: print('FAILED:', failed); sys.exit(1)
asyncio.run(main())
