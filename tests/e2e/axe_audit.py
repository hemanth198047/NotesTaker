import asyncio, json
from playwright.async_api import async_playwright
AX=open('/home/claude/notestaker/node_modules/axe-core/axe.min.js').read()
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=__import__('os').environ.get('CHROME','/usr/bin/google-chrome'), args=['--no-sandbox'])
        for theme in ['light','dark']:
          for name,(w,h) in {'phone':(390,844),'desktop':(1280,800)}.items():
            ctx = await b.new_context(viewport={'width':w,'height':h}, bypass_csp=True)
            pg = await ctx.new_page()
            await pg.goto('http://localhost:4173/'); await pg.evaluate(f"localStorage.setItem('theme','{theme}')")
            await pg.wait_for_timeout(300)
            await pg.get_by_role('button', name='Explore with sample notes').click(); await pg.wait_for_timeout(800)
            await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
            for step in ['main','settings']:
                if step=='settings':
                    await pg.keyboard.press('?'); await pg.wait_for_timeout(300)
                await pg.add_script_tag(content=AX)
                r = await pg.evaluate("axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))")
                print(theme,name,step,json.dumps(r))
            await ctx.close()
        await b.close()
asyncio.run(main())
