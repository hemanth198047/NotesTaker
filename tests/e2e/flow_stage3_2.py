"""Stage 3.2: pictures, attachments, PDF reading and highlights, text recognition, picture-hiding cards, search, backup."""
import asyncio, os, re, json, sys, tempfile
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4173/'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures32 import make_fixtures

async def new_note(pg, title):
    await pg.locator('.new-btn').click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()

async def menu(pg, name):
    await pg.get_by_role('button', name='More actions').click()
    await pg.get_by_role('menuitem', name=name).click()

async def until(pg, js, timeout=20000):
    # Poll with evaluate: wait_for_function evals a string, which the production CSP (correctly) forbids.
    import time
    t = time.time()
    while time.time() - t < timeout / 1000:
        if await pg.evaluate(js): return True
        await pg.wait_for_timeout(250)
    raise TimeoutError(js)

async def stored_files(pg):
    return await pg.evaluate("""async () => {
      const dbs = await indexedDB.databases(); const out = [];
      for (const d of dbs) { const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); });
        if (!db.objectStoreNames.contains('files')) { db.close(); continue; }
        const all = await new Promise((r) => { const q = db.transaction('files').objectStore('files').getAll(); q.onsuccess = () => r(q.result); });
        for (const f of all) { const buf = new Uint8Array(await f.blob.arrayBuffer()); let txt = ''; for (let i = 0; i < Math.min(buf.length, 4096); i++) txt += String.fromCharCode(buf[i]);
          out.push({ name: f.name, mime: f.mime, size: f.blob.size, w: f.w, h: f.h, head: txt, ink: (f.ink || []).length, hasExif: txt.includes('Exif'), hasCam: txt.includes('SecretCamCo') }); }
        db.close(); }
      return out; }""")

