import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=__import__('os').environ.get('CHROME','/usr/bin/google-chrome'), args=['--no-sandbox'])
        errs=[]
        for name,(w,h) in {'phone':(390,844),'tablet':(820,1100),'desktop':(1280,800)}.items():
            ctx = await b.new_context(viewport={'width':w,'height':h}, device_scale_factor=1)
            pg = await ctx.new_page()
            pg.on('console', lambda m: errs.append((name,m.type,m.text)) if m.type in('error','warning') else None)
            pg.on('pageerror', lambda e: errs.append((name,'pageerror',str(e))))
            await pg.goto('http://localhost:4173/')
            await pg.wait_for_timeout(800)
            await pg.screenshot(path=f'screenshots/{name}-welcome.png')
            btn = pg.get_by_role('button', name='Explore with sample notes')
            print(name, 'welcome buttons:', await pg.locator('button').all_inner_texts())
            if await btn.count(): await btn.click()
            await pg.wait_for_timeout(800)
            await pg.screenshot(path=f'screenshots/{name}-list.png')
            rows = pg.locator('.row')
            print(name,'rows',await rows.count())
            if await rows.count():
                await rows.nth(1).click()
                await pg.wait_for_timeout(800)
                await pg.screenshot(path=f'screenshots/{name}-editor.png')
            await ctx.close()
        print('ERRS',errs)
        await b.close()
asyncio.run(main())
