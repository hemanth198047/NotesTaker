import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { install, remove, setEnabled } from '../mobile/src/pluginStore';
import { PLUGIN_HTML, PLUGIN_CSP, toPage } from '../mobile/src/pluginHost';

const file = (o: object) => JSON.stringify({ marginaliaPlugin: 1, id: 'word-count', name: 'Word count', permissions: ['read'], code: "marginalia.command('Count', async()=>({toast:'ok'}))", ...o });
describe('phone plugins (J07)', () => {
  it('a new plugin starts switched off', () => { const r = install([], file({})); expect('list' in r && r.list[0].enabled).toBe(false); });
  it('rejects a bad file with a reason', () => { const r = install([], '{"nope":1}'); expect('error' in r && r.error).toMatch(/not a Notecary plugin/); });
  it('replaces a plugin with the same id and switches on/off/removes', () => {
    let l = (install([], file({})) as { list: any[] }).list; l = (install(l, file({ name: 'Newer' })) as { list: any[] }).list; expect(l).toHaveLength(1); expect(l[0].name).toBe('Newer');
    l = setEnabled(l, 'word-count', true); expect(l[0].enabled).toBe(true); expect(remove(l, 'word-count')).toEqual([]);
  });
  it('the page policy allows no network', () => { expect(PLUGIN_CSP).toContain("connect-src 'none'"); expect(PLUGIN_CSP).toContain("default-src 'none'"); expect(PLUGIN_HTML).toContain(PLUGIN_CSP); });
  it('messages to the page cannot break out of the script', () => { const s = toPage({ code: '</script><script>alert(1)' }); expect(s).not.toContain('</script'); });
  it('writes the host page for the browser check', () => { writeFileSync('/tmp/plugin_host.html', PLUGIN_HTML); expect(true).toBe(true); });
});
