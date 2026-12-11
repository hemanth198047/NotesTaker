import asyncio, json, tempfile, os
from playwright.async_api import async_playwright
res=[]
def ok(n,c): res.append((n,bool(c))); print(('PASS ' if c else 'FAIL ')+n)
async def menu(pg, name):
    await pg.get_by_role('button', name='More actions').click(); await pg.wait_for_timeout(150)
    await pg.get_by_role('menuitem', name=name).click(); await pg.wait_for_timeout(500)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=__import__('os').environ.get('CHROME','/usr/bin/google-chrome'), args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':800}, accept_downloads=True)
        pg = await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Explore with sample notes').click(); await pg.wait_for_timeout(800)
        n0 = await pg.locator('.row').count(); ok('samples loaded (11)', n0==11)
        await pg.locator('.row').nth(2).click(); await pg.wait_for_timeout(300)
        title = await pg.locator('.title-input').input_value()
        await menu(pg,'Duplicate'); ok('duplicate adds a note', await pg.locator('.row').count()==n0+1)
        # pin
        await pg.get_by_role('button', name='Pin note').click(); await pg.wait_for_timeout(300)
        ok('pinned shows ribbon and sorts first', await pg.locator('.ribbon').count()>=1 and await pg.locator('.row').first.locator('.ribbon').count()==1)
        # favourite
        await pg.get_by_role('button', name='Add to favourites').click(); await pg.wait_for_timeout(300)
        ok('favourite toggled', await pg.get_by_role('button', name='Remove from favourites').count()==1)
        # archive
        c=await pg.locator('.row').count()
        await menu(pg,'Archive'); ok('archive removes from all', await pg.locator('.row').count()==c-1)
        await pg.locator('.nav-link', has_text='Archive').click(); await pg.wait_for_timeout(300)
        ok('archive view lists it', await pg.locator('.row').count()==1)
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(200)
        await menu(pg,'Unarchive'); await pg.wait_for_timeout(300)
        ok('unarchive empties archive', await pg.locator('.row').count()==0)
        # trash, restore, delete forever
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(200)
        await menu(pg,'Move to Trash')
        await pg.locator('.nav-link', has_text='Trash').click(); await pg.wait_for_timeout(300)
        ok('trash lists note', await pg.locator('.row').count()==1)
        ok('trash row shows days left', 'days left' in await pg.locator('.row').first.inner_text())
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(300)
        ok('trashed note is read-only', await pg.locator('.title-input').get_attribute('readonly') is not None)
        body=await pg.locator('main').inner_text(); print(body[:200].replace('\n',' | '))
        await pg.get_by_role('button', name='Restore').first.click(); await pg.wait_for_timeout(400)
        await pg.locator('.nav-link', has_text='Trash').click(); await pg.wait_for_timeout(300)
        ok('restore empties trash', await pg.locator('.row').count()==0)
        # notebooks
        await pg.get_by_role('button', name='New notebook').click(); await pg.wait_for_timeout(300)
        await pg.locator('.dialog input').first.fill('Physics'); await pg.get_by_role('button', name='Create').click(); await pg.wait_for_timeout(400)
        ok('notebook created in sidebar', await pg.locator('.nav-link', has_text='Physics').count()==1)
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(300)
        await pg.locator('.nb-select select').select_option(label='Physics'); await pg.wait_for_timeout(500)
        await pg.locator('.nav-link', has_text='Physics').click(); await pg.wait_for_timeout(400)
        ok('move note to notebook', await pg.locator('.row').count()==1)
        # templates
        await pg.locator('.side-new').click(); await pg.wait_for_timeout(300)
        tpls = await pg.locator('.tpl').count(); ok('templates dialog lists 6', tpls==6)
        await pg.locator('.tpl', has_text='Cornell').click(); await pg.wait_for_timeout(600)
        ok('Cornell template creates note with content', 'Cue' in await pg.locator('.prose').inner_text() or 'cue' in (await pg.locator('.prose').inner_text()).lower())
        # word count
        ok('word count in footer', 'word' in await pg.locator('.ed-foot').inner_text())
        # export md
        async with pg.expect_download() as d:
            await menu(pg,'Download as Markdown')
        dl = await d.value; path = await dl.path(); md=open(path).read(); ok('markdown export downloads (.md)', dl.suggested_filename.endswith('.md') and len(md)>20)
        # backup
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        async with pg.expect_download() as d2:
            await pg.get_by_role('button', name='Download', exact=True).click()
        dl2=await d2.value; bk=json.load(open(await dl2.path())); ok('backup json valid', bk.get('app')=='marginalia' and len(bk.get('notes',[]))>=10)
        # import md
        td=tempfile.mkdtemp(); f=os.path.join(td,'imported.md'); open(f,'w').write('# Imported heading note\n\n- [ ] task one\n- item\n\n**bold** text and <script>alert(1)</script> [x](javascript:alert(1))\n')
        await pg.locator('input[aria-label="Markdown files"]').set_input_files(f); await pg.wait_for_timeout(700)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.locator('.nav-link', has_text='Inbox').click(); await pg.wait_for_timeout(300)
        ok('imported md appears', 'Imported heading note' in await pg.locator('.rows').inner_text())
        await pg.locator('.row', has_text='Imported heading note').click(); await pg.wait_for_timeout(300)
        html=await pg.locator('.prose').inner_html(); ok('import sanitised (no script/js link)', '<script' not in html and 'javascript:' not in html)
        ok('import made checklist', await pg.locator('ul[data-type=taskList]').count()==1)
        # restore backup into fresh context
        ctx2 = await b.new_context(viewport={'width':1280,'height':800}); pg2=await ctx2.new_page()
        await pg2.goto('http://localhost:4173/'); await pg2.wait_for_timeout(400)
        await pg2.get_by_role('button', name='Start with a blank slate').click(); await pg2.wait_for_timeout(400)
        await pg2.get_by_role('button', name='Settings').first.click(); await pg2.wait_for_timeout(300)
        await pg2.locator('input[aria-label="Backup file"]').set_input_files(await dl2.path()); await pg2.wait_for_timeout(1000)
        await pg2.keyboard.press('Escape'); await pg2.wait_for_timeout(300)
        ok('restore backup in fresh profile', await pg2.locator('.row').count()>=10)
        # keyboard nav
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(300)
        await pg.locator('.row').first.focus(); await pg.keyboard.press('Escape')
        await pg.keyboard.press('?'); await pg.wait_for_timeout(300); ok('? opens shortcuts', 'hortcut' in await pg.locator('.dialog').inner_text()); await pg.keyboard.press('Escape')
        # offline indicator
        await ctx.set_offline(True); await pg.wait_for_timeout(500)
        ok('offline state shown', 'ffline' in await pg.locator('body').inner_text())
        await pg.screenshot(path='screenshots/desktop-offline.png')
        await ctx.set_offline(False)
        print('errors:',errs); ok('no console errors', not errs)
        await b.close()
    print('SUMMARY', sum(c for _,c in res),'/',len(res))
asyncio.run(main())
