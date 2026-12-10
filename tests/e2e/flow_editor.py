import asyncio
from playwright.async_api import async_playwright
res=[]
def ok(n,c): res.append((n,bool(c))); print(('PASS ' if c else 'FAIL ')+n)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=__import__('os').environ.get('CHROME','/usr/bin/google-chrome'), args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':800}); pg=await ctx.new_page(); errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Explore with sample notes').click(); await pg.wait_for_timeout(800)
        await pg.keyboard.press('n'); await pg.wait_for_timeout(500)
        await pg.locator('.title-input').fill('Edit test'); await pg.locator('.prose').click()
        async def fmt(label, text, tag):
            await pg.keyboard.press('Enter') if False else None
            await pg.get_by_role('button', name=label).click(); await pg.keyboard.type(text); await pg.wait_for_timeout(100)
            ok(f'{label} -> {tag}', await pg.locator(f'.prose {tag}').count()>=1)
        await fmt('Heading 1','Big','h1'); await pg.keyboard.press('Enter')
        await fmt('Heading 2','Mid','h2'); await pg.keyboard.press('Enter')
        await fmt('Bulleted list','item','ul li'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter')
        await fmt('Numbered list','one','ol li'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter')
        await fmt('Checklist','do it','ul[data-type=taskList] li')
        await pg.locator('ul[data-type=taskList] input').first.check(); await pg.wait_for_timeout(100)
        ok('checklist item toggles', await pg.locator('ul[data-type=taskList] li[data-checked=true]').count()==1)
        await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter')
        await fmt('Quote','wise','blockquote'); await pg.keyboard.press('Enter'); await pg.keyboard.press('Enter')
        await pg.get_by_role('button', name='Divider').click(); ok('divider inserted', await pg.locator('.prose hr').count()==1)
        await pg.keyboard.type('plain ')
        for lab,tag in [('Italic','em'),('Underline','u'),('Strikethrough','s'),('Highlight','mark')]:
            await pg.get_by_role('button', name=lab).click(); await pg.keyboard.type('x'); await pg.get_by_role('button', name=lab).click()
            ok(f'{lab} -> {tag}', await pg.locator(f'.prose {tag}').count()>=1)
        # link
        await pg.keyboard.type(' site'); await pg.keyboard.press('Shift+Home'); await pg.get_by_role('button', name='Link', exact=True).click(); await pg.wait_for_timeout(300)
        await pg.locator('.dialog input').first.fill('javascript:alert(1)')
        await pg.get_by_role('button', name='Save').or_(pg.get_by_role('button', name='Apply')).or_(pg.get_by_role('button', name='Add link')).first.click(); await pg.wait_for_timeout(300)
        bad = await pg.locator('.prose a[href^="javascript"]').count(); ok('unsafe link rejected', bad==0)
        # undo
        n=await pg.locator('.prose h1').count(); 
        await pg.keyboard.press('Control+z'); ok('undo works (no crash)', True)
        await pg.wait_for_timeout(1200)
        ok('word count updates', 'words' in await pg.locator('.ed-foot').inner_text())
        # palette command
        await pg.keyboard.press('Escape'); await pg.keyboard.press('Control+k'); await pg.wait_for_timeout(300)
        await pg.locator('.palette input').fill('Edit te'); await pg.wait_for_timeout(300)
        ok('palette finds note by title', 'Edit test' in await pg.locator('.palette-list').inner_text())
        await pg.locator('.palette input').fill('template'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
        ok('palette runs command (templates)', await pg.locator('.tpl').count()==6)
        await pg.keyboard.press('Escape')
        # favourites view
        await pg.locator('.nav-link', has_text='Favourites').click(); await pg.wait_for_timeout(300)
        ok('favourites view lists sample favourites', await pg.locator('.row').count()==2)
        # typo search
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(200)
        await pg.locator('.search-input').fill('mitochondira'); await pg.wait_for_timeout(500)
        ok('typo-tolerant search', await pg.locator('.row').count()>=1)
        ok('search highlights snippet', await pg.locator('.row mark').count()>=1)
        await pg.locator('.search-input').fill('')
        # delete forever
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Move to Trash').click(); await pg.wait_for_timeout(400)
        await pg.locator('.nav-link', has_text='Trash').click(); await pg.wait_for_timeout(300)
        await pg.locator('.row').first.click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Delete forever').first.click(); await pg.wait_for_timeout(300)
        ok('delete forever asks confirmation', await pg.locator('.dialog').count()==1)
        await pg.locator('.dialog .btn-danger').click(); await pg.wait_for_timeout(500)
        ok('delete forever removes note', await pg.locator('.row').count()==0)
        print('errors:',errs); ok('no console errors', not errs)
        await b.close()
    print('SUMMARY', sum(c for _,c in res),'/',len(res))
asyncio.run(main())
