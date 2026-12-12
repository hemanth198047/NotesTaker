"""The phone app's editor page (the web editor in a bare page), driven the way the phone drives it: messages in, messages out.
Needs `npm run build:editor` first. Runs in real Chrome; it does not need the preview server."""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
res = []
def ok(n, c): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n)
src = open('mobile/src/editorHtml.ts', encoding='utf8').read()
HTML = json.loads(re.search(r'EDITOR_HTML = (".*");\s*$', src, re.S).group(1))
P = lambda t, **a: {'type': 'paragraph', 'content': [{'type': 'text', 'text': t, **a}]}
DOC = {'type': 'doc', 'content': [
  {'type': 'heading', 'attrs': {'level': 1}, 'content': [{'type': 'text', 'text': 'Cell biology'}]}, P('Mitochondria make ATP.'),
  {'type': 'taskList', 'content': [{'type': 'taskItem', 'attrs': {'checked': True}, 'content': [P('Read chapter 1')]}, {'type': 'taskItem', 'attrs': {'checked': False}, 'content': [P('Do problem set')]}]},
  {'type': 'table', 'content': [{'type': 'tableRow', 'content': [{'type': 'tableHeader', 'content': [P('Organelle')]}, {'type': 'tableHeader', 'content': [P('Job')]}]}, {'type': 'tableRow', 'content': [{'type': 'tableCell', 'content': [P('Nucleus')]}, {'type': 'tableCell', 'content': [P('DNA')]}]}]},
  {'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Energy: '}, {'type': 'mathInline', 'attrs': {'latex': 'E=mc^2'}}]},
]}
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
        await send({'t': 'init', 'doc': DOC, 'theme': 'light', 'editable': True, 'notes': {}}); await pg.wait_for_timeout(600)
        ok('heading, task list, table and maths render', await pg.locator('.prose h1').count() == 1 and await pg.locator('.prose ul[data-type="taskList"] li').count() == 2 and await pg.locator('.prose table td').count() == 2 and await pg.locator('.prose .katex').count() >= 1)
        ok('opening a note sends no edit (nothing is changed just by viewing)', not any(m['t'] == 'doc' for m in await out()))
        await send({'t': 'cmd', 'cmd': {'name': 'focus'}}); await pg.keyboard.type(' Typed on the phone.'); await pg.wait_for_timeout(400)
        docs = [m for m in await out() if m['t'] == 'doc']
        ok('typing sends the whole document back', bool(docs) and 'Typed on the phone.' in docs[-1]['text'])
        ok('typing keeps the table, maths and tasks intact', 'tableCell' in json.dumps(docs[-1]['doc']) and 'mathInline' in json.dumps(docs[-1]['doc']) and docs[-1]['doc']['content'][2]['content'][0]['attrs']['checked'] is True)
        await send({'t': 'cmd', 'cmd': {'name': 'bold'}}); await pg.keyboard.type('Bold'); await pg.wait_for_timeout(300)
        d = json.dumps([m for m in await out() if m['t'] == 'doc'][-1]['doc'])
        ok('the Bold command bolds what is typed next', '"bold"' in d)
        st = [m for m in await out() if m['t'] == 'state'][-1]; ok('toolbar state reports bold as active', st['active']['bold'] is True)
        await send({'t': 'cmd', 'cmd': {'name': 'bold'}})
        await send({'t': 'cmd', 'cmd': {'name': 'taskList'}}); await pg.wait_for_timeout(250)
        ok('the checklist command turns a paragraph into a task', [c['type'] for c in [m for m in await out() if m['t'] == 'doc'][-1]['doc']['content']].count('taskList') == 2)
        await send({'t': 'cmd', 'cmd': {'name': 'undo'}}); await pg.wait_for_timeout(250)
        ok('undo works', [c['type'] for c in [m for m in await out() if m['t'] == 'doc'][-1]['doc']['content']].count('taskList') == 1)
        await send({'t': 'cmd', 'cmd': {'name': 'link', 'arg': 'https://example.com'}})
        await send({'t': 'cmd', 'cmd': {'name': 'link', 'arg': 'javascript:alert(1)'}}); await pg.wait_for_timeout(250)
        ok('a javascript: link is refused', 'javascript:' not in json.dumps([m for m in await out() if m['t'] == 'doc'][-1]['doc']))
        # a link to another note asks the phone to open it
        doc2 = {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'wikiLink', 'attrs': {'noteId': 'note0002', 'title': 'Genetics'}}]}]}
        await send({'t': 'init', 'doc': doc2, 'theme': 'dark', 'editable': True, 'notes': {'note0002': {'id': 'note0002', 'title': 'Genetics', 'state': 'active'}}}); await pg.wait_for_timeout(500)
        ok('dark theme is applied', await pg.evaluate("document.documentElement.dataset.theme") == 'dark')
        link = pg.locator('.prose a, .prose [data-wiki-link]').first
        if await link.count():
            await link.click(); await pg.wait_for_timeout(300)
            ok('tapping a note link asks the phone to open it', any(m['t'] == 'open-note' and m['id'] == 'note0002' for m in await out()))
        else: ok('a note link is drawn', False)
        await send({'t': 'init', 'doc': DOC, 'theme': 'light', 'editable': False, 'notes': {}}); await pg.wait_for_timeout(400)
        ok('a trashed note opens read-only', await pg.locator('.prose[contenteditable="false"]').count() == 1)
        ok('no page errors', not errs)
        if errs: print(errs[:3])
        # embedded query reads the notes and property definitions the phone sends (D07)
        N = lambda i, title, st: {'id': i, 'title': title, 'state': 'active', 'tags': ['bio'], 'text': title, 'notebookId': None, 'properties': {'fields': {'p1': st}}, 'createdAt': 1, 'updatedAt': 1, 'doc': {'type': 'doc', 'content': []}}
        await send({'t': 'meta', 'propDefs': [{'id': 'p1', 'name': 'Status', 'type': 'select', 'options': ['Doing', 'Done']}], 'notebooks': []})
        await send({'t': 'notes', 'notes': {'a1': N('a1', 'Genetics', 'Doing'), 'a2': N('a2', 'Ecology', 'Done')}})
        await send({'t': 'cmd', 'cmd': {'name': 'insertNode', 'arg': {'type': 'queryBlock', 'attrs': {'q': 'Status=Doing'}}}}); await pg.wait_for_timeout(500)
        qt = await pg.locator('.query-node').inner_text() if await pg.locator('.query-node').count() else ''
        ok('an embedded query lists only the matching notes', 'Genetics' in qt and 'Ecology' not in qt)
        await b.close()
    failed = [n for n, c in res if not c]; print(f'{len(res) - len(failed)}/{len(res)} passed')
    if failed: print('FAILED:', failed); sys.exit(1)
asyncio.run(main())