async def main():
    d = tempfile.mkdtemp(); make_fixtures(d)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await new_note(pg, 'Cell biology')
        await pg.keyboard.type('Intro paragraph'); await pg.keyboard.press('Enter')

        # ---- E01 pictures
        await pg.locator('input[aria-label="Choose pictures"]').set_input_files(f'{d}/text.png'); await pg.wait_for_timeout(900)
        fig = pg.locator('.prose figure.img-node')
        ok('a chosen picture appears in the note', await fig.count() == 1)
        ok('the picture actually loads', await fig.locator('img').evaluate('i => i.complete && i.naturalWidth > 0'))
        ok('the picture can be reached by keyboard and has a label', await fig.get_attribute('tabindex') == '0' and 'Picture' in (await fig.get_attribute('aria-label') or ''))
        await pg.locator('input[aria-label="Choose pictures"]').set_input_files(f'{d}/photo.jpg'); await pg.wait_for_timeout(900)
        await pg.locator('input[aria-label="Choose pictures"]').set_input_files(f'{d}/big.png'); await pg.wait_for_timeout(1200)
        ok('three pictures in the note', await pg.locator('.prose figure.img-node').count() == 3)
        files = await stored_files(pg)
        jpg = next((f for f in files if f['name'] == 'photo.jpg'), None); big = next((f for f in files if f['name'] == 'big.png'), None)
        ok('camera and GPS data is removed from a stored photo', jpg and not jpg['hasExif'] and not jpg['hasCam'])
        ok('a large picture is shrunk to at most 2048 px', big and max(big['w'], big['h']) <= 2048 and big['w'] / big['h'] > 2.9)
        await pg.locator('input[aria-label="Choose pictures"]').set_input_files(f'{d}/vector.svg'); await pg.wait_for_timeout(600)
        ok('SVG is refused with an explanation', await pg.locator('.toast', has_text='SVG').count() >= 1 and not any(f['name'] == 'vector.svg' for f in await stored_files(pg)))

        # ---- paste and drop
        png_b64 = __import__('base64').b64encode(open(f'{d}/photo.jpg', 'rb').read()).decode()
        js = """([kind, b64]) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
          const dt = new DataTransfer(); dt.items.add(new File([u], 'pasted.jpg', { type: 'image/jpeg' }));
          const el = document.querySelector('.prose p'); const r = el.getBoundingClientRect(); const ev = new MouseEvent(kind, { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + r.height / 2 });
          Object.defineProperty(ev, kind === 'paste' ? 'clipboardData' : 'dataTransfer', { value: dt }); el.dispatchEvent(ev); }"""
        before = await pg.locator('.prose figure.img-node').count()
        await pg.locator('.prose p').first.click(); await pg.evaluate(js, ['paste', png_b64]); await pg.wait_for_timeout(1200)
        ok('pasting a picture adds it', await pg.locator('.prose figure.img-node').count() == before + 1)
        await pg.evaluate(js, ['drop', png_b64]); await pg.wait_for_timeout(1200)
        ok('dropping a picture adds it', await pg.locator('.prose figure.img-node').count() == before + 2)
        for _ in range(2):
            await pg.locator('.prose figure.img-node').first.click(); await pg.wait_for_timeout(400)  # pasted ones sit before the originals
            await pg.get_by_role('dialog').get_by_role('button', name='Delete picture').click(); await pg.wait_for_timeout(500)
        ok('pasted pictures can be deleted again', await pg.locator('.prose figure.img-node').count() == before)

        # ---- E11 text recognition, E13 annotation, G11 occlusion on the text picture
        await fig.first.focus(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(500)
        dlg = pg.get_by_role('dialog')
        ok('Enter on a picture opens its dialog', await dlg.count() == 1 and 'text.png' in await dlg.inner_text())
        await dlg.get_by_role('tab', name='Read text').click()
        await dlg.get_by_role('button', name='Read text').last.click()
        await until(pg, "!!document.querySelector('.ocr-text') && document.querySelector('.ocr-text').value.length > 5", 90000)
        txt = (await dlg.locator('.ocr-text').input_value()).upper()
        ok('text in the picture is read (PHOTOSYNTHESIS)', 'PHOTOSYNTHESIS' in txt)
        ok('second line is read (CHLOROPLAST)', 'CHLOROPLAST' in txt)
        await dlg.get_by_role('button', name='Save for search').click(); await pg.wait_for_timeout(500)
        await dlg.get_by_role('tab', name='Draw').click()
        stage = dlg.locator('.ink-stage canvas'); bb = await stage.bounding_box()
        async def ink_count(): return max([f['ink'] for f in await stored_files(pg)] + [0])
        await pg.mouse.move(bb['x'] + bb['width'] * .2, bb['y'] + bb['height'] * .2); await pg.mouse.down()
        await pg.mouse.move(bb['x'] + bb['width'] * .5, bb['y'] + bb['height'] * .4, steps=6); await pg.mouse.move(bb['x'] + bb['width'] * .8, bb['y'] + bb['height'] * .2, steps=6); await pg.mouse.up(); await pg.wait_for_timeout(400)
        ok('a pen stroke is drawn on the picture', await ink_count() == 1)
        await dlg.get_by_role('button', name='Pen #1D5FA8').click(); await pg.wait_for_timeout(200); bb = await stage.bounding_box()
        await pg.mouse.move(bb['x'] + bb['width'] * .2, bb['y'] + bb['height'] * .7); await pg.mouse.down(); await pg.mouse.move(bb['x'] + bb['width'] * .6, bb['y'] + bb['height'] * .8, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(300)
        ok('a second stroke in another colour', await ink_count() == 2)
        await dlg.get_by_role('button', name='Undo stroke').click(); await pg.wait_for_timeout(300)
        ok('undo removes the last stroke', await ink_count() == 1)
        await dlg.get_by_role('tab', name='Hide labels').click(); await pg.wait_for_timeout(200)
        stage = dlg.locator('.img-stage'); bb = await stage.bounding_box()  # the dialog is centred, so the picture moves when the panel below changes height
        for (x0, y0, x1, y1) in [(.03, .1, .55, .45), (.03, .5, .45, .85)]:
            await pg.mouse.move(bb['x'] + bb['width'] * x0, bb['y'] + bb['height'] * y0); await pg.mouse.down()
            await pg.mouse.move(bb['x'] + bb['width'] * x1, bb['y'] + bb['height'] * y1, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(250)
        ok('two hidden boxes are marked', await dlg.locator('.occ-box.occ-edit').count() == 2)
        await dlg.locator('.img-stage').focus(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        ok('Enter adds a box from the keyboard', await dlg.locator('.occ-box.occ-edit').count() == 3)
        await dlg.get_by_role('button', name='Remove box 3').click(); await pg.wait_for_timeout(300)
        ok('a box can be removed', await dlg.locator('.occ-box.occ-edit').count() == 2)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        ok('the drawing shows on the picture in the note', await pg.locator('.prose figure.img-node').first.locator('svg.img-ink polyline').count() == 1)
        sw = await pg.locator('.prose figure.img-node').first.locator('svg.img-ink polyline').first.get_attribute('stroke-width')
        ok('stroke width in the note is visible (not zero-ish)', sw and float(sw) >= 0.002)

        # ---- D05 search finds picture text
        await pg.wait_for_timeout(800)
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.search-input').fill('chloroplast'); await pg.wait_for_timeout(600)
        ok('search finds a note by text read from its picture', await pg.locator('.row', has_text='Cell biology').count() == 1)
        await pg.locator('.search-input').fill('')
        await pg.locator('.row', has_text='Cell biology').click(); await pg.wait_for_timeout(500)

        # ---- G11 cards from boxes
        await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300)
        await pg.get_by_role('dialog').locator('input').first.fill('Review flashcards'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(700)
        rv = pg.get_by_role('dialog')
        ok('picture cards appear in review', await rv.locator('.occ-face').count() == 1 and await rv.locator('.occ-box').count() == 2)
        ok('exactly one box is the question box', await rv.locator('.occ-target').count() == 1)
        ok('the picture in the card loads', await rv.locator('.occ-face img').evaluate('i => i.complete && i.naturalWidth > 0') if await rv.locator('.occ-face img').count() else False)
        await rv.get_by_role('button', name='Show answer').click(); await pg.wait_for_timeout(300)
        ok('answering reveals the hidden box', await rv.locator('.occ-reveal').count() == 1 and await rv.locator('.occ-target').count() == 0)
        await rv.get_by_role('button', name=re.compile('^Good')).click(); await pg.wait_for_timeout(300)
        ok('the second box is asked next', await rv.locator('.occ-target').count() == 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)

        # ---- E02 attachments, PDF reading and highlights
        await pg.locator('.prose p').first.click(); await pg.keyboard.press('Control+End')
        await pg.locator('input[aria-label="Choose files to attach"]').set_input_files([f'{d}/lecture.pdf', f'{d}/notes.txt']); await pg.wait_for_timeout(1800)
        chips = pg.locator('.prose .attach-node')
        ok('attached files show as chips with name and size', await chips.count() == 2 and 'lecture.pdf' in await chips.first.inner_text())
        async with pg.expect_download() as dd: await chips.last.focus(); await pg.keyboard.press('Enter')
        dl = await dd.value
        ok('a plain file downloads with its original name', dl.suggested_filename == 'notes.txt' and open(await dl.path()).read() == 'plain text attachment')
        await chips.first.click(); await pg.wait_for_timeout(1500)
        pdf = pg.get_by_role('dialog')
        ok('a PDF opens in the viewer', 'Page 1 of 1' in await pdf.inner_text())
        await until(pg, "!!document.querySelector('.pdf-page-wrap canvas') && !!document.querySelector('.textLayer span')", 20000)
        ink = await pdf.locator('canvas').evaluate("c => { const x = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < x.length; i += 4) if (x[i] < 100) dark++; return dark; }")
        ok('the page is drawn on the canvas (not blank)', ink > 500)
        ok('the text layer holds the page text', 'Mitochondria' in await pdf.locator('.textLayer').inner_text())
        sp = pdf.locator('.textLayer span', has_text='Mitochondria').first
        await sp.dblclick(); await pg.wait_for_timeout(300)
        ok('selecting text enables Highlight', await pdf.get_by_role('button', name='Highlight selection').is_enabled())
        await pdf.get_by_role('button', name='Highlight green').click()
        await pdf.get_by_label('Note for this highlight').fill('exam favourite')
        await pdf.get_by_role('button', name='Highlight selection').click(); await pg.wait_for_timeout(500)
        ok('a highlight is drawn on the page', await pdf.locator('.pdf-hl.hl-green').count() >= 1)
        ok('it is listed with its note', 'exam favourite' in await pdf.locator('.pdf-hls').inner_text())
        await pdf.get_by_role('button', name='Zoom in').click(); await pg.wait_for_timeout(800)
        ok('zooming keeps the highlight', await pdf.locator('.pdf-hl.hl-green').count() >= 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.reload(); await pg.wait_for_timeout(900)
        await pg.locator('.row', has_text='Cell biology').click(); await pg.wait_for_timeout(500)
        await pg.locator('.prose .attach-node').first.click(); await pg.wait_for_timeout(1500)
        ok('highlights are still there after a reload', await pg.get_by_role('dialog').locator('.pdf-hls li').count() == 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.search-input').fill('ribosomes'); await pg.wait_for_timeout(600)
        ok('search finds a note by text inside its PDF', await pg.locator('.row', has_text='Cell biology').count() == 1)
        await pg.locator('.search-input').fill('exam favourite'); await pg.wait_for_timeout(600)
        ok('search finds a note by a highlight note', await pg.locator('.row', has_text='Cell biology').count() == 1)
        await pg.locator('.search-input').fill(''); await pg.locator('.row', has_text='Cell biology').click(); await pg.wait_for_timeout(500)

        # ---- export, slides, backup
        async with pg.expect_download() as hd: await menu(pg, 'Download as HTML')
        html = open(await (await hd.value).path()).read()
        ok('HTML export embeds pictures as data and lists attachments', 'data:image/' in html and 'Attached file' in html and 'lecture.pdf' in html)
        async with pg.expect_download() as md: await menu(pg, 'Download as Markdown')
        mdt = open(await (await md.value).path()).read()
        ok('Markdown export names pictures and files', '[Picture' in mdt and 'lecture.pdf' in mdt)
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        async with pg.expect_download() as bd: await pg.get_by_role('button', name='Download', exact=True).click()
        bk = json.load(open(await (await bd.value).path()))
        ok('backup carries the files with their notes', len(bk.get('files', [])) == 5 and all(f.get('data') for f in bk['files']))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        ctx2 = await b.new_context(viewport={'width': 1280, 'height': 900}); pg2 = await ctx2.new_page(); e2 = []
        pg2.on('pageerror', lambda e: e2.append(str(e)))
        await pg2.goto(URL); await pg2.wait_for_timeout(400)
        await pg2.get_by_role('button', name='Start with a blank slate').click(); await pg2.wait_for_timeout(400)
        await pg2.get_by_role('button', name='Settings').first.click(); await pg2.wait_for_timeout(300)
        bkp = tempfile.mktemp(suffix='.json'); json.dump(bk, open(bkp, 'w'))
        await pg2.locator('input[aria-label="Backup file"]').set_input_files(bkp); await pg2.wait_for_timeout(1500)
        await pg2.keyboard.press('Escape'); await pg2.wait_for_timeout(300)
        ok('restore brings back all files', len(await stored_files(pg2)) == 5)
        await pg2.locator('.nav-link', has_text='All notes').click(); await pg2.wait_for_timeout(300)
        await pg2.locator('.row', has_text='Cell biology').click(); await pg2.wait_for_timeout(800)
        ok('restored note shows its pictures', await pg2.locator('.prose figure.img-node img').first.evaluate('i => i.complete && i.naturalWidth > 0'))
        await pg2.locator('.nav-link', has_text='All notes').click(); await pg2.locator('.search-input').fill('chloroplast'); await pg2.wait_for_timeout(600)
        ok('restored picture text is searchable (search)', await pg2.locator('.row', has_text='Cell biology').count() == 1)
        await ctx2.close()

        await pg.locator('.prose p').first.click(); await menu(pg, 'Present as slides'); await pg.wait_for_timeout(700)
        found = False
        for _ in range(6):
            if await pg.locator('.present-body img').count(): found = True; break
            await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(500)
        ok('slides show pictures', found and await pg.locator('.present-body img').first.evaluate('i => i.naturalWidth > 0'))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)

        # ---- removing
        n = await pg.locator('.prose figure.img-node').count()
        await pg.locator('.prose figure.img-node').nth(2).click(); await pg.wait_for_timeout(500)
        await pg.get_by_role('dialog').get_by_role('button', name='Delete picture').click(); await pg.wait_for_timeout(600)
        ok('deleting a picture removes it from the note and storage', await pg.locator('.prose figure.img-node').count() == n - 1 and len(await stored_files(pg)) == 4)

        # ---- offline
        await ctx.set_offline(True); await pg.reload(); await pg.wait_for_timeout(1200)
        await pg.locator('.row', has_text='Cell biology').click(); await pg.wait_for_timeout(600)
        ok('offline: pictures still show', await pg.locator('.prose figure.img-node img').first.evaluate('i => i.complete && i.naturalWidth > 0'))
        await pg.locator('.prose .attach-node').first.click(); await pg.wait_for_timeout(2500)
        ok('offline: PDF still opens', 'Page 1 of 1' in await pg.get_by_role('dialog').inner_text())
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.locator('.prose figure.img-node').first.click(); await pg.wait_for_timeout(500)
        dlg = pg.get_by_role('dialog'); await dlg.get_by_role('tab', name='Read text').click(); await dlg.get_by_role('button', name='Read again').click()
        try:
            await until(pg, "!document.querySelector('.media-panel progress')", 60000); await pg.wait_for_timeout(500)
            ok('offline: text reading still works', 'PHOTOSYNTHESIS' in (await dlg.locator('.ocr-text').input_value()).upper() and await dlg.locator('.field-error').count() == 0)
        except Exception: ok('offline: text reading still works', False)
        await pg.keyboard.press('Escape'); await ctx.set_offline(False)

        # ---- phone
        mc = await b.new_context(viewport={'width': 390, 'height': 800}, has_touch=True, is_mobile=True); mp = await mc.new_page()
        await mp.goto(URL); await mp.wait_for_timeout(400)
        await mp.get_by_role('button', name='Start with a blank slate').click(); await mp.wait_for_timeout(400)
        await mp.locator('.new-btn').click(); await mp.wait_for_timeout(500)
        ok('phone toolbar has Take a photo (camera input)', await mp.get_by_role('button', name='Take a photo').count() == 1 and await mp.locator('input[capture]').count() == 1)
        await mp.locator('input[aria-label="Choose pictures"]').set_input_files(f'{d}/text.png'); await mp.wait_for_timeout(900)
        ok('phone: a picture can be added', await mp.locator('.prose figure.img-node').count() == 1)
        await mp.locator('.prose figure.img-node').click(); await mp.wait_for_timeout(500)
        ok('phone: picture dialog fits the screen', await mp.get_by_role('dialog').evaluate('d => d.scrollWidth <= d.clientWidth + 1'))
        await mc.close()

        bad = [e for e in errs if 'favicon' not in e]
        ok('no console errors (CSP, wasm, workers)', not bad)
        if bad: print(bad[:6])
        await b.close()
    f = [n for n, c in res if not c]
    print(f'\n{len(res) - len(f)}/{len(res)} passed')
    raise SystemExit(1 if f else 0)

asyncio.run(main())
