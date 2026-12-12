"""The phone app's PDF page: opens a PDF handed over in chunks, shows its text, takes a highlight, removes it. Needs `npm run build:editor` first."""
import asyncio, base64, json, os, re, sys, tempfile
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
src = open('mobile/src/pdfHtml.ts', encoding='utf8').read()
HTML = json.loads(re.search(r'PDF_HTML = (".*");\s*$', src, re.S).group(1))
from reportlab.pdfgen import canvas
f = os.path.join(tempfile.mkdtemp(), 't.pdf'); c = canvas.Canvas(f)
c.setFont('Helvetica', 18); c.drawString(72, 700, 'Mitochondria make ATP for the cell.'); c.drawString(72, 660, 'The nucleus holds the DNA.'); c.showPage()
c.setFont('Helvetica', 18); c.drawString(72, 700, 'Second page about ribosomes.'); c.showPage(); c.save()
B64 = base64.b64encode(open(f, 'rb').read()).decode()
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 390, 'height': 800}, has_touch=True)).new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script("window.__out = []; window.ReactNativeWebView = { postMessage: (s) => window.__out.push(JSON.parse(s)) };")
        await pg.route('http://app.test/', lambda r: r.fulfill(status=200, content_type='text/html', body=HTML)); await pg.goto('http://app.test/'); await pg.wait_for_timeout(800)
        out = lambda: pg.evaluate('window.__out')
        send = lambda m: pg.evaluate('(m) => window.NC.receive(JSON.stringify(m))', m)
        ok('the page says it is ready', any(m['t'] == 'ready' for m in await out()))
        await send({'t': 'init', 'theme': 'light', 'highlights': []})
        n = 4; size = -(-len(B64) // n)
        for i in range(n): await send({'t': 'chunk', 'i': i, 'n': n, 'data': B64[i * size:(i + 1) * size]})
        await pg.wait_for_function("window.__out.some(m => m.t === 'pages')", timeout=20000); await pg.wait_for_timeout(1200)
        ok('it reports two pages', any(m['t'] == 'pages' and m['n'] == 2 for m in await out()))
        ok('the page text is selectable text', 'Mitochondria' in await pg.locator('#tx').inner_text())
        ok('the page label says page 1 of 2', 'Page 1 of 2' in await pg.locator('#pg').inner_text())
        await pg.evaluate("""() => { const span = [...document.querySelectorAll('#tx span')].find(s => s.textContent.includes('Mitochondria')); const r = document.createRange(); r.selectNodeContents(span); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); }""")
        await pg.wait_for_timeout(200)
        ok('selecting text enables the highlight button', not await pg.locator('#add').is_disabled())
        await pg.fill('#note', 'key fact'); await pg.locator('#add').click(); await pg.wait_for_timeout(300)
        hl = [m for m in await out() if m['t'] == 'highlights'][-1]['list']
        ok('a highlight is sent to the phone with page, rectangles, quote and note', len(hl) == 1 and hl[0]['page'] == 1 and hl[0]['quote'].startswith('Mitochondria') and hl[0]['note'] == 'key fact' and len(hl[0]['rects']) >= 1)
        ok('the highlight is painted on the page and listed', await pg.locator('.hl').count() >= 1 and 'key fact' in await pg.locator('#list').inner_text())
        await pg.locator('#next').click(); await pg.wait_for_timeout(900)
        ok('next page shows page 2 text and no highlight', 'ribosomes' in await pg.locator('#tx').inner_text() and await pg.locator('.hl').count() == 0)
        await pg.get_by_role('button', name='Remove highlight on page 1').click(); await pg.wait_for_timeout(200)
        ok('removing a highlight tells the phone', [m for m in await out() if m['t'] == 'highlights'][-1]['list'] == [])
        ok('no page errors', not errs); print('errors:', errs)
        await b.close()
asyncio.run(main()); bad = [n for n, c in res if not c]; print(f'{len(res) - len(bad)}/{len(res)} passed'); sys.exit(1 if bad else 0)
