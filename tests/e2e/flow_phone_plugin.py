"""Loads the phone's plugin host page (written by tests/mobilePlugins.test.ts) in real Chrome with a stand-in for the phone's message channel,
then checks: a command runs, results come back, a plugin without permission is refused, and a plugin cannot reach the network."""
import json, sys
from playwright.sync_api import sync_playwright
ok = 0; bad = 0
def check(name, cond):
    global ok, bad
    print(('PASS ' if cond else 'FAIL ') + name); ok += cond; bad += (not cond)
CODE = """
marginalia.command('Net', async () => { try { await fetch('https://example.com/'); return {toast:'reached'}; } catch (e) { return {toast:'blocked'}; } });
marginalia.command('Read', async () => { const n = await marginalia.note.get(); return {toast: String(n && n.title)}; });
marginalia.command('Write', async () => { try { await marginalia.note.insert('x'); return {toast:'wrote'}; } catch (e) { return {toast:'refused: ' + e.message}; } });
marginalia.command('Boom', async () => { throw new Error('oops'); });
"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("window.__out=[]; window.ReactNativeWebView={postMessage:function(s){window.__out.push(JSON.parse(s));}};")
    pg.goto('file:///tmp/plugin_host.html')
    def out(): return pg.evaluate('window.__out')
    def send(m): pg.evaluate('(m)=>{window.__recv(m);}', m)
    check('page says hello', any(m['t'] == 'hello' for m in out()))
    send({'t': 'load', 'code': CODE}); pg.wait_for_timeout(200)
    ready = [m for m in out() if m['t'] == 'ready']; check('plugin loads and lists its commands', bool(ready) and ready[0]['commands'] == ['Net', 'Read', 'Write', 'Boom'])
    def run(i, name):
        pg.evaluate('window.__out.length=0'); send({'t': 'run', 'id': i, 'name': name, 'ctx': {}}); pg.wait_for_timeout(400); return out()
    o = run(1, 'Net'); r = [m for m in o if m['t'] == 'result']; check('a plugin cannot reach the network', bool(r) and r[0]['value'] == {'toast': 'blocked'})
    o = run(2, 'Read'); rpc = [m for m in o if m['t'] == 'rpc']; check('reading is a request to the app, not direct', bool(rpc) and rpc[0]['method'] == 'note.get')
    send({'t': 'rpcResult', 'id': rpc[0]['id'], 'ok': True, 'value': {'title': 'Hello'}}); pg.wait_for_timeout(300)
    r = [m for m in out() if m['t'] == 'result']; check('the answer reaches the plugin', bool(r) and r[0]['value'] == {'toast': 'Hello'})
    o = run(3, 'Write'); rpc = [m for m in o if m['t'] == 'rpc']; send({'t': 'rpcResult', 'id': rpc[0]['id'], 'ok': False, 'error': 'not allowed'}); pg.wait_for_timeout(300)
    r = [m for m in out() if m['t'] == 'result']; check('a refused request comes back as an error the plugin sees', bool(r) and 'refused: not allowed' in r[0]['value']['toast'])
    o = run(4, 'Boom'); r = [m for m in o if m['t'] == 'result']; check('a plugin that throws is contained', bool(r) and r[0].get('error') == 'oops')
    o = run(5, 'Nope'); r = [m for m in o if m['t'] == 'result']; check('an unknown command is refused', bool(r) and r[0].get('error') == 'No such command.')
    check('no page errors', not errs); b.close()
print(f'{ok}/{ok + bad} passed'); sys.exit(1 if bad else 0)
