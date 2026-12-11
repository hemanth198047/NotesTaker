"""I06 notes folder. Chrome's private file system stands in for the folder picker (which cannot be automated). Preview server on 4173."""
import asyncio, os
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4173/'
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>v.id+': '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' ; ')))"
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
FAKE = """navigator.storage.getDirectory().then(async r => { try { await r.removeEntry('picked', {recursive:true}); } catch(e){} });
window.showDirectoryPicker = async () => { const r = await navigator.storage.getDirectory(); return r.getDirectoryHandle('picked', {create:true}); };"""
LS = """(async()=>{const out={};const walk=async(d,p)=>{for await(const [n,h] of d.entries()){if(h.kind==='directory')await walk(h,p+n+'/');else out[p+n]=await (await h.getFile()).text();}};const r=await navigator.storage.getDirectory();await walk(await r.getDirectoryHandle('picked',{create:true}),'');return out;})()"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1400, 'height': 900})
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'accounts.google' not in m.text and 'gvt1' not in m.text else None)
        await pg.add_init_script(FAKE)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await pg.locator('.new-btn').first.click(); await pg.wait_for_timeout(500)
        await pg.locator('.title-input').fill('Biology'); await pg.locator('.prose').click(); await pg.keyboard.type('Cells are the unit of life'); await pg.wait_for_timeout(800)
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400)
        await pg.get_by_text('Import and export').locator('xpath=ancestor::div[contains(@class,"set-row")]').get_by_role('button', name='Open').click(); await pg.wait_for_timeout(400)
        d = pg.get_by_role('dialog')
        await d.get_by_role('button', name='Choose a folder…').click(); await pg.wait_for_timeout(500)
        ok('folder connected', 'Folder: picked' in await d.inner_text())
        await d.get_by_role('button', name='Write notes to the folder').click(); await pg.wait_for_timeout(800)
        files = await pg.evaluate(LS)
        ok('a Markdown file is written for each note', any(k.endswith('.md') for k in files))
        f = next((k for k in files if 'Biology' in k), None)
        ok('file has the note text and its id in the front matter', f and 'Cells are the unit of life' in files[f] and 'marginalia-id:' in files[f])
        await d.get_by_role('button', name='Write notes to the folder').click(); await pg.wait_for_timeout(600)
        ok('writing again changes nothing', 'already up to date 1' in await d.inner_text() or 'Wrote 0' in await d.inner_text())
        # edit outside, add a new file outside
        await pg.evaluate("""(async()=>{const r=await navigator.storage.getDirectory();const d=await r.getDirectoryHandle('picked');
          const names=[];for await(const [n] of d.entries())names.push(n);const fn=names.find(n=>n.includes('Biology'));
          const fh=await d.getFileHandle(fn);const t=await (await fh.getFile()).text();const w=await fh.createWritable();await w.write(t.replace('Cells are the unit of life','Cells are the unit of life. Edited elsewhere.'));await w.close();
          const nf=await d.getFileHandle('From Obsidian.md',{create:true});const w2=await nf.createWritable();await w2.write('Brought in from another editor');await w2.close();})()""")
        await pg.wait_for_timeout(300)
        await d.get_by_role('button', name='Write notes to the folder').click(); await pg.wait_for_timeout(600)
        ok('a file edited in the folder is not overwritten', 'Edited elsewhere' in (await pg.evaluate(LS)).get(f, ''))
        await d.get_by_role('button', name='Read changes from the folder').click(); await pg.wait_for_timeout(1000)
        ok('read-back reports an update and a new note', 'Updated 1, new 1' in await d.inner_text())
        ax = await pg.evaluate(AX_RUN) if False else None
        for th in ('light', 'dark'):
            await pg.evaluate(f"document.documentElement.dataset.theme='{th}'"); await pg.wait_for_timeout(400)
            if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
            bad = await pg.evaluate(RUN); ok(f'accessibility ({th})', not bad)
            if bad: print(bad)
        await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)
        body = await pg.locator('body').inner_text()
        ok('the edited note and the new note are in the app', 'From Obsidian' in body)
        await pg.locator('.row').filter(has_text='Biology').first.click(); await pg.wait_for_timeout(600)
        ok('edit from the folder reached the note that was open', 'Edited elsewhere' in await pg.locator('.prose').inner_text())
        ok('no page errors', not errs)
        if errs: print(errs[:5])
        await b.close()
    bad = [n for n, c in res if not c]; print(f'\n{len(res) - len(bad)}/{len(res)} passed'); raise SystemExit(1 if bad else 0)
asyncio.run(main())
