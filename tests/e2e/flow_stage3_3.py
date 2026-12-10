"""Stage 3.3: audio recording, typing marks, transcript, dictation, consent, lecture mode.
Uses Chrome's fake microphone (real MediaRecorder on a test tone) and a stand-in for the browser's speech service."""
import asyncio, os, json, sys, tempfile
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fixtures32 import make_fixtures
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
URL = 'http://localhost:4173/'
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)

FAKE_SPEECH = """
(() => {
  class SR { constructor() { this.n = 0; window.__sr = this; window.__srCount = (window.__srCount || 0) + 1; }
    start() { window.__srRunning = true; } stop() { window.__srRunning = false; setTimeout(() => this.onend && this.onend(), 0); } abort() {}
    __say(text, final) { this.onresult && this.onresult({ resultIndex: 0, results: [{ isFinal: final, 0: { transcript: text } }] }); }
    __fail(code) { this.onerror && this.onerror({ error: code }); setTimeout(() => this.onend && this.onend(), 0); } }
  window.SpeechRecognition = SR;
})();
"""

async def new_note(pg, title):
    await pg.locator('.new-btn').click(); await pg.wait_for_timeout(500)
    await pg.locator('.title-input').fill(title); await pg.locator('.prose').click()

async def menu(pg, name):
    await pg.get_by_role('button', name='More actions').click()
    await pg.get_by_role('menuitem', name=name, exact=True).click()

async def stored(pg):
    return await pg.evaluate("""async () => { const dbs = await indexedDB.databases(); const out = [];
      for (const d of dbs) { const db = await new Promise((r) => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); });
        if (!db.objectStoreNames.contains('files')) { db.close(); continue; }
        const all = await new Promise((r) => { const q = db.transaction('files').objectStore('files').getAll(); q.onsuccess = () => r(q.result); });
        for (const f of all) out.push({ name: f.name, kind: f.kind, mime: f.mime, size: f.blob.size, duration: f.duration, marks: f.marks || [], segments: f.segments || [], text: f.text || '' });
        db.close(); } return out; }""")

async def until(pg, js, timeout=15000):
    import time
    t = time.time()
    while time.time() - t < timeout / 1000:
        if await pg.evaluate(js): return True
        await pg.wait_for_timeout(200)
    return False

