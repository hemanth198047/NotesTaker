import asyncio, json, os, sys, tempfile
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures32 import make_fixtures
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
AX = open(os.path.join(os.path.dirname(__file__), '../../node_modules/axe-core/axe.min.js')).read()
RUN = "axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,t:v.nodes.slice(0,3).map(n=>n.target.join(' '))})))"
SHOTS = os.environ.get('SHOTS')
FAKE = "(() => { class SR { constructor() { window.__sr = this; } start() {} stop() { setTimeout(() => this.onend && this.onend(), 0); } abort() {} __say(t, f) { this.onresult && this.onresult({ resultIndex: 0, results: [{ isFinal: f, 0: { transcript: t } }] }); } } window.SpeechRecognition = SR; })();"
async def main():
    d = tempfile.mkdtemp(); make_fixtures(d)
    bad = 0; total = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        for theme in ['light', 'dark']:
            for name, (w, h) in {'phone': (390, 844), 'desktop': (1280, 800)}.items():
                ctx = await b.new_context(viewport={'width': w, 'height': h}, permissions=['microphone']); await ctx.add_init_script(FAKE); pg = await ctx.new_page()
                await pg.goto('http://localhost:4173/'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(300)
                await pg.evaluate(f"document.documentElement.dataset.theme='{theme}'")
                async def check(step):
                    nonlocal bad, total
                    if not await pg.evaluate("typeof axe !== 'undefined'"): await pg.evaluate(AX)
                    r = await pg.evaluate(RUN); total += 1
                    print(theme, name, step, json.dumps(r)); bad += bool(r)
                    if SHOTS: await pg.screenshot(path=f'{SHOTS}/{theme}-{name}-{step}.png')
                await pg.goto('http://localhost:4173/#/new'); await pg.wait_for_timeout(700)
                await pg.locator('.title-input').fill('Lecture'); await pg.locator('.prose').click(); await pg.keyboard.type('Intro'); await pg.keyboard.press('Enter')
                await pg.get_by_role('button', name='Record audio').click(); await pg.wait_for_timeout(400); await check('speech-consent')
                await pg.get_by_role('dialog').get_by_role('button', name='Allow speech recognition').click(); await pg.wait_for_timeout(1200)
                await pg.keyboard.type('Cell wall'); await pg.keyboard.press('Enter'); await pg.evaluate("window.__sr.__say('mitochondria make ATP', true)"); await pg.evaluate("window.__sr.__say('and more', false)")
                await pg.wait_for_timeout(1500); await pg.keyboard.type('Mitochondria'); await pg.wait_for_timeout(300); await check('recording-bar')
                await pg.get_by_role('button', name='Pause').click(); await pg.wait_for_timeout(200); await check('recording-paused')
                await pg.get_by_role('button', name='Stop and save').click(); await pg.wait_for_timeout(1500); await check('editor-audio-and-marks')
                await pg.get_by_role('button', name='Transcript and marks').click(); await pg.wait_for_timeout(600); await check('audio-dialog')
                await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Dictate').click(); await pg.wait_for_timeout(300); await pg.evaluate("window.__sr.__say('hello there', false)"); await pg.wait_for_timeout(200); await check('dictating')
                await pg.get_by_role('button', name='Stop dictation').click(); await pg.wait_for_timeout(300)
                await pg.locator('input[aria-label="Choose files to attach"]').set_input_files(f'{d}/lecture.pdf'); await pg.wait_for_timeout(1500)
                await pg.get_by_role('button', name='More actions').click(); await pg.get_by_role('menuitem', name='Lecture mode', exact=True).click(); await pg.wait_for_timeout(1500)
                if w < 700:
                    await check('lecture-notes-tab'); await pg.get_by_role('tab', name='Slides and audio').click(); await pg.wait_for_timeout(1500)
                await check('lecture-materials')
                await pg.goto('http://localhost:4173/#/all'); await pg.wait_for_timeout(300)
                await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(400); await check('settings-privacy')
                await ctx.close()
        await b.close()
    print('SCREENS', total, 'WITH VIOLATIONS', bad)
asyncio.run(main())