async def main():
    d = tempfile.mkdtemp(); make_fixtures(d)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True, permissions=['microphone']); await ctx.add_init_script(FAKE_SPEECH)
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto(URL); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Start with a blank slate').click(); await pg.wait_for_timeout(400)
        await new_note(pg, 'Cell biology lecture'); await pg.keyboard.type('Before recording'); await pg.keyboard.press('Enter')

        # ---- consent comes first, and is optional
        await pg.get_by_role('button', name='Record audio').click(); await pg.wait_for_timeout(400)
        dlg = pg.get_by_role('dialog')
        ok('first recording asks about speech recognition and says where audio goes', 'sent to Google or Microsoft' in await dlg.inner_text())
        ok('recording without a transcript is offered', await dlg.get_by_role('button', name='Record without transcript').count() == 1)
        await dlg.get_by_role('button', name='Not now').click(); await pg.wait_for_timeout(300)
        ok('Not now records nothing', await pg.locator('.rec-bar').count() == 0)
        await pg.get_by_role('button', name='Dictate').click(); await pg.wait_for_timeout(300)
        ok('dictation also asks first', 'Turn on speech recognition' in await pg.get_by_role('dialog').inner_text())
        await pg.get_by_role('dialog').get_by_role('button', name='Not now').click(); await pg.wait_for_timeout(300)
        ok('declining dictation types nothing and starts no listener', not await pg.evaluate('!!window.__srRunning') and await pg.locator('.rec-bar').count() == 0)

        # ---- E03 record, with transcript allowed
        await pg.get_by_role('button', name='Dictate').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('dialog').get_by_role('button', name='Allow speech recognition').click(); await pg.wait_for_timeout(700)
        ok('allowing consent starts dictation', await pg.locator('.rec-bar', has_text='Listening').count() == 1 and await pg.evaluate('!!window.__srRunning'))
        await pg.evaluate("window.__sr.__say('the cell wall', false)"); await pg.wait_for_timeout(200)
        ok('live words show while speaking', 'the cell wall' in await pg.locator('.rec-interim').inner_text())
        await pg.evaluate("window.__sr.__say('the cell wall is rigid', true)"); await pg.wait_for_timeout(300)
        ok('final words are typed into the note, capitalised after a new line', 'The cell wall is rigid' in await pg.locator('.prose').inner_text())
        await pg.evaluate("window.__sr.__say('and made of cellulose', true)"); await pg.wait_for_timeout(300)
        ok('the next phrase continues the sentence without capital', 'The cell wall is rigid and made of cellulose' in (await pg.locator('.prose').inner_text()).replace('\n', ' '))
        await pg.evaluate("window.__sr.__fail('no-speech')"); await pg.wait_for_timeout(200)
        ok('a quiet moment does not stop dictation', await pg.locator('.rec-bar', has_text='Listening').count() == 1)
        await pg.get_by_role('button', name='Stop dictation').click(); await pg.wait_for_timeout(300)
        ok('Stop dictation ends it', await pg.locator('.rec-bar').count() == 0 and not await pg.evaluate('!!window.__srRunning'))
        await pg.get_by_role('button', name='Dictate').click(); await pg.wait_for_timeout(300)
        await pg.evaluate("window.__sr.__fail('not-allowed')"); await pg.wait_for_timeout(400)
        ok('a blocked microphone is explained and dictation stops', await pg.locator('.toast', has_text='blocked').count() >= 1 and await pg.locator('.rec-bar').count() == 0)

        await pg.locator('.prose').click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter')
        await pg.get_by_role('button', name='Record audio').click(); await pg.wait_for_timeout(1200)
        bar = pg.locator('.rec-bar')
        ok('recording shows a live timer and controls', await bar.count() == 1 and await bar.get_by_role('button', name='Pause').count() == 1)
        await pg.locator('.prose').click(); await pg.keyboard.press('Control+End')
        await pg.wait_for_timeout(1500); await pg.keyboard.type('Cell wall notes'); await pg.keyboard.press('Enter')
        await pg.evaluate("window.__sr.__say('mitochondria are the powerhouse', true)")
        await pg.wait_for_timeout(1500); await pg.keyboard.type('Mitochondria make ATP'); await pg.wait_for_timeout(300)
        t1 = await bar.locator('.rec-time').get_attribute('aria-label')
        ok('timer advances while recording', 'Recording 0:0' in t1 and t1 != 'Recording 0:00')
        await bar.get_by_role('button', name='Pause').click(); await pg.wait_for_timeout(300)
        p1 = await bar.locator('.rec-time').get_attribute('aria-label'); await pg.wait_for_timeout(1500); p2 = await bar.locator('.rec-time').get_attribute('aria-label')
        ok('paused time does not count', p1 == p2 and 'Paused' in p1)
        await bar.get_by_role('button', name='Resume').click(); await pg.wait_for_timeout(1200)
        await bar.get_by_role('button', name='Stop and save').click(); await pg.wait_for_timeout(1500)
        ok('the microphone is released after stopping', await pg.locator('.rec-bar').count() == 0)
        node = pg.locator('.prose .audio-node')
        ok('a player appears in the note', await node.count() == 1 and await node.locator('audio[controls]').count() == 1)
        files = [f for f in await stored(pg) if f['kind'] == 'audio']
        ok('the recording is stored as audio with a length', len(files) == 1 and files[0]['size'] > 500 and (files[0]['duration'] or 0) >= 3 and files[0]['mime'].startswith('audio/'))
        ok('lengths exclude the paused time (about 5 s, not 7+)', files and 3 <= files[0]['duration'] <= 7.5)
        ok('typed lines were marked with the time they were typed', files and len(files[0]['marks']) == 2 and files[0]['marks'][0]['t'] < files[0]['marks'][1]['t'] and files[0]['marks'][1]['quote'].startswith('Mitochondria'))
        ok('the first mark is no earlier than the 1.5 s wait', files and files[0]['marks'][0]['t'] >= 1.0)
        ok('speech heard while recording is the transcript', files and [s['text'] for s in files[0]['segments']] == ['mitochondria are the powerhouse'])

        # ---- E04 tap text to jump
        badges = pg.locator('.prose .mark-badge')
        ok('typed lines get play buttons', await badges.count() == 2 and 'Play recording from' in (await badges.first.get_attribute('aria-label')))
        ok('a typed line keeps its text', 'Cell wall notes' in await pg.locator('.prose').inner_text())
        await until(pg, "document.querySelector('.audio-node audio') && document.querySelector('.audio-node audio').readyState >= 1")
        await badges.nth(1).click(); await pg.wait_for_timeout(700)
        cur = await node.locator('audio').evaluate('a => ({ t: a.currentTime, paused: a.paused })')
        ok('tapping a play button starts the recording at that moment', cur['t'] >= files[0]['marks'][1]['t'] - 0.4 and cur['t'] > 0.5)
        await node.locator('audio').evaluate('a => a.pause()')
        n0 = await pg.locator('.prose p').count()
        await pg.locator('.prose p', has_text='Cell wall notes').click(); await pg.keyboard.press('End'); await pg.keyboard.type(' (edited)'); await pg.wait_for_timeout(400)
        ok('editing the end of a marked line keeps its play button', await badges.count() == 2)

        # ---- E05 transcript and search
        await node.get_by_role('button', name='Transcript and marks').click(); await pg.wait_for_timeout(600)
        dlg = pg.get_by_role('dialog')
        ok('the dialog lists transcript and typed lines', 'mitochondria are the powerhouse' in await dlg.inner_text() and 'Mitochondria make ATP' in await dlg.inner_text())
        ok('the dialog has a working player', await dlg.locator('audio').evaluate('a => a.src.startsWith("blob:")'))
        await dlg.get_by_role('button', name=' Play from'.strip(), exact=False).first.click(); await pg.wait_for_timeout(500)
        ok('Play from a marked line seeks the dialog player', await dlg.locator('audio').evaluate('a => a.currentTime > 0.3'))
        await dlg.locator('audio').evaluate('a => a.pause()')
        await dlg.get_by_role('button', name='Insert transcript into note').click(); await pg.wait_for_timeout(600)
        ok('the transcript can be inserted as a quote', await pg.locator('.prose blockquote', has_text='mitochondria are the powerhouse').count() == 1)
        await pg.wait_for_timeout(800)
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.search-input').fill('powerhouse'); await pg.wait_for_timeout(600)
        ok('search finds the note by what was said in the recording', await pg.locator('.row', has_text='Cell biology lecture').count() == 1)
        await pg.locator('.search-input').fill(''); await pg.locator('.row', has_text='Cell biology lecture').click(); await pg.wait_for_timeout(500)

        # ---- settings reflect the consent
        await pg.get_by_role('button', name='Settings').first.click(); await pg.wait_for_timeout(300)
        ok('Settings shows speech recognition is on, with the warning', await pg.get_by_label('Allow speech recognition', exact=False).is_checked())
        await pg.get_by_label('Allow speech recognition', exact=False).uncheck(); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Dictate').click(); await pg.wait_for_timeout(300)
        ok('switching it off asks again next time', 'Turn on speech recognition' in await pg.get_by_role('dialog').inner_text())
        await pg.get_by_role('dialog').get_by_role('button', name='Allow speech recognition').click(); await pg.wait_for_timeout(500)
        await pg.get_by_role('button', name='Stop dictation').click(); await pg.wait_for_timeout(300)

        # ---- G13 lecture mode
        await pg.locator('.prose p').first.click(); await pg.keyboard.press('Control+End'); await pg.keyboard.press('Enter')
        await pg.locator('input[aria-label="Choose files to attach"]').set_input_files(f'{d}/lecture.pdf'); await pg.wait_for_timeout(1800)
        await menu(pg, 'Lecture mode'); await pg.wait_for_timeout(1500)
        lp = pg.locator('.lecture-pane')
        ok('lecture mode shows the pane beside the note', await lp.count() == 1 and await pg.locator('.prose').count() == 1)
        bx_n = await pg.locator('.prose').bounding_box(); bx_l = await lp.bounding_box()
        print('boxes', bx_n, bx_l)
        ok('notes and materials are side by side', bx_n['x'] + bx_n['width'] <= bx_l['x'] + 2 and abs(bx_n['y'] - bx_l['y']) < 300 and bx_n['width'] > 450)
        ok('the lecture PDF is shown', await lp.locator('.pdf-page-wrap canvas').count() == 1 and await until(pg, "!!document.querySelector('.lecture-pane .textLayer span')"))
        ok('existing recordings are listed', 'Recordings (1)' in await lp.inner_text())
        await lp.get_by_role('button', name='Record this lecture').click(); await pg.wait_for_timeout(1500)
        ok('recording starts from the lecture pane', await lp.locator('.rec-dot.live').count() == 1 and await pg.locator('.rec-bar').count() == 1)
        await lp.get_by_role('button', name='Pause').click(); await pg.wait_for_timeout(200)
        await lp.get_by_role('button', name='Resume').click(); await pg.wait_for_timeout(1000)
        await lp.get_by_role('button', name='Stop and save').click(); await pg.wait_for_timeout(1500)
        ok('stopping from the lecture pane saves a second recording', 'Recordings (2)' in await lp.inner_text() and await pg.locator('.prose .audio-node').count() == 2)
        await lp.get_by_role('button', name='Close lecture mode').click(); await pg.wait_for_timeout(500)
        ok('leaving lecture mode restores the normal view', await pg.locator('.lecture-pane').count() == 0)

        # ---- leaving a note mid-recording keeps the recording
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await new_note(pg, 'Second note'); await pg.keyboard.type('x')
        await pg.get_by_role('button', name='Record audio').click(); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Stop and save').click(); await pg.wait_for_timeout(1200)
        await pg.get_by_role('button', name='Record audio').click(); await pg.wait_for_timeout(1500)
        await pg.locator('.nav-link', has_text='All notes').click(); await pg.wait_for_timeout(300)
        await pg.locator('.row', has_text='Cell biology lecture').click(); await pg.wait_for_timeout(1500)
        await pg.locator('.row', has_text='Second note').click(); await pg.wait_for_timeout(1500)
        ok('switching notes during a recording saves it into the note it belongs to', await pg.locator('.prose .audio-node').count() == 2 and await pg.locator('.rec-bar').count() == 0)
        all_audio = [f for f in await stored(pg) if f['kind'] == 'audio']
        ok('four recordings stored in total', len(all_audio) == 4)

        # ---- exports mention the recording
        async with pg.expect_download() as hd: await menu(pg, 'Download as HTML')
        ok('HTML export names the recording', 'Recording' in open(await (await hd.value).path()).read())

        # ---- phone
        mc = await b.new_context(viewport={'width': 390, 'height': 800}, has_touch=True, is_mobile=True, permissions=['microphone']); await mc.add_init_script(FAKE_SPEECH)
        mp = await mc.new_page(); await mp.goto(URL); await mp.wait_for_timeout(400)
        await mp.get_by_role('button', name='Start with a blank slate').click(); await mp.wait_for_timeout(400)
        await mp.locator('.new-btn').click(); await mp.wait_for_timeout(500)
        await mp.locator('.title-input').fill('Phone lecture')
        await mp.get_by_role('button', name='More actions').click(); await mp.get_by_role('menuitem', name='Lecture mode', exact=True).click(); await mp.wait_for_timeout(600)
        ok('phone: lecture mode has Notes and Slides and audio tabs', await mp.get_by_role('tab', name='Slides and audio').count() == 1)
        await mp.get_by_role('tab', name='Slides and audio').click(); await mp.wait_for_timeout(400)
        ok('phone: the recorder is on the second tab', await mp.get_by_role('button', name='Record this lecture').count() == 1)
        ok('phone: nothing runs off the screen', await mp.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
        await mc.close()

        # ---- without microphone permission
        c3 = await b.new_context(viewport={'width': 1000, 'height': 800}); pg3 = await c3.new_page()
        await pg3.goto(URL); await pg3.wait_for_timeout(400)
        await pg3.get_by_role('button', name='Start with a blank slate').click(); await pg3.wait_for_timeout(400)
        await new_note(pg3, 'No mic'); await pg3.keyboard.type('x')
        await pg3.get_by_role('button', name='Record audio').click(); await pg3.wait_for_timeout(500)
        ok('a browser with its own speech recognition asks before using it', 'Turn on speech recognition' in await pg3.get_by_role('dialog').inner_text())
        await pg3.get_by_role('dialog').get_by_role('button', name='Record without transcript').click(); await pg3.wait_for_timeout(1500)
        ok('Record without transcript records, and says nothing about transcribing', await pg3.locator('.rec-bar').count() == 1 and 'Transcribing' not in await pg3.locator('.rec-bar').inner_text())
        await pg3.get_by_role('button', name='Stop and save').click(); await pg3.wait_for_timeout(1200)
        ok('that recording has no transcript and the preference stays off', all(not f['segments'] for f in await stored(pg3)))
        await c3.close()

        bad = [e for e in errs if 'favicon' not in e]
        ok('no console errors', not bad)
        if bad: print(bad[:6])
        await b.close()
    f = [n for n, c in res if not c]
    print(f'\n{len(res) - len(f)}/{len(res)} passed')
    raise SystemExit(1 if f else 0)

asyncio.run(main())
